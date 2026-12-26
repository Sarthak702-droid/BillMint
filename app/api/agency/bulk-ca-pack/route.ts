import JSZip from "jszip";
import { NextRequest, NextResponse } from "next/server";

import { type BrandProfile } from "@/lib/brands";
import {
    getInvoiceBrandIdentity,
    MAX_BULK_CA_PACK_TOTAL_INVOICES,
    sanitizeFolderSegment,
} from "@/lib/bulkCaPack";
import { getInvoiceMonthKey } from "@/lib/caPack";
import { computeTrackerSummary } from "@/lib/invoiceTracker";
import { BulkCaPackRequestSchema } from "@/lib/schemas";
import { recordAuditLog } from "@/lib/server/auditLog";
import { listBrandsForUser } from "@/lib/server/brandStore";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { requirePlanTier } from "@/lib/server/requirePlan";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { parseJsonBody } from "@/lib/server/validateRequest";
import { getWorkspaceSettings } from "@/lib/server/workspaceSettingsStore";
import {
    buildConsolidatedGstCsv,
    buildInvoiceRegisterCsv,
    InvoiceAmountBoundsError,
    sanitizeCsvCell,
    sanitizeFilenamePart,
} from "@/services/invoice/server/exportInvoiceService";
import {
    PdfRenderTimeoutError,
    renderPdfBatch,
    resolveLocale,
    UnknownInvoiceTemplateError,
} from "@/services/invoice/server/generatePdfService";
import type { InvoiceType } from "@/types";

const BULK_CA_PACK_RATE_LIMIT = 10;
const BULK_CA_PACK_WINDOW_MS = 60_000;
const MAX_BULK_BODY_BYTES = 16 * 1024 * 1024;
const BULK_RENDER_BUDGET_MS = 50_000;
const MAX_CLOUD_INVOICE_FETCH = 500;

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

function buildUniqueFolderName(
    label: string,
    usedFolders: Set<string>
): string {
    const base = sanitizeFolderSegment(label);
    let candidate = base;
    let suffix = 2;
    while (usedFolders.has(candidate.toLowerCase())) {
        candidate = `${base}-${suffix}`;
        suffix += 1;
    }
    usedFolders.add(candidate.toLowerCase());
    return candidate;
}

