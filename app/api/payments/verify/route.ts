import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import {
    acquireIdempotencyLock,
    completeIdempotencyLock,
    hashIdempotencyPayload,
    normalizeIdempotencyKey,
    releaseIdempotencyLock,
} from "@/lib/server/idempotency";
import { verifyAndFulfillPayment } from "@/lib/server/paymentStore";
import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { requireBillingOwner } from "@/lib/server/requireBillingOwner";
import { parseJsonBody } from "@/lib/server/validateRequest";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4 * 1024;
const IP_LIMIT = 20;
const USER_LIMIT = 15;
const WINDOW_MS = 60_000;

const VerifyPaymentSchema = z.object({
    razorpay_order_id: z.string().trim().min(6).max(64),
    razorpay_payment_id: z.string().trim().min(6).max(64),
    razorpay_signature: z.string().trim().min(16).max(256),
});

export async function POST(req: NextRequest) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `pay-verify:ip:${ip}`, limit: IP_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) {
        return rateLimitResponse(
            ipLimit,
            "Too many payment verification attempts. Please wait."
        );
    }

    const billingGuard = await requireBillingOwner(
        req,
        "Sign in with Google to verify your payment.",
        buildRateLimitHeaders(ipLimit)
    );
    if (!billingGuard.ok) return billingGuard.response;
    const user = billingGuard.user;

    const userLimit = await checkCompositeRateLimit([
        { key: `pay-verify:user:${user.id}`, limit: USER_LIMIT, windowMs: WINDOW_MS },
    ]);
    const limited = userLimit.allowed
        ? (userLimit.remaining < ipLimit.remaining ? userLimit : ipLimit)
        : userLimit;
    if (!limited.allowed) {
        return rateLimitResponse(
            limited,
            "Too many payment verification requests. Please wait a moment."
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== user.id) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Reload and verify under the original account.",
            },
            { status: 409, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }

    const parsed = await parseJsonBody(req, VerifyPaymentSchema, MAX_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = parsed.data;
    const headerKey =
        req.headers.get("idempotency-key") ?? req.headers.get("x-idempotency-key");
    const idempotencyKey =
        normalizeIdempotencyKey(headerKey) ??
        `verify:${razorpay_order_id}:${razorpay_payment_id}`;

    const requestHash = hashIdempotencyPayload({
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
    });

    const lockScope = {
        scope: "payment:verify",
        actorKey: user.id,
        idempotencyKey,
        requestHash,
    };

    const lock = await acquireIdempotencyLock(lockScope, {
        allowMemoryFallback: false,
    });

    if (lock.state === "replay") {
        return NextResponse.json(lock.body, {
            status: lock.status,
            headers: {
                "Cache-Control": "no-store",
                "X-Idempotency-Replay": "true",
                ...buildRateLimitHeaders(limited),
            },
        });
    }
    if (lock.state === "conflict") {
        return NextResponse.json(
            { ok: false, error: lock.error },
            { status: 422, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }
    if (lock.state === "in_progress") {
        return NextResponse.json(
            { ok: false, error: lock.error },
            {
                status: 409,
                headers: {
                    "Cache-Control": "no-store",
                    "Retry-After": String(lock.retryAfterSeconds),
                    ...buildRateLimitHeaders(limited),
                },
            }
        );
    }
    if (lock.state === "unavailable") {
        return NextResponse.json(
            { ok: false, error: lock.error },
            { status: 503, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }

    const result = await verifyAndFulfillPayment({
        userId: user.id,
        userEmail: user.email,
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        razorpaySignature: razorpay_signature,
    });

    if (!result.ok) {
        // Never poison the 24h idempotency cache with invalid-signature, transient, or payment-pending errors.
        if (
            result.status >= 500 ||
            result.status === 409 ||
            result.status === 400 ||
            result.status === 402
        ) {
            await releaseIdempotencyLock(lockScope, lock.storage, lock.lockToken);
        } else {
            await completeIdempotencyLock(
                lockScope,
                result.status,
                { ok: false, error: result.error },
                lock.storage,
                lock.lockToken
            );
        }
        return NextResponse.json(
            { ok: false, error: result.error },
            { status: result.status, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }

    await completeIdempotencyLock(lockScope, 200, result, lock.storage, lock.lockToken);

    return NextResponse.json(result, {
        status: 200,
        headers: {
            "Cache-Control": "no-store",
            ...buildRateLimitHeaders(limited),
        },
    });
}
