"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
    ArrowUpRight,
    Check,
    CheckCircle2,
    Copy,
    Bell,
    Printer,
    Smartphone,
    Zap,
} from "lucide-react";

import DynamicInvoiceTemplate from "@/app/components/templates/invoice-pdf/DynamicInvoiceTemplate";
import { DEFAULT_INVOICE_LABELS } from "@/app/components/templates/invoice-pdf/invoiceLabels";
import { formatDate, formatINR, formatNumberWithCommas } from "@/lib/helpers";
import { parseInvoiceDate } from "@/lib/invoiceTracker";
import {
    buildUpiIntentUrls,
    sendPublicLinkEvent,
    type PublicInvoiceLinkPayload,
} from "@/lib/paymentLink";

function formatMoney(amount: number, currency: string): string {
    const code = (currency || "INR").toUpperCase();
    if (code === "INR") return formatINR(amount);
    return `${code} ${formatNumberWithCommas(amount)}`;
}

export default function LiveInvoiceClient({
    payload: initialPayload,
}: {
    payload: PublicInvoiceLinkPayload;
}) {
    const [payload, setPayload] = useState<PublicInvoiceLinkPayload>(initialPayload);
    const [revokedNotice, setRevokedNotice] = useState(false);
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [copiedUpi, setCopiedUpi] = useState(false);
    const [copiedLink, setCopiedLink] = useState(false);
    const [isIos, setIsIos] = useState(false);
    const currentTemplateId = String(
        payload.invoiceSnapshot?.details?.pdfTemplate ?? "default"
    );
    const [readyTemplateId, setReadyTemplateId] = useState<string | null>(null);
    const templateReady = readyTemplateId === currentTemplateId;
    const sheetRef = useRef<HTMLDivElement | null>(null);
    const viewSentRef = useRef(false);

    useEffect(() => {
        const ua = navigator.userAgent || "";
        const iosDevice =
            /iPad|iPhone|iPod/i.test(ua) ||
            (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
        setIsIos(iosDevice);
    }, []);

    useEffect(() => {
        const el = sheetRef.current;
        if (!el) return;
        const checkReady = () => {
            if (el.querySelector("section")) {
                setReadyTemplateId(currentTemplateId);
                return true;
            }
            return false;
        };
        if (checkReady()) return;
        const observer = new MutationObserver(() => {
            if (checkReady()) observer.disconnect();
        });
        observer.observe(el, { childList: true, subtree: true });
        return () => observer.disconnect();
    }, [currentTemplateId]);
    const refreshSeqRef = useRef(0);
    const refreshAbortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        setPayload(initialPayload);
        setRevokedNotice(false);
    }, [initialPayload]);

    useEffect(() => {
        if (viewSentRef.current) return;
        viewSentRef.current = true;
        sendPublicLinkEvent(initialPayload.slug, "view");
    }, [initialPayload.slug]);

    useEffect(() => {
        let active = true;
        const refreshStatus = async () => {
            setNowMs(Date.now());
            const seq = ++refreshSeqRef.current;
            refreshAbortRef.current?.abort();
            const controller = new AbortController();
            refreshAbortRef.current = controller;
            try {
                const res = await fetch(
                    `/api/i/${encodeURIComponent(initialPayload.slug)}`,
                    { cache: "no-store", signal: controller.signal }
                );
                if (!active || seq !== refreshSeqRef.current) return;
                if (res.status === 404) {
                    setRevokedNotice(true);
                    return;
                }
                const data = await res.json().catch(() => ({}));
                if (!active || seq !== refreshSeqRef.current) return;
                if (res.ok && data?.ok && data?.link) {
                    setRevokedNotice(false);
                    setPayload(data.link as PublicInvoiceLinkPayload);
                }
            } catch {
                // Ignore aborts or transient offline errors.
            }
        };
        const onVisible = () => {
            if (document.visibilityState === "visible") {
                void refreshStatus();
            }
        };
        const timer = window.setInterval(() => {
            if (document.visibilityState === "visible") {
                void refreshStatus();
            } else {
                setNowMs(Date.now());
            }
        }, 60_000);
        window.addEventListener("focus", refreshStatus);
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            active = false;
            window.clearInterval(timer);
            refreshAbortRef.current?.abort();
            window.removeEventListener("focus", refreshStatus);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [initialPayload.slug]);

    const { invoiceSnapshot, paymentStatus, balanceDue, totalAmount, paidAmount, currency, upiId } =
        payload;

    const sellerName = invoiceSnapshot?.sender?.name?.trim() || "Seller";
    const clientName = invoiceSnapshot?.receiver?.name?.trim() || "Client";
    const isDraft = paymentStatus === "draft";
    const isPaid = paymentStatus === "paid" || (!isDraft && balanceDue <= 0);
    const isOverdue = useMemo(() => {
        if (isPaid || isDraft || !payload.dueDate) return false;
        const due = parseInvoiceDate(payload.dueDate);
        if (!due) return false;
        const now = new Date(nowMs);
        const nowDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
        const dueDay = Date.UTC(due.getFullYear(), due.getMonth(), due.getDate());
        return nowDay > dueDay;
    }, [isPaid, isDraft, payload.dueDate, nowMs]);

    // Never show a stale embedded full-total QR inside the template when partial, paid, draft, or revoked.
    const templateSnapshot = useMemo(() => {
        if (
            !revokedNotice &&
            paymentStatus === "unpaid" &&
            !isPaid
        ) {
            return invoiceSnapshot;
        }
        const rawUpi = invoiceSnapshot?.details?.paymentInformation?.upiId;
        if (!rawUpi) return invoiceSnapshot;
        return {
            ...invoiceSnapshot,
            details: {
                ...invoiceSnapshot.details,
                paymentInformation: {
                    ...invoiceSnapshot.details.paymentInformation,
                    upiId: "",
                },
            },
        };
    }, [invoiceSnapshot, revokedNotice, paymentStatus, isPaid]);

    const upiUrls = useMemo(() => {
        if (revokedNotice || isPaid || !upiId || currency !== "INR" || balanceDue <= 0) return null;
        return buildUpiIntentUrls({
            upiId,
            payeeName: sellerName,
            amount: balanceDue,
            invoiceNumber: payload.invoiceNumber,
            isIos,
        });
    }, [revokedNotice, isPaid, upiId, currency, balanceDue, sellerName, payload.invoiceNumber, isIos]);

    const handleUpiTap = () => {
        sendPublicLinkEvent(payload.slug, "upi_click");
    };

    const handlePrint = () => {
        if (!templateReady) return;
        sendPublicLinkEvent(payload.slug, "pdf_print");
        window.print();
    };

    const handleCopyUpi = async () => {
        if (!upiId) return;
        try {
            await navigator.clipboard.writeText(upiId);
            setCopiedUpi(true);
            setTimeout(() => setCopiedUpi(false), 1800);
        } catch {
            // Clipboard unavailable in some embedded webviews.
        }
    };

    const handleCopyLink = async () => {
        try {
            await navigator.clipboard.writeText(window.location.href);
            setCopiedLink(true);
            setTimeout(() => setCopiedLink(false), 1800);
        } catch {
            // Clipboard unavailable.
        }
    };

    const parsedDue = parseInvoiceDate(payload.dueDate);
    const dueLabel = parsedDue ? formatDate(parsedDue, "en-IN", "") : "";

    const viralHref =
        "https://billmint.in/?utm_source=live_link&utm_medium=payment_page&utm_campaign=trojan_horse";

    return (
        <div className="min-h-screen bg-slate-50 pb-14 print:bg-white print:pb-0">
            {/* Top action & payment header (hidden in print/PDF) */}
            <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur print:hidden">
                <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-semibold text-slate-900">
                                {sellerName}
                            </p>
                            {isDraft ? (
                                <span className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-500/20">
                                    Draft
                                </span>
                            ) : isPaid ? (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                                    <CheckCircle2 className="h-3 w-3" />
                                    Paid
                                </span>
                            ) : isOverdue ? (
                                <span className="inline-flex shrink-0 items-center rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20">
                                    Overdue
                                </span>
                            ) : paymentStatus === "partial" ? (
                                <span className="inline-flex shrink-0 items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20">
                                    Partial
                                </span>
                            ) : (
                                <span className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-500/20">
                                    Payment Due
                                </span>
                            )}
                        </div>
                        <p className="truncate text-xs text-slate-500">
                            Invoice {payload.invoiceNumber} · Billed to {clientName}
                        </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                        {!isPaid && !isDraft && !revokedNotice && payload.telegramDeepLink && (
                            <a
                                href={payload.telegramDeepLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 text-xs font-medium text-sky-700 transition-colors hover:bg-sky-100"
                                aria-label="Get invoice reminders on Telegram"
                            >
                                <Bell className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Telegram Alerts</span>
                            </a>
                        )}
                        <button
                            type="button"
                            onClick={handleCopyLink}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                            aria-label="Copy invoice link"
                        >
                            {copiedLink ? (
                                <>
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                    <span className="hidden sm:inline">Copied</span>
                                </>
                            ) : (
                                <>
                                    <Copy className="h-3.5 w-3.5" />
                                    <span className="hidden sm:inline">Copy Link</span>
                                </>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={handlePrint}
                            disabled={!templateReady}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            <Printer className="h-3.5 w-3.5" />
                            <span>Save PDF</span>
                        </button>
                    </div>
                </div>
            </header>

            <main className="mx-auto max-w-4xl px-4 pt-5 print:max-w-none print:px-0 print:pt-0">
                {revokedNotice && (
                    <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 print:hidden">
                        This invoice link was revoked by the seller. Please ask the sender for an updated link before paying.
                    </div>
                )}

                {/* 1-Click UPI Payment Panel (hidden in print/PDF) */}
                <section
                    data-testid="live-payment-panel"
                    className={`mb-6 rounded-2xl border p-5 shadow-sm print:hidden ${
                        isPaid
                            ? "border-emerald-200 bg-emerald-50/70"
                            : "border-slate-200 bg-white"
                    }`}
                >
                    {isDraft ? (
                        <div className="flex flex-col gap-1">
                            <p className="text-sm font-semibold text-slate-900">
                                Draft Invoice — Payment Not Requested Yet
                            </p>
                            <p className="text-xs text-slate-600">
                                This invoice is currently marked as a draft by {sellerName}. Payment options will appear once it is issued.
                            </p>
                        </div>
                    ) : isPaid ? (
                        <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                            <div className="flex items-center gap-3">
                                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                                    <CheckCircle2 className="h-6 w-6" />
                                </div>
                                <div>
                                    <p className="text-base font-bold text-emerald-950">
                                        Paid in Full — {formatMoney(totalAmount, currency)}
                                    </p>
                                    <p className="text-xs text-emerald-800">
                                        Thank you! This invoice has been marked paid by {sellerName}.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={handlePrint}
                                disabled={!templateReady}
                                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3.5 text-xs font-semibold text-emerald-900 transition-colors hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                <Printer className="h-3.5 w-3.5" />
                                Download Receipt PDF
                            </button>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
                            <div className="min-w-0 flex-1 space-y-3">
                                <div>
                                    <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                                        {paidAmount > 0 ? "Balance Due" : "Amount Due"}
                                        {dueLabel ? ` · Due ${dueLabel}` : ""}
                                    </p>
                                    <p className="mt-0.5 text-3xl font-bold tabular-nums tracking-tight text-slate-900">
                                        {formatMoney(balanceDue, currency)}
                                    </p>
                                    {paidAmount > 0 && (
                                        <p className="mt-0.5 text-xs text-slate-500">
                                            Total {formatMoney(totalAmount, currency)} · Paid{" "}
                                            {formatMoney(paidAmount, currency)}
                                        </p>
                                    )}
                                </div>

                                {upiUrls && upiId ? (
                                    <div className="space-y-2.5">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <a
                                                href={upiUrls.gpayUri}
                                                onClick={handleUpiTap}
                                                data-testid="pay-gpay"
                                                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-emerald-800"
                                            >
                                                <Smartphone className="h-3.5 w-3.5" />
                                                GPay
                                            </a>
                                            <a
                                                href={upiUrls.phonepeUri}
                                                onClick={handleUpiTap}
                                                data-testid="pay-phonepe"
                                                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-indigo-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-indigo-800"
                                            >
                                                PhonePe
                                            </a>
                                            <a
                                                href={upiUrls.paytmUri}
                                                onClick={handleUpiTap}
                                                data-testid="pay-paytm"
                                                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-sky-800"
                                            >
                                                Paytm
                                            </a>
                                            <a
                                                href={upiUrls.upiUri}
                                                onClick={handleUpiTap}
                                                data-testid="pay-upi-any"
                                                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
                                            >
                                                Any UPI App
                                            </a>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                                            <span>
                                                UPI ID:{" "}
                                                <span className="font-mono font-medium text-slate-900">
                                                    {upiId}
                                                </span>
                                            </span>
                                            <button
                                                type="button"
                                                onClick={handleCopyUpi}
                                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                            >
                                                {copiedUpi ? (
                                                    <>
                                                        <Check className="h-3 w-3 text-emerald-600" />
                                                        Copied
                                                    </>
                                                ) : (
                                                    <>
                                                        <Copy className="h-3 w-3" />
                                                        Copy
                                                    </>
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                ) : revokedNotice ? (
                                    <p className="text-xs font-medium text-rose-700">
                                        Payment actions are disabled for this revoked link. Please request an updated link from {sellerName}.
                                    </p>
                                ) : (
                                    <p className="text-xs text-slate-600">
                                        Please use the bank transfer details shown on the invoice below.
                                    </p>
                                )}
                            </div>

                            {upiUrls && (
                                <div className="hidden shrink-0 flex-col items-center rounded-xl border border-slate-200 bg-slate-50/70 p-3 md:flex">
                                    <div className="rounded-lg bg-white p-2 shadow-sm">
                                        <QRCodeSVG
                                            value={upiUrls.upiUri}
                                            size={104}
                                            level="M"
                                            includeMargin={false}
                                        />
                                    </div>
                                    <p className="mt-1.5 text-[10px] font-medium text-slate-600">
                                        Scan to pay via UPI
                                    </p>
                                </div>
                            )}
                        </div>
                    )}
                </section>

                {/* Print-only payment receipt summary so downloaded PDFs confirm Paid/Partial status */}
                {(!isDraft && (isPaid || paymentStatus === "partial")) && (
                    <div
                        data-testid="print-payment-summary"
                        className="mb-3 hidden items-center justify-between rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-xs text-slate-900 print:flex"
                    >
                        <span className="font-bold uppercase tracking-wider">
                            {isPaid ? "PAYMENT STATUS: PAID IN FULL" : "PAYMENT STATUS: PARTIALLY PAID"}
                        </span>
                        <span className="tabular-nums">
                            Paid: <strong>{formatMoney(isPaid ? totalAmount : paidAmount, currency)}</strong>
                            {" · "}
                            Balance Due: <strong>{formatMoney(isPaid ? 0 : balanceDue, currency)}</strong>
                        </span>
                    </div>
                )}

                {/* Actual styled invoice sheet */}
                <div
                    ref={sheetRef}
                    data-live-invoice-sheet=""
                    className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm print:overflow-visible print:rounded-none print:border-0 print:shadow-none"
                >
                    <DynamicInvoiceTemplate
                        {...templateSnapshot}
                        labels={DEFAULT_INVOICE_LABELS}
                        locale="en"
                        hideWatermark={payload.hideBranding}
                    />
                </div>

                {/* Trojan Horse Viral Footer Pill (hidden on Pro white-label print, classy subtle attribution on web) */}
                <div className="mt-8 flex justify-center print:hidden">
                    {!payload.hideBranding ? (
                        <a
                            href={viralHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid="trojan-horse-pill"
                            className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 shadow-sm transition-all hover:border-emerald-400 hover:shadow"
                        >
                            <Zap className="h-3.5 w-3.5 text-emerald-600" />
                            <span>
                                GST + UPI Invoice made in 15s on{" "}
                                <strong className="font-semibold text-slate-900">
                                    Bill<span className="text-emerald-600">Mint</span>
                                </strong>
                            </span>
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                Try Free
                                <ArrowUpRight className="h-3 w-3" />
                            </span>
                        </a>
                    ) : (
                        <p className="text-[11px] text-slate-400">
                            Invoice link powered by{" "}
                            <a
                                href={viralHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-medium text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline"
                            >
                                BillMint
                            </a>
                        </p>
                    )}
                </div>
            </main>
        </div>
    );
}
