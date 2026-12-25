import crypto from "node:crypto";

import type { ProPlanId } from "@/lib/plans";

const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";
const RAZORPAY_TIMEOUT_MS = 12_000;
const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type RazorpayConfig = {
    keyId: string | null;
    keySecret: string | null;
    webhookSecret: string | null;
    isConfigured: boolean;
    isWebhookConfigured: boolean;
    mode: "test" | "live" | "unconfigured";
};

export type RazorpayOrderResponse = {
    id: string;
    entity: string;
    amount: number;
    amount_paid: number;
    amount_due: number;
    currency: string;
    receipt: string | null;
    status: string;
    created_at: number;
    notes?: Record<string, string>;
};

export type RazorpayPaymentResponse = {
    id: string;
    entity: string;
    amount: number;
    currency: string;
    status: "created" | "authorized" | "captured" | "refunded" | "failed";
    order_id: string | null;
    method?: string;
    email?: string;
    contact?: string;
    error_code?: string | null;
    error_description?: string | null;
    captured?: boolean;
    created_at: number;
};

export type RazorpayApiResult<T> =
    | { ok: true; data: T }
    | {
          ok: false;
          status: number;
          code: string;
          message: string;
          transient: boolean;
      };

export function getRazorpayConfig(): RazorpayConfig {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim() || null;
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || null;
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || null;
    const isConfigured = Boolean(keyId && keySecret);
    const mode = !isConfigured
        ? "unconfigured"
        : keyId!.startsWith("rzp_live_")
          ? "live"
          : "test";

    return {
        keyId,
        keySecret,
        webhookSecret,
        isConfigured,
        isWebhookConfigured: Boolean(webhookSecret),
        mode,
    };
}

function getAuthHeader(config: RazorpayConfig): string {
    const creds = Buffer.from(
        `${config.keyId}:${config.keySecret}`,
        "utf8"
    ).toString("base64");
    return `Basic ${creds}`;
}

async function razorpayRequest<T>(
    path: string,
    init?: RequestInit
): Promise<RazorpayApiResult<T>> {
    const config = getRazorpayConfig();
    if (!config.isConfigured) {
        return {
            ok: false,
            status: 503,
            code: "razorpay_unconfigured",
            message: "Razorpay credentials are not configured on this server.",
            transient: false,
        };
    }

    try {
        const res = await fetch(`${RAZORPAY_API_BASE}${path}`, {
            ...init,
            headers: {
                Authorization: getAuthHeader(config),
                "Content-Type": "application/json",
                ...(init?.headers ?? {}),
            },
            signal: AbortSignal.timeout(RAZORPAY_TIMEOUT_MS),
            cache: "no-store",
        });

        const payload = (await res.json().catch(() => null)) as
            | T
            | {
                  error?: {
                      code?: string;
                      description?: string;
                      reason?: string;
                  };
              }
            | null;

        if (!res.ok) {
            const errObj =
                payload && typeof payload === "object" && "error" in payload
                    ? payload.error
                    : undefined;
            const code = errObj?.code ?? `http_${res.status}`;
            const message =
                errObj?.description ??
                `Razorpay API request failed with HTTP ${res.status}.`;
            return {
                ok: false,
                status: res.status,
                code,
                message,
                transient: res.status === 429 || res.status >= 500,
            };
        }

        if (!payload) {
            return {
                ok: false,
                status: 502,
                code: "empty_response",
                message: "Razorpay returned an empty response.",
                transient: true,
            };
        }

        return { ok: true, data: payload as T };
    } catch (error) {
        const isAbort =
            error instanceof Error &&
            (error.name === "TimeoutError" || error.name === "AbortError");
        console.error(
            "[billmint:razorpay] request failed:",
            path,
            error instanceof Error ? error.message : String(error)
        );
        return {
            ok: false,
            status: isAbort ? 504 : 502,
            code: isAbort ? "timeout" : "network_error",
            message: isAbort
                ? "Payment gateway timed out. Please retry."
                : "Could not reach Razorpay right now. Please retry.",
            transient: true,
        };
    }
}

