import React, { ReactNode } from "react";

// Labels & theme
import { DEFAULT_INVOICE_LABELS, type InvoiceTemplateExtras } from "./invoiceLabels";

// Variables
import { DEFAULT_LOCALE, dirForLocale } from "@/lib/variables";
import {
    densityScale,
    fontStack,
    resolveTheme,
    type InvoiceTheme,
} from "./invoiceTheme";

// Parts
import type { PartCtx } from "./parts";

// Types
import type { InvoiceType } from "@/types";

export type TemplateProps = InvoiceType & InvoiceTemplateExtras;

/**
 * Builds the context every layout part needs, from whatever props the template
 * was given. Missing labels fall back to English and a missing theme to the
 * default, so an invoice saved before theming existed still renders.
 */
export function templateCtx(data: TemplateProps): PartCtx {
    /*
     * The theme normally travels with the invoice (details.theme). The explicit
     * `theme` prop is an override, used by the gallery to preview a change
     * before it is committed to the form.
     */
    const theme: InvoiceTheme = resolveTheme(data.theme ?? data.details?.theme);
    return {
        data,
        labels: data.labels ?? DEFAULT_INVOICE_LABELS,
        theme,
        scale: densityScale(theme.density),
        // Defaults to English so a template rendered without one (a gallery
        // miniature, a test) still formats money rather than throwing.
        locale: data.locale ?? DEFAULT_LOCALE,
        dir: dirForLocale(data.locale ?? DEFAULT_LOCALE),
    };
}

function WatermarkMark({
    size = 14,
    bracketColor = "#10B981",
    inkColor = "#0F172A",
}: {
    size?: number;
    bracketColor?: string;
    inkColor?: string;
}) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 36 36"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="shrink-0"
            aria-hidden="true"
        >
            <path
                d="M3 11V6C3 4.34315 4.34315 3 6 3H11"
                stroke={bracketColor}
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <path
                d="M25 3H30C31.6569 3 33 4.34315 33 6V11"
                stroke={bracketColor}
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <path
                d="M33 25V30C33 31.6569 31.6569 33 30 33H25"
                stroke={bracketColor}
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <path
                d="M11 33H6C4.34315 33 3 31.6569 3 30V25"
                stroke={bracketColor}
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <rect
                x="10"
                y="9"
                width="16"
                height="18"
                rx="2.5"
                stroke={inkColor}
                strokeWidth="2.4"
            />
            <line
                x1="14"
                y1="14.5"
                x2="22"
                y2="14.5"
                stroke={inkColor}
                strokeWidth="2.2"
                strokeLinecap="round"
            />
            <line
                x1="14"
                y1="19"
                x2="20"
                y2="19"
                stroke={inkColor}
                strokeWidth="2.2"
                strokeLinecap="round"
            />
            <circle cx="21.5" cy="22.8" r="1.8" fill={bracketColor} />
        </svg>
    );
}

/**
 * The sheet every layout sits on.
 *
 * Owns the things that must be identical across templates — the A4-ish page,
 * the chosen typeface, and the density padding — so a layout only concerns
 * itself with arrangement.
 *
 * The tall min-height is scoped to print (page.pdf() emulates print media) and
 * to lg screens, so it fills an A4 page without padding out a phone preview
 * with 960px of empty white.
 *
 * 1123px is A4 at 96dpi, matching PDF_VIEWPORT in services/invoice/server/
 * pdfPage.ts. It used to be 60rem (960px), which is 163px short of the page —
 * invisible while the PDF had a 0.4in margin, but with the margin removed a
 * full-bleed rail or sidebar stopped ~1.7cm above the bottom of the paper and
 * left a white band under it.
 */