type BrandBucket = {
    key: string;
    brandId: string | null;
    label: string;
    gstin: string;
    folderName: string;
    invoices: InvoiceType[];
};

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `agency-bulk-ca-pack:${getClientKey(req)}`,
        BULK_CA_PACK_RATE_LIMIT,
        BULK_CA_PACK_WINDOW_MS
    );
    if (!limited.allowed) {
        return NextResponse.json(
            { ok: false, error: "Too many Bulk CA Pack requests. Please wait." },
            {
                status: 429,
                headers: { "Retry-After": String(limited.retryAfterSeconds) },
            }
        );
    }

    const gate = await requirePlanTier(req, "agency", { requireAuth: true, allowGrace: true, requiredFeature: "bulk_ca_pack", requiredPermission: "export_ca_pack" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to export Bulk CA Packs." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            { ok: false, error: "Signed-in account changed. Reload and retry." },
            { status: 409 }
        );
    }

    const parsed = await parseJsonBody(
        req,
        BulkCaPackRequestSchema,
        MAX_BULK_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    const { month, locale: rawLocale, brandKeys, brandIds, invoices: rawInvoices } =
        parsed.data;
    const locale = resolveLocale(rawLocale ?? req.nextUrl.searchParams.get("locale"));

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    if (gate.entitlement.portalRole === "user") {
        const ws = await getWorkspaceSettings(workspaceOwnerId);
        if (ws.lookupError) {
            return NextResponse.json(
                {
                    ok: false,
                    error: "Could not verify workspace export permissions right now. Please retry.",
                },
                { status: 503, headers: { "Cache-Control": "no-store" } }
            );
        }
        if (!ws.settings.allowUserExports) {
            return NextResponse.json(
                {
                    ok: false,
                    code: "EXPORTS_DISABLED_BY_ADMIN",
                    error: "Bulk CA Pack exports are currently disabled for Team Users by your Workspace Admin.",
                },
                { status: 403, headers: { "Cache-Control": "no-store" } }
            );
        }
    }

    // Load saved brands best-effort so GSTIN/name matching resolves cleanly.
    let savedBrands: BrandProfile[] = [];
    const brandsRes = await listBrandsForUser(workspaceOwnerId);
    if (brandsRes.ok) {
        savedBrands = brandsRes.brands;
    }

    let sourceInvoices: InvoiceType[] = [];
    if (rawInvoices && rawInvoices.length > 0) {
        sourceInvoices = rawInvoices as InvoiceType[];
    } else {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
            return NextResponse.json(
                { ok: false, error: "Cloud invoice storage is not configured." },
                { status: 503 }
            );
        }
        let lastId: string | null = null;
        for (;;) {
            let query = supabase
                .from("cloud_invoices")
                .select("id, invoice_data")
                .eq("user_id", workspaceOwnerId)
                .is("deleted_at", null)
                .order("id", { ascending: true })
                .limit(MAX_CLOUD_INVOICE_FETCH);
            if (lastId !== null) {
                query = query.gt("id", lastId);
            }
            const { data, error } = await query;
            if (error) {
                return NextResponse.json(
                    { ok: false, error: "Could not load synced invoices for Bulk CA Pack." },
                    { status: 500 }
                );
            }
            const page = (data ?? []) as Array<{ id?: unknown; invoice_data?: unknown }>;
            for (const row of page) {
                if (row.invoice_data && typeof row.invoice_data === "object") {
                    sourceInvoices.push(row.invoice_data as InvoiceType);
                }
            }
            if (page.length < MAX_CLOUD_INVOICE_FETCH) break;
            const nextCursor = page[page.length - 1]?.id;
            if (typeof nextCursor !== "string" || !nextCursor) break;
            lastId = nextCursor;
        }
    }

    const allowedKeys =
        brandKeys && brandKeys.length > 0 ? new Set(brandKeys) : null;
    const allowedIds =
        brandIds && brandIds.length > 0 ? new Set(brandIds) : null;

    const bucketMap = new Map<string, BrandBucket>();
    const usedFolders = new Set<string>();
    let totalMatched = 0;

    for (const inv of sourceInvoices) {
        if (getInvoiceMonthKey(inv) !== month) continue;
        const identity = getInvoiceBrandIdentity(inv, savedBrands);
        if (allowedKeys || allowedIds) {
            const matchesKey = allowedKeys?.has(identity.key) ?? false;
            const matchesId =
                identity.brandId !== null && (allowedIds?.has(identity.brandId) ?? false);
            if (!matchesKey && !matchesId) continue;
        }

        totalMatched += 1;
        if (totalMatched > MAX_BULK_CA_PACK_TOTAL_INVOICES) {
            return NextResponse.json(
                {
                    ok: false,
                    error: `Selected brands contain more than ${MAX_BULK_CA_PACK_TOTAL_INVOICES} invoices for ${month}. Export fewer brands per ZIP download.`,
                },
                { status: 400 }
            );
        }

        const existing = bucketMap.get(identity.key);
        if (existing) {
            existing.invoices.push(inv);
        } else {
            bucketMap.set(identity.key, {
                key: identity.key,
                brandId: identity.brandId,
                label: identity.label,
                gstin: identity.gstin,
                folderName: buildUniqueFolderName(identity.label, usedFolders),
                invoices: [inv],
            });
        }
    }

    const buckets = Array.from(bucketMap.values()).sort((a, b) =>
        a.label.localeCompare(b.label)
    );

    if (buckets.length === 0 || totalMatched === 0) {
        return NextResponse.json(
            {
                ok: false,
                error: `No invoices found for ${month} across the selected brands.`,
            },
            { status: 400 }
        );
    }

    try {
        const brandCsvs: Array<{
            bucket: BrandBucket;
            gstCsv: string;
            registerCsv: string;
            summary: ReturnType<typeof computeTrackerSummary>;
        }> = [];

        const summaryRows: string[] = [
            [
                "Brand",
                "GSTIN",
                "Folder",
                "Currency",
                "Invoice Count",
                "Invoiced Total",
                "Paid Total",
                "Balance Due",
                "Overdue Amount",
                "Overdue Count",
            ]
                .map(sanitizeCsvCell)
                .join(","),
        ];

        const flatInvoices: Array<{
            bucketFolder: string;
            invoice: InvoiceType;
            pdfFilename: string;
        }> = [];

        for (const bucket of buckets) {
            const [gstCsv, registerCsv] = await Promise.all([
                buildConsolidatedGstCsv(bucket.invoices),
                buildInvoiceRegisterCsv(bucket.invoices),
            ]);
            const summary = computeTrackerSummary(bucket.invoices);
            brandCsvs.push({ bucket, gstCsv, registerCsv, summary });

            for (const cur of summary.currencies) {
                const totals = summary.byCurrency[cur];
                if (!totals) continue;
                const currencyCount = bucket.invoices.filter(
                    (inv) =>
                        String(inv.details?.currency || "INR")
                            .trim()
                            .toUpperCase() === cur
                ).length;
                summaryRows.push(
                    [
                        bucket.label,
                        bucket.gstin || "",
                        `brands/${bucket.folderName}`,
                        cur,
                        String(currencyCount),
                        totals.totalBilled.toFixed(2),
                        totals.totalCollected.toFixed(2),
                        totals.totalOutstanding.toFixed(2),
                        totals.totalOverdue.toFixed(2),
                        String(summary.overdueCount),
                    ]
                        .map(sanitizeCsvCell)
                        .join(",")
                );
            }

            const seenPdfNames = new Set<string>();
            for (let i = 0; i < bucket.invoices.length; i++) {
                const inv = bucket.invoices[i];
                const pdfFilename = buildUniquePdfFilename(
                    inv.details?.invoiceNumber,
                    i,
                    seenPdfNames
                );
                flatInvoices.push({
                    bucketFolder: bucket.folderName,
                    invoice: inv,
                    pdfFilename,
                });
            }
        }

        const { pdfs } = await renderPdfBatch(
            flatInvoices.map((item) => ({
                body: item.invoice,
                locale,
                hideWatermark: true,
            })),
            { deadlineMs: Date.now() + BULK_RENDER_BUDGET_MS }
        );

        const zip = new JSZip();
        const fileList: string[] = ["summary-all-brands.csv", "manifest.json"];

        zip.file("summary-all-brands.csv", `${summaryRows.join("\n")}\n`);

        for (const item of brandCsvs) {
            const folderPath = `brands/${item.bucket.folderName}`;
            const gstPath = `${folderPath}/gst-summary.csv`;
            const regPath = `${folderPath}/invoice-register.csv`;
            zip.file(gstPath, item.gstCsv);
            zip.file(regPath, item.registerCsv);
            fileList.push(gstPath, regPath);
        }

        for (let i = 0; i < flatInvoices.length; i++) {
            const item = flatInvoices[i];
            const pdfPath = `brands/${item.bucketFolder}/pdfs/${item.pdfFilename}`;
            zip.file(pdfPath, pdfs[i]);
            fileList.push(pdfPath);
        }

        const manifest = {
            generator: "BillMint Agency Bulk CA Pack",
            version: 1,
            generatedAt: new Date().toISOString(),
            month,
            locale,
            planTier: gate.entitlement.tier,
            watermarkRemoved: true,
            brandCount: buckets.length,
            invoiceCount: flatInvoices.length,
            brands: brandCsvs.map(({ bucket, summary }) => ({
                name: bucket.label,
                gstin: bucket.gstin || null,
                folder: `brands/${bucket.folderName}`,
                invoiceCount: bucket.invoices.length,
                summary,
            })),
            files: fileList,
        };

        zip.file("manifest.json", JSON.stringify(manifest, null, 2));

        const zipBytes = await zip.generateAsync({
            type: "uint8array",
            compression: "DEFLATE",
            compressionOptions: { level: 6 },
        });

        const safeMonth = sanitizeFilenamePart(month) || "monthly";
        const asciiName = `BillMint-Bulk-CA-Pack-${safeMonth}.zip`;
        void recordAuditLog({
            workspaceOwnerId: gate.entitlement.workspaceOwnerId ?? userId,
            actorUserId: userId,
            actorRole: gate.entitlement.workspaceRole,
            action: "export.bulk_ca_pack_downloaded",
            resource: "/api/agency/bulk-ca-pack",
            status: "allowed",
            req,
            metadata: {
                brandCount: buckets.length,
                invoiceCount: flatInvoices.length,
            },
        });

        return new NextResponse(zipBytes, {
            status: 200,
            headers: {
                "Content-Type": "application/zip",
                "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(asciiName)}`,
                "Content-Length": String(zipBytes.byteLength),
                "Cache-Control": "no-store",
                "X-Bulk-CA-Brands": String(buckets.length),
                "X-Bulk-CA-Invoices": String(flatInvoices.length),
            },
        });
    } catch (error) {
        if (error instanceof InvoiceAmountBoundsError) {
            return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
        }
        if (error instanceof UnknownInvoiceTemplateError) {
            return NextResponse.json(
                { ok: false, error: "Unknown invoice template in Bulk CA Pack." },
                { status: 400 }
            );
        }
        if (error instanceof PdfRenderTimeoutError) {
            return NextResponse.json(
                {
                    ok: false,
                    error: "Bulk CA Pack timed out before all PDFs finished. Select fewer brands and retry.",
                },
                { status: 504 }
            );
        }
        console.error("[billmint:bulk-ca-pack] generation error:", error);
        return NextResponse.json(
            { ok: false, error: "Failed to build Bulk Monthly CA Pack." },
            { status: 500 }
        );
    }
}
