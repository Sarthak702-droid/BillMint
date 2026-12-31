import { formatDate, formatNumberWithCommas } from "@/lib/helpers";
import { parseInvoiceDate } from "@/lib/invoiceTracker";
import { isValidUpiId } from "@/lib/indianStates";
import type { PaymentStatus } from "@/lib/invoiceTracker";
import { BASE_URL } from "@/lib/variables";
import type { InvoiceType } from "@/types";

export type PaymentLinkEventType = "view" | "upi_click" | "pdf_print";

export type PaymentLinkSummary = {
    slug: string;
    liveUrl: string;
    invoiceNumber: string;
    paymentStatus: PaymentStatus;
    paidAmount: number;
    totalAmount: number;
    currency: string;
    upiId: string | null;
    dueDate: string | null;
    hideBranding: boolean;
    isActive: boolean;
    viewCount: number;
    uniqueViewerCount: number;
    upiClickCount: number;
    firstViewedAt: string | null;
    lastViewedAt: string | null;
    lastUpiClickAt: string | null;
    createdAt: string;
    updatedAt: string;
};

export type PublicInvoiceLinkPayload = {
    slug: string;
    invoiceNumber: string;
    invoiceSnapshot: InvoiceType;
    paymentStatus: PaymentStatus;
    paidAmount: number;
    totalAmount: number;
    balanceDue: number;
    currency: string;
    upiId: string | null;
    dueDate: string | null;
    hideBranding: boolean;
    telegramDeepLink?: string | null;
    updatedAt: string;
};

export const PAYMENT_LINK_SLUG_REGEX = /^[A-Za-z0-9]{8,24}$/;

export function isValidPaymentLinkSlug(slug: string): boolean {
    return PAYMENT_LINK_SLUG_REGEX.test(slug.trim());
}

export function buildLiveLinkUrl(slug: string, origin?: string): string {
    const cleanOrigin = (
        origin ||
        (typeof window !== "undefined" ? window.location.origin : BASE_URL)
    ).replace(/\/+$/, "");
    return `${cleanOrigin}/i/${encodeURIComponent(slug.trim())}`;
}

export type UpiIntentUrls = {
    upiUri: string;
    gpayUri: string;
    phonepeUri: string;
    paytmUri: string;
};

/**
 * Builds standard NPCI UPI intent URIs plus app-specific deep links for
 * 1-tap GPay, PhonePe, Paytm, and generic UPI app checkout on mobile.
 */
export function buildUpiIntentUrls(params: {
    upiId: string;
    payeeName?: string;
    amount: number;
    invoiceNumber?: string;
    isIos?: boolean;
}): UpiIntentUrls | null {
    const cleanUpi = params.upiId.trim();
    if (!isValidUpiId(cleanUpi) || !(params.amount > 0)) return null;

    const query = `pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(
        (params.payeeName || "Merchant").trim().slice(0, 60)
    )}&am=${params.amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
        `Invoice ${(params.invoiceNumber || "Bill").trim()}`.slice(0, 60)
    )}`;

    return {
        upiUri: `upi://pay?${query}`,
        gpayUri: params.isIos ? `gpay://upi/pay?${query}` : `tez://upi/pay?${query}`,
        phonepeUri: `phonepe://pay?${query}`,
        paytmUri: `paytmmp://pay?${query}`,
    };
}

/**
 * Formats a view timestamp as a compact human badge ("Just now", "2m ago",
 * "3h ago", "Yesterday", or "12 Dec") for the sender's Invoice Tracker.
 */
export function formatRelativeViewTime(
    iso: string | null | undefined,
    nowMs: number = Date.now()
): string {
    if (!iso) return "";
    const ts = new Date(iso).getTime();
    if (Number.isNaN(ts)) return "";

    const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
    if (diffSec < 60) return "Just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    if (diffDays === 1) return "Yesterday";
    if (diffDays < 7) return `${diffDays}d ago`;

    return new Date(ts).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
    });
}

