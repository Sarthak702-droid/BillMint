import React from "react";
import { resolveRequestEntitlement } from "@/lib/server/requirePlan";
import { NextRequest, NextResponse } from "next/server";

// Next Intl
import { getMessages } from "@/i18n/messages";

// Invoice document labels
import { buildInvoiceLabels } from "@/app/components/templates/invoice-pdf/invoiceLabels";

// Helpers
import { getInvoiceTemplate } from "@/lib/helpers";

// Variables
import { DEFAULT_LOCALE, LOCALES } from "@/lib/variables";

/** Only known locales are accepted; anything else falls back to the default. */
export function resolveLocale(requested: string | null | undefined): string {
    if (requested && LOCALES.some((locale) => locale.code === requested)) {
        return requested;
    }
    return DEFAULT_LOCALE;
}

// Validation
import { InvoiceSchema } from "@/lib/schemas";
import { parseJsonBody } from "@/lib/server/validateRequest";

// Generated stylesheet
import { PDF_TAILWIND_CSS } from "@/lib/pdfStyles.generated";

// Browser
import { withPdfPage } from "./pdfPage";
import { getCachedPdf, pdfCacheKey, setCachedPdf } from "./pdfCache";

// Types
import { InvoiceType } from "@/types";

export class UnknownInvoiceTemplateError extends Error {
    constructor(templateId: number) {
        super(`Unknown invoice template: ${templateId}`);
        this.name = "UnknownInvoiceTemplateError";
    }
}

export class PdfRenderTimeoutError extends Error {
    constructor(completed: number, total: number) {
        super(
            `PDF batch exceeded its time budget after ${completed} of ${total} invoices.`
        );
        this.name = "PdfRenderTimeoutError";
    }
}

export type PdfBatchRenderItem = {
    body: InvoiceType;
    locale: string;
    hideWatermark: boolean;
};

export type PdfBatchRenderResult = {
    pdfs: Uint8Array[];
    cacheHits: boolean[];
};

export type PdfBatchRenderOptions = {
    /** Optional epoch ms deadline to abort cleanly before an HTTP timeout. */
    deadlineMs?: number;
};

