import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { requireBillingOwner } from "@/lib/server/requireBillingOwner";
import { verifyAndActivateRazorpaySubscription } from "@/lib/server/subscriptionStore";
import { parseJsonBody } from "@/lib/server/validateRequest";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4 * 1024;
const IP_LIMIT = 20;
const USER_LIMIT = 15;
const WINDOW_MS = 60_000;

const VerifySubscriptionSchema = z.object({
    razorpay_subscription_id: z.string().trim().min(6).max(64),
    razorpay_payment_id: z.string().trim().min(6).max(64),
    razorpay_signature: z.string().trim().min(16).max(256),
});

export async function POST(req: NextRequest) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `pay-sub-verify:ip:${ip}`, limit: IP_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) {
        return rateLimitResponse(
            ipLimit,
            "Too many subscription verification attempts. Please wait."
        );
    }

    const billingGuard = await requireBillingOwner(
        req,
        "Sign in with Google to verify your subscription.",
        buildRateLimitHeaders(ipLimit)
    );
    if (!billingGuard.ok) return billingGuard.response;
    const user = billingGuard.user;

    const userLimit = await checkCompositeRateLimit([
        {
            key: `pay-sub-verify:user:${user.id}`,
            limit: USER_LIMIT,
            windowMs: WINDOW_MS,
        },
    ]);
    const limited = userLimit.allowed
        ? userLimit.remaining < ipLimit.remaining
            ? userLimit
            : ipLimit
        : userLimit;
    if (!limited.allowed) {
        return rateLimitResponse(
            limited,
            "Too many verification requests. Please wait a moment."
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== user.id) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Reload and verify under the original account.",
            },
            {
                status: 409,
                headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) },
            }
        );
    }

    const parsed = await parseJsonBody(req, VerifySubscriptionSchema, MAX_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const result = await verifyAndActivateRazorpaySubscription({
        userId: user.id,
        userEmail: user.email,
        razorpaySubscriptionId: parsed.data.razorpay_subscription_id,
        razorpayPaymentId: parsed.data.razorpay_payment_id,
        razorpaySignature: parsed.data.razorpay_signature,
    });

    if (!result.ok) {
        return NextResponse.json(
            { ok: false, error: result.error },
            {
                status: result.status,
                headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) },
            }
        );
    }

    return NextResponse.json(result, {
        status: 200,
        headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) },
    });
}