/**
 * Detects link-preview scrapers and crawlers (WhatsApp, Facebook, Slack,
 * Telegram, Googlebot, etc.) so sharing a link never creates a fake
 * "Client viewed your invoice!" alert.
 */
const LINK_PREVIEW_BOT_PATTERN =
    /whatsapp|facebookexternalhit|facebot|twitterbot|telegrambot|slackbot|discordbot|linkedinbot|applebot|googlebot|bingbot|duckduckbot|yandex|baiduspider|crawler|spider|preview|curl\/|wget\/|python-requests|go-http-client|headlesschrome|lighthouse/i;

export function isLikelyLinkPreviewBot(
    userAgent: string | null | undefined
): boolean {
    if (!userAgent) return true;
    const trimmed = userAgent.trim();
    if (!trimmed) return true;
    return LINK_PREVIEW_BOT_PATTERN.test(trimmed);
}

/**
 * Builds a clean WhatsApp share URL using the 1-Click Live Payment Link —
 * no "please attach your downloaded PDF" friction.
 */
export function buildWhatsAppLiveLinkUrl(
    invoice: InvoiceType,
    liveUrl: string
): string {
    const rawPhoneStr = (invoice?.receiver?.phone || "").trim();
    const hasExplicitCountryPrefix =
        rawPhoneStr.startsWith("+") || rawPhoneStr.startsWith("00");
    const rawDigits = rawPhoneStr.replace(/\D/g, "");
    const trimmedDigits = rawPhoneStr.startsWith("00")
        ? rawDigits.slice(2)
        : rawDigits;
    const country = (invoice?.receiver?.country || "").trim();
    const isIndia = !country || /^india$/i.test(country);

    let phone = "";
    if (hasExplicitCountryPrefix && trimmedDigits.length >= 8) {
        phone = trimmedDigits;
    } else if (isIndia && trimmedDigits.length === 10) {
        phone = `91${trimmedDigits}`;
    } else if (isIndia && trimmedDigits.length === 12 && trimmedDigits.startsWith("91")) {
        phone = trimmedDigits;
    }

    const clientName = invoice?.receiver?.name?.trim() || "there";
    const sellerName = invoice?.sender?.name?.trim() || "BillMint";
    const invoiceNo = invoice?.details?.invoiceNumber?.trim() || "Invoice";
    const totalAmount = Number(invoice?.details?.totalAmount || 0);
    const currency = (invoice?.details?.currency || "INR").toUpperCase();
    const formattedTotal =
        currency === "INR"
            ? `₹${formatNumberWithCommas(totalAmount)}`
            : `${currency} ${formatNumberWithCommas(totalAmount)}`;
    const parsedDue = parseInvoiceDate(invoice?.details?.dueDate);
    const dueDate = parsedDue ? formatDate(parsedDue, "en-IN", "") : "";
    const dueClause = dueDate ? ` (Due: ${dueDate})` : "";

    const message = `Hi ${clientName}, here is your invoice ${invoiceNo} from ${sellerName} for ${formattedTotal}${dueClause}.\n\nView invoice & pay in 1 tap via UPI:\n${liveUrl}\n\nThank you!`;
    const encoded = encodeURIComponent(message);

    return phone
        ? `https://wa.me/${phone}?text=${encoded}`
        : `https://wa.me/?text=${encoded}`;
}

export function buildPaymentLinkHeaders(
    expectedUserId?: string | null,
    withJson: boolean = false
): Record<string, string> {
    const headers: Record<string, string> = {};
    if (withJson) headers["Content-Type"] = "application/json";
    if (expectedUserId) headers["x-billmint-user-id"] = expectedUserId;
    return headers;
}