function wrapHtmlWithInlineStyles(bodyMarkup: string): string {
    return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${PDF_TAILWIND_CSS}</style></head><body>${bodyMarkup}</body></html>`;
}

/**
 * Renders one or more pre-validated invoices (via `InvoiceSchema` or `StoredInvoiceSchema`) into A4 PDF buffers without re-running strict `InvoiceSchema`.
 *
 * Uses the in-memory LRU cache per invoice+locale+watermark key and renders any
 * cache misses sequentially on the single shared Chromium page with inlined CSS
 * and an optional deadline guard.
 */
export async function renderPdfBatch(
    items: PdfBatchRenderItem[],
    options?: PdfBatchRenderOptions
): Promise<PdfBatchRenderResult> {
    const results: Array<Uint8Array | null> = new Array(items.length).fill(null);
    const cacheHits: boolean[] = new Array(items.length).fill(false);

    type PendingRender = {
        index: number;
        cacheKey: string;
        htmlDocument: string;
    };

    const pending: PendingRender[] = [];

    // Lazy-loaded once only if at least one item misses cache.
    let ReactDOMServer: typeof import("react-dom/server") | null = null;
    const messagesByLocale = new Map<
        string,
        Awaited<ReturnType<typeof getMessages>>
    >();

    const deadlineMs = options?.deadlineMs;

    for (let i = 0; i < items.length; i++) {
        if (deadlineMs !== undefined && Date.now() >= deadlineMs) {
            throw new PdfRenderTimeoutError(0, items.length);
        }
        const { body, locale, hideWatermark } = items[i];
        const normalizedLocale = resolveLocale(locale);
        const cacheKey = `${pdfCacheKey(body, normalizedLocale)}:wm=${hideWatermark ? "0" : "1"}`;
        const cached = getCachedPdf(cacheKey);
        if (cached) {
            results[i] = cached;
            cacheHits[i] = true;
            continue;
        }

        const templateId = body.details.pdfTemplate;
        const InvoiceTemplate = await getInvoiceTemplate(templateId);
        if (!InvoiceTemplate) {
            throw new UnknownInvoiceTemplateError(templateId);
        }

        if (!ReactDOMServer) {
            ReactDOMServer = (await import("react-dom/server")).default;
        }

        let messages = messagesByLocale.get(normalizedLocale);
        if (!messages) {
            messages = await getMessages(normalizedLocale);
            messagesByLocale.set(normalizedLocale, messages);
        }

        const markup = ReactDOMServer.renderToStaticMarkup(
            React.createElement(InvoiceTemplate, {
                ...body,
                labels: buildInvoiceLabels(messages),
                locale: normalizedLocale,
                hideWatermark,
            })
        );

        pending.push({
            index: i,
            cacheKey,
            htmlDocument: wrapHtmlWithInlineStyles(markup),
        });
    }

    if (pending.length > 0) {
        let completedCount = 0;

        if (deadlineMs !== undefined && Date.now() >= deadlineMs) {
            throw new PdfRenderTimeoutError(0, pending.length);
        }

        await withPdfPage(
            async (page, signal) => {
                for (let j = 0; j < pending.length; j++) {
                    const entry = pending[j];
                    if (
                        signal.aborted ||
                        (deadlineMs !== undefined && Date.now() >= deadlineMs)
                    ) {
                        throw new PdfRenderTimeoutError(
                            completedCount,
                            pending.length
                        );
                    }

                    const remainingMs =
                        deadlineMs !== undefined
                            ? Math.max(250, deadlineMs - Date.now())
                            : 30000;

                    await page.setContent(entry.htmlDocument, {
                        waitUntil: "domcontentloaded",
                        timeout: Math.min(30000, remainingMs),
                    });

                    if (
                        signal.aborted ||
                        (deadlineMs !== undefined && Date.now() >= deadlineMs)
                    ) {
                        throw new PdfRenderTimeoutError(
                            completedCount,
                            pending.length
                        );
                    }

                    await page
                        .evaluate(() =>
                            document.fonts.ready.then(() => undefined)
                        )
                        .catch(() => undefined);

                    if (
                        signal.aborted ||
                        (deadlineMs !== undefined && Date.now() >= deadlineMs)
                    ) {
                        throw new PdfRenderTimeoutError(
                            completedCount,
                            pending.length
                        );
                    }

                    const pdf = await page.pdf({
                        format: "a4",
                        printBackground: true,
                        margin: {
                            top: "0",
                            right: "0",
                            bottom: "0",
                            left: "0",
                        },
                    });

                    if (signal.aborted) {
                        throw new PdfRenderTimeoutError(
                            completedCount,
                            pending.length
                        );
                    }

                    // Persist each rendered invoice immediately so partial
                    // progress stays warm in cache if a later item times out.
                    setCachedPdf(entry.cacheKey, pdf);
                    results[entry.index] = pdf;
                    completedCount = j + 1;
                }
            },
            {
                deadlineMs,
                createTimeoutError: () =>
                    new PdfRenderTimeoutError(completedCount, pending.length),
            }
        );
    }

    return {
        pdfs: results as Uint8Array[],
        cacheHits,
    };
}

/**
 * Server-side Pro license check for watermark removal.
 *
 * Checks `BILLMINT_PRO_KEYS` first, then Supabase `pro_licenses` when configured.
 * Never trusts the bare `?hideWatermark=1` query param alone.
 */
function isServerPdfProOnly(): boolean {
    const mode = process.env.PDF_SERVER_MODE?.trim().toLowerCase();
    if (mode === "all") return false;
    if (mode === "pro_only") return true;
    // Default: protect serverless Chromium costs in production; allow all in dev/test unless overridden.
    return process.env.NODE_ENV === "production";
}

async function tryExternalPdfWorker(params: {
    body: InvoiceType;
    locale: string;
    hideWatermark: boolean;
}): Promise<Uint8Array | null> {
    const workerUrl = process.env.PDF_WORKER_URL?.trim();
    if (!workerUrl) return null;
    try {
        const headers: Record<string, string> = {
            "Content-Type": "application/json",
        };
        const secret = process.env.PDF_WORKER_SECRET?.trim();
        if (secret) {
            headers["Authorization"] = `Bearer ${secret}`;
        }
        const res = await fetch(
            `${workerUrl.replace(/\/$/, "")}/render?locale=${encodeURIComponent(params.locale)}&hideWatermark=${params.hideWatermark ? "1" : "0"}`,
            {
                method: "POST",
                headers,
                body: JSON.stringify(params.body),
                signal: AbortSignal.timeout(25_000),
            }
        );
        if (!res.ok) {
            console.warn("[billmint:pdf-worker] non-OK response:", res.status);
            return null;
        }
        return new Uint8Array(await res.arrayBuffer());
    } catch (err) {
        console.warn("[billmint:pdf-worker] worker unreachable, falling back:", err instanceof Error ? err.message : String(err));
        return null;
    }
}

/**
 * Generate a PDF document of an invoice based on the provided data.
 *
 * Infra Cost Control:
 * - In production (`PDF_SERVER_MODE=pro_only`, default), server-side Chromium
 *   is restricted to Pro/Agency users so free viral traffic stays zero-cost via
 *   client-side `@media print` A4 Save-as-PDF.
 * - When `PDF_WORKER_URL` is set (e.g. cheap Hetzner/Contabo VPS worker),
 *   rendering is offloaded off serverless Chromium first.
 */
export async function generatePdfService(req: NextRequest) {
    // Client-side zod validation is bypassable by calling this route directly,
    // so the body is re-validated (and size-capped) here.
    const parsed = await parseJsonBody(req, InvoiceSchema);
    if (!parsed.ok) return parsed.response;

    const body = parsed.data as InvoiceType;
    const locale = resolveLocale(req.nextUrl.searchParams.get("locale"));
    const entitlement = await resolveRequestEntitlement(req);
    const isProServerAllowed = entitlement.capabilities.remove_watermark;

    if (isServerPdfProOnly() && !isProServerAllowed) {
        return NextResponse.json(
            {
                ok: false,
                code: "client_pdf_required",
                error: "Free tier uses instant browser Save as PDF (zero server cost). Upgrade to BillMint Pro for 1-click watermark-free Cloud PDFs.",
            },
            { status: 402, headers: { "Cache-Control": "no-store" } }
        );
    }

    const hideWatermark =
        req.nextUrl.searchParams.get("hideWatermark") === "1" &&
        isProServerAllowed;

    try {
        const workerPdf = await tryExternalPdfWorker({
            body,
            locale,
            hideWatermark,
        });
        if (workerPdf) {
            return pdfResponse(workerPdf, false);
        }

        const { pdfs, cacheHits } = await renderPdfBatch([
            { body, locale, hideWatermark },
        ]);
        return pdfResponse(pdfs[0], cacheHits[0]);
    } catch (error) {
        if (error instanceof UnknownInvoiceTemplateError) {
            return NextResponse.json(
                { error: "Unknown invoice template" },
                { status: 400 }
            );
        }
        console.error("PDF Generation Error:", error);
        return NextResponse.json(
            { error: "Failed to generate PDF" },
            { status: 500 }
        );
    }
}

/**
 * Builds the PDF response.
 */
function pdfResponse(pdf: Uint8Array, cacheHit: boolean) {
    return new NextResponse(pdf, {
        headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": "inline; filename=invoice.pdf",
            "Content-Length": String(pdf.byteLength),
            "Cache-Control": "no-store",
            "X-Pdf-Cache": cacheHit ? "hit" : "miss",
        },
        status: 200,
    });
}