export async function createRazorpayOrder(params: {
    amountPaise: number;
    currency: "INR";
    receipt: string;
    notes: Record<string, string>;
}): Promise<RazorpayApiResult<RazorpayOrderResponse>> {
    return razorpayRequest<RazorpayOrderResponse>("/orders", {
        method: "POST",
        body: JSON.stringify({
            amount: params.amountPaise,
            currency: params.currency,
            receipt: params.receipt.slice(0, 40),
            notes: params.notes,
        }),
    });
}

export async function fetchRazorpayPayment(
    paymentId: string
): Promise<RazorpayApiResult<RazorpayPaymentResponse>> {
    return razorpayRequest<RazorpayPaymentResponse>(
        `/payments/${encodeURIComponent(paymentId)}`,
        { method: "GET" }
    );
}

export async function captureRazorpayPayment(
    paymentId: string,
    amountPaise: number,
    currency: "INR"
): Promise<RazorpayApiResult<RazorpayPaymentResponse>> {
    return razorpayRequest<RazorpayPaymentResponse>(
        `/payments/${encodeURIComponent(paymentId)}/capture`,
        {
            method: "POST",
            body: JSON.stringify({
                amount: amountPaise,
                currency,
            }),
        }
    );
}

export async function fetchRazorpayOrderPayments(
    orderId: string
): Promise<RazorpayApiResult<{ items: RazorpayPaymentResponse[] }>> {
    return razorpayRequest<{ items: RazorpayPaymentResponse[] }>(
        `/orders/${encodeURIComponent(orderId)}/payments`,
        { method: "GET" }
    );
}

function safeHexEqual(expectedHex: string, suppliedHex: string): boolean {
    const a = Buffer.from(expectedHex.trim().toLowerCase(), "utf8");
    const b = Buffer.from(suppliedHex.trim().toLowerCase(), "utf8");
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

/**
 * Verifies the HMAC-SHA256 signature returned by Razorpay Checkout.js:
 * `HMAC_SHA256(order_id + "|" + payment_id, RAZORPAY_KEY_SECRET)`.
 */
export function verifyRazorpayPaymentSignature(params: {
    orderId: string;
    paymentId: string;
    signature: string;
}): boolean {
    const config = getRazorpayConfig();
    if (!config.keySecret) return false;
    const expected = crypto
        .createHmac("sha256", config.keySecret)
        .update(`${params.orderId}|${params.paymentId}`, "utf8")
        .digest("hex");
    return safeHexEqual(expected, params.signature);
}

/**
 * Verifies the HMAC-SHA256 signature on an incoming Razorpay webhook request:
 * `HMAC_SHA256(raw_request_body, RAZORPAY_WEBHOOK_SECRET)`.
 */
export function verifyRazorpayWebhookSignature(
    rawBody: string,
    signatureHeader: string | null | undefined
): boolean {
    const config = getRazorpayConfig();
    if (!config.webhookSecret || !signatureHeader) return false;
    const expected = crypto
        .createHmac("sha256", config.webhookSecret)
        .update(rawBody, "utf8")
        .digest("hex");
    return safeHexEqual(expected, signatureHeader);
}

/**
 * Generates a cryptographically random BillMint license key matching
 * `LICENSE_KEY_REGEX` (`BM-PRO-XXXX-XXXX` or `BM-AGY-XXXX-XXXX`).
 */
export function generateLicenseKeyForPlan(plan: Exclude<ProPlanId, "free">): string {
    const prefix = plan === "agency" ? "BM-AGY" : "BM-PRO";
    const chunk = () => {
        let out = "";
        for (let i = 0; i < 4; i += 1) {
            out += KEY_ALPHABET[crypto.randomInt(0, KEY_ALPHABET.length)];
        }
        return out;
    };
    return `${prefix}-${chunk()}-${chunk()}`;
}

export function buildShortReceipt(seed: string): string {
    const hash = crypto
        .createHash("sha256")
        .update(seed, "utf8")
        .digest("hex")
        .slice(0, 16);
    return `bm_${hash}_${Date.now().toString(36)}`.slice(0, 40);
}
