import { NextRequest, NextResponse } from "next/server";

import { processRazorpayWebhookEvent } from "@/lib/server/paymentStore";
import {
    buildRateLimitHeaders,
    checkRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import {
    getRazorpayConfig,
    verifyRazorpayWebhookSignature,
} from "@/lib/server/razorpay";

export const runtime = "nodejs";

const MAX_WEBHOOK_BYTES = 256 * 1024; // 256KB
const WEBHOOK_RATE_LIMIT = 120;
const WEBHOOK_WINDOW_MS = 60_000;

async function readBoundedText(
    req: NextRequest,
    maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; reason: "too_large" | "read_error" }> {
    const body = req.body;
    if (!body) {
        return { ok: true, text: "" };
    }

    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            totalBytes += value.byteLength;
            if (totalBytes > maxBytes) {
                await reader.cancel().catch(() => {});
                return { ok: false, reason: "too_large" };
            }
            chunks.push(value);
        }
    } catch {
        return { ok: false, reason: "read_error" };
    } finally {
        reader.releaseLock();
    }

    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return { ok: true, text: new TextDecoder("utf-8").decode(combined) };
}

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `pay-webhook:${getClientKey(req)}`,
        WEBHOOK_RATE_LIMIT,
        WEBHOOK_WINDOW_MS
    );
    if (!limited.allowed) {
        return rateLimitResponse(limited, "Too many webhook requests.");
    }

    const config = getRazorpayConfig();
    if (!config.isWebhookConfigured) {
        return NextResponse.json(
            {
                ok: false,
                error: "RAZORPAY_WEBHOOK_SECRET is not configured on this server.",
            },
            { status: 503, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }

    const declaredLen = Number(req.headers.get("content-length") ?? "0");
    if (declaredLen > MAX_WEBHOOK_BYTES) {
        return NextResponse.json(
            { ok: false, error: "Webhook payload too large." },
            { status: 413, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }

    const readResult = await readBoundedText(req, MAX_WEBHOOK_BYTES);
    if (!readResult.ok) {
        if (readResult.reason === "too_large") {
            return NextResponse.json(
                { ok: false, error: "Webhook payload too large." },
                { status: 413, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
            );
        }
        return NextResponse.json(
            { ok: false, error: "Could not read webhook body." },
            { status: 400, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }
    const rawBody = readResult.text;

    const signature = req.headers.get("x-razorpay-signature");
    if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
        return NextResponse.json(
            { ok: false, error: "Invalid webhook signature." },
            { status: 400, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }

    const eventIdHeader = req.headers.get("x-razorpay-event-id");
    const result = await processRazorpayWebhookEvent({
        eventIdHeader,
        rawBody,
    });

    if (!result.ok) {
        return NextResponse.json(
            { ok: false, error: result.error },
            { status: result.status, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }

    return NextResponse.json(
        {
            ok: true,
            received: true,
            duplicate: result.duplicate,
            status: result.status,
        },
        { status: 200, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
    );
}