export default function TemplateFrame({
    ctx,
    children,
    bare = false,
}: {
    ctx: PartCtx;
    children: ReactNode;
    /** Skips the page padding, for layouts that paint edge-to-edge. */
    bare?: boolean;
}) {
    const { theme, scale, dir, data } = ctx;
    const hideWatermark = Boolean((data as TemplateProps).hideWatermark);

    return (
        <section
            // The PDF is standalone HTML with no surrounding document to
            // inherit direction from, so the sheet declares its own.
            dir={dir}
            style={{ fontFamily: fontStack(theme.fontId), color: "#111827" }}
        >
            <div
                /*
                 * The rounded corners and clipping are for the on-screen
                 * preview only.
                 *
                 * In print they did real damage: rounding cut the corners off a
                 * full-bleed header now that the page has no margin, and
                 * `overflow-hidden` on the sheet is a pagination hazard —
                 * anything landing on page 2 can be clipped away entirely.
                 */
                className={`relative flex min-h-[30rem] flex-col overflow-hidden rounded-xl bg-white lg:min-h-[60rem] print:min-h-[1123px] print:overflow-visible print:rounded-none ${
                    bare ? "" : scale.page
                }`}
            >
                {!hideWatermark && (
                    <div
                        aria-hidden="true"
                        dir="ltr"
                        data-watermark="diagonal"
                        className="pointer-events-none absolute inset-0 z-10 flex select-none items-center justify-center overflow-hidden print:fixed print:inset-0 print:overflow-hidden"
                    >
                        <div
                            className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-9 py-4"
                            style={{
                                transform: "rotate(-24deg)",
                                borderColor: "rgba(15, 23, 42, 0.085)",
                                backgroundColor: "rgba(255, 255, 255, 0.02)",
                            }}
                        >
                            <div className="flex items-center gap-2.5">
                                <WatermarkMark
                                    size={24}
                                    bracketColor="rgba(16, 185, 129, 0.2)"
                                    inkColor="rgba(15, 23, 42, 0.1)"
                                />
                                <span
                                    className="text-2xl font-extrabold uppercase tracking-[0.22em] sm:text-3xl"
                                    style={{ color: "rgba(15, 23, 42, 0.08)" }}
                                >
                                    BILL
                                    <span style={{ color: "rgba(16, 185, 129, 0.16)" }}>
                                        MINT
                                    </span>
                                </span>
                            </div>
                            <span
                                className="mt-1 text-[10px] font-bold uppercase tracking-[0.34em]"
                                style={{ color: "rgba(15, 23, 42, 0.095)" }}
                            >
                                FREE PLAN · BILLMINT.IN
                            </span>
                        </div>
                    </div>
                )}

                {children}

                {!hideWatermark && (
                    <div
                        dir="ltr"
                        data-watermark="footer"
                        className={`relative z-20 mt-auto ${
                            bare ? "" : "pt-4"
                        }`}
                        style={{
                            pageBreakInside: "avoid",
                            breakInside: "avoid",
                        }}
                    >
                        <div
                            className={`flex flex-wrap items-center justify-between gap-2 text-[9.5px] leading-tight text-slate-600 ${
                                bare
                                    ? "border-t border-slate-200/90 bg-slate-50/90 px-6 py-2.5 sm:px-10"
                                    : "rounded-md border border-slate-200/90 bg-slate-50/90 px-3.5 py-2"
                            }`}
                        >
                            <span className="inline-flex items-center gap-1.5">
                                <WatermarkMark size={13} />
                                <span>
                                    ⚡ GST + UPI Invoice made in 15s on{" "}
                                    <strong className="font-semibold text-slate-800">
                                        Bill<span className="text-emerald-600">Mint</span>
                                    </strong>
                                </span>
                                <span className="rounded border border-emerald-600/25 bg-emerald-50 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-emerald-800">
                                    Free Plan
                                </span>
                            </span>
                            <a
                                href="https://billmint.in/?utm_source=invoice_footer&utm_medium=pdf&utm_campaign=trojan_horse"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-emerald-700 no-underline hover:text-emerald-900"
                            >
                                Try Free → billmint.in
                            </a>
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
}
