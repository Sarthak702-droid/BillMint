import JSZip from "jszip";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import { StoredInvoiceSchema } from "@/lib/schemas";
import { computeTrackerSummary } from "@/lib/invoiceTracker";
import { resolveRequestEntitlement } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";
import type { InvoiceType } from "@/types";

import {
    buildConsolidatedGstCsv,
    buildInvoiceRegisterCsv,
    InvoiceAmountBoundsError,
    sanitizeFilenamePart,
} from "./exportInvoiceService";
import {
    PdfRenderTimeoutError,
    renderPdfBatch,
    resolveLocale,
    UnknownInvoiceTemplateError,
} from "./generatePdfService";

export const MAX_CA_PACK_BODY_BYTES = 12 * 1024 * 1024; // 12MB
export const MAX_CA_PACK_INVOICES = 25;
const CA_PACK_RENDER_BUDGET_MS = 48_000;

export const CaPackRequestSchema = z.object({
    periodLabel: z.string().trim().min(1).max(64).default("monthly"),
    locale: z.string().trim().max(16).optional(),
    invoices: z
        .array(StoredInvoiceSchema)
        .min(1, "Select at least one invoice to export.")
        .max(
            MAX_CA_PACK_INVOICES,
            `A CA Zip Pack can include up to ${MAX_CA_PACK_INVOICES} invoices per download.`
        ),
});

function buildUniquePdfFilename(
    invoiceNumber: string | undefined,
    index: number,
    usedFilenames: Set<string>
): string {
    const base = sanitizeFilenamePart(invoiceNumber) || `invoice-${index + 1}`;
    let candidate = `${base}.pdf`;
    let suffix = 2;
    while (usedFilenames.has(candidate.toLowerCase())) {
        candidate = `${base}-${suffix}.pdf`;
        suffix += 1;
    }
    usedFilenames.add(candidate.toLowerCase());
    return candidate;
}

export type CaPackRequestPayload = z.infer<typeof CaPackRequestSchema>;

export async function generateCaPackService(
    req: NextRequest,
    preValidated?: CaPackRequestPayload
) {
    let data = preValidated;
    if (!data) {
        const parsed = await parseJsonBody(
            req,
            CaPackRequestSchema,
            MAX_CA_PACK_BODY_BYTES
        );
        if (!parsed.ok) return parsed.response;
        data = parsed.data;
    }

    const invoices = data.invoices as InvoiceType[];
    const locale = resolveLocale(
        data.locale ?? req.nextUrl.searchParams.get("locale")
    );
    const safePeriod = sanitizeFilenamePart(data.periodLabel) || "monthly";

    const entitlement = await resolveRequestEntitlement(req);
    const hideWatermark = entitlement.capabilities.remove_watermark;

    try {
        // Build CSVs first so monetary bounds errors reject (400) before starting PDF work.
        const [gstSummaryCsv, invoiceRegisterCsv] = await Promise.all([
            buildConsolidatedGstCsv(invoices),
            buildInvoiceRegisterCsv(invoices),
        ]);

        // renderPdfBatch returns `pdfs` strictly aligned 1:1 with `invoices` input order.
        const { pdfs } = await renderPdfBatch(
            invoices.map((body) => ({
                body,
                locale,
                hideWatermark,
            })),
            { deadlineMs: Date.now() + CA_PACK_RENDER_BUDGET_MS }
        );

        const zip = new JSZip();
        const pdfFolder = zip.folder("pdfs");
        const seenNames = new Set<string>();
        const pdfFiles: string[] = [];

        for (let i = 0; i < invoices.length; i++) {
            const filename = buildUniquePdfFilename(
                invoices[i].details?.invoiceNumber,
                i,
                seenNames
            );
            const entryPath = `pdfs/${filename}`;
            pdfFiles.push(entryPath);
            if (pdfFolder) {
                pdfFolder.file(filename, pdfs[i]);
            } else {
                zip.file(entryPath, pdfs[i]);
            }
        }

        zip.file("gst-summary.csv", gstSummaryCsv);
        zip.file("invoice-register.csv", invoiceRegisterCsv);

        const summary = computeTrackerSummary(invoices);
        const manifest = {
            generator: "BillMint CA Pack",
            version: 1,
            generatedAt: new Date().toISOString(),
            periodLabel: data.periodLabel,
            locale,
            planTier: entitlement.tier,
            watermarkRemoved: hideWatermark,
            invoiceCount: invoices.length,
            summary,
            csvNotes: {
                gstSummary: "Invoice-level columns (Total Invoice Value, Paid Amount, Balance Due) are emitted on the first line item row of each invoice so spreadsheet SUM/pivots do not double-count multi-item invoices.",
            },
            files: [
                "gst-summary.csv",
                "invoice-register.csv",
                "manifest.json",
                ...pdfFiles,
            ],
        };

        zip.file("manifest.json", JSON.stringify(manifest, null, 2));

        const zipBytes = await zip.generateAsync({
            type: "uint8array",
            compression: "DEFLATE",
            compressionOptions: { level: 6 },
        });

        return new NextResponse(zipBytes, {
            status: 200,
            headers: {
                "Content-Type": "application/zip",
                "Content-Disposition": (() => {
                    const asciiPeriod =
                        safePeriod
                            .replace(/[^\x20-\x7E]/g, "")
                            .replace(/-+/g, "-")
                            .replace(/^-|-$/g, "") || "monthly";
                    const asciiName = `BillMint-CA-Pack-${asciiPeriod}.zip`;
                    const utf8Name = encodeURIComponent(
                        `BillMint-CA-Pack-${safePeriod}.zip`
                    );
                    return `attachment; filename="${asciiName}"; filename*=UTF-8''${utf8Name}`;
                })(),
                "Content-Length": String(zipBytes.byteLength),
                "Cache-Control": "no-store",
                "X-CA-Pack-Count": String(invoices.length),
                "X-BillMint-Pro": hideWatermark ? "1" : "0",
            },
        });
    } catch (error) {
        if (error instanceof InvoiceAmountBoundsError) {
            return NextResponse.json(
                { error: error.message },
                { status: 400 }
            );
        }
        if (error instanceof UnknownInvoiceTemplateError) {
            return NextResponse.json(
                { error: "Unknown invoice template in pack" },
                { status: 400 }
            );
        }
        if (error instanceof PdfRenderTimeoutError) {
            return NextResponse.json(
                {
                    error:
                        "CA Zip Pack generation timed out before all PDFs finished. Retry the batch or export fewer invoices at once.",
                },
                { status: 504 }
            );
        }
        console.error("CA Pack Generation Error:", error);
        return NextResponse.json(
            { error: "Failed to build Monthly CA Zip Pack" },
            { status: 500 }
        );
    }
}