export async function fetchWorkspacePaymentLinks(options?: {
    expectedUserId?: string | null;
}): Promise<{ ok: true; links: PaymentLinkSummary[] } | { ok: false; error: string; status?: number }> {
    try {
        const res = await fetch("/api/pro/payment-links", {
            method: "GET",
            headers: buildPaymentLinkHeaders(options?.expectedUserId),
            cache: "no-store",
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
            return {
                ok: false,
                status: res.status,
                error:
                    typeof data?.error === "string"
                        ? data.error
                        : "Could not load live payment links.",
            };
        }
        return {
            ok: true,
            links: Array.isArray(data.links) ? (data.links as PaymentLinkSummary[]) : [],
        };
    } catch {
        return { ok: false, error: "Network error loading live payment links." };
    }
}

export async function createOrUpdatePaymentLink(params: {
    invoice: InvoiceType;
    paymentStatus?: PaymentStatus;
    paidAmount?: number;
    expectedUserId?: string | null;
}): Promise<
    | { ok: true; link: PaymentLinkSummary }
    | { ok: false; error: string; status?: number; code?: string }
> {
    try {
        const res = await fetch("/api/pro/payment-links", {
            method: "POST",
            headers: buildPaymentLinkHeaders(params.expectedUserId, true),
            body: JSON.stringify({
                invoice: params.invoice,
                paymentStatus: params.paymentStatus,
                paidAmount: params.paidAmount,
            }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok || !data?.link) {
            return {
                ok: false,
                status: res.status,
                code: typeof data?.code === "string" ? data.code : undefined,
                error:
                    typeof data?.error === "string"
                        ? data.error
                        : "Could not create live payment link.",
            };
        }
        return { ok: true, link: data.link as PaymentLinkSummary };
    } catch {
        return { ok: false, error: "Network error creating live payment link." };
    }
}

export async function updatePaymentLinkStatus(params: {
    slug: string;
    paymentStatus?: PaymentStatus;
    paidAmount?: number;
    isActive?: boolean;
    expectedUserId?: string | null;
}): Promise<{ ok: true; link: PaymentLinkSummary } | { ok: false; error: string }> {
    try {
        const res = await fetch(
            `/api/pro/payment-links/${encodeURIComponent(params.slug)}`,
            {
                method: "PATCH",
                headers: buildPaymentLinkHeaders(params.expectedUserId, true),
                body: JSON.stringify({
                    paymentStatus: params.paymentStatus,
                    paidAmount: params.paidAmount,
                    isActive: params.isActive,
                }),
            }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok || !data?.link) {
            return {
                ok: false,
                error:
                    typeof data?.error === "string"
                        ? data.error
                        : "Could not update live payment link.",
            };
        }
        return { ok: true, link: data.link as PaymentLinkSummary };
    } catch {
        return { ok: false, error: "Network error updating live payment link." };
    }
}

export async function revokePaymentLink(params: {
    slug: string;
    expectedUserId?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
        const res = await fetch(
            `/api/pro/payment-links/${encodeURIComponent(params.slug)}`,
            {
                method: "DELETE",
                headers: buildPaymentLinkHeaders(params.expectedUserId),
            }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
            return {
                ok: false,
                error:
                    typeof data?.error === "string"
                        ? data.error
                        : "Could not revoke live payment link.",
            };
        }
        return { ok: true };
    } catch {
        return { ok: false, error: "Network error revoking live payment link." };
    }
}

/**
 * Lightweight, non-blocking client beacon to record invoice views, UPI button
 * taps, and PDF print actions on `/i/[slug]`. Uses `keepalive: true` so taps
 * that immediately hand off to GPay/PhonePe still report reliably.
 */
export function sendPublicLinkEvent(
    slug: string,
    eventType: PaymentLinkEventType
): void {
    if (typeof window === "undefined" || !isValidPaymentLinkSlug(slug)) return;
    const url = `/api/i/${encodeURIComponent(slug)}`;
    const payload = JSON.stringify({ eventType });
    try {
        if (eventType === "upi_click" && navigator.sendBeacon) {
            const blob = new Blob([payload], { type: "application/json" });
            navigator.sendBeacon(url, blob);
            return;
        }
        void fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: payload,
            keepalive: true,
        }).catch(() => {});
    } catch {
        // Never block the payer from paying an invoice due to analytics.
    }
}
