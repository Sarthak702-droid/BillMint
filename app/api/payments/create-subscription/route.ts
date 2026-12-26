import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import { normalizeIdempotencyKey } from "@/lib/server/idempotency";
import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { requireBillingOwner } from "@/lib/server/requireBillingOwner";
import { createOrReplayRazorpaySubscription } from "@/lib/server/subscriptionStore";
import { parseJsonBody } from "@/lib/server/validateRequest";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4 * 1024;
const IP_LIMIT = 15;
const USER_LIMIT = 10;
const WINDOW_MS = 60_000;

const CreateSubscriptionSchema = z
    .object({
        plan: z.enum(["pro_monthly", "pro_yearly", "agency"]),
        billingCycle: z.enum(["monthly", "yearly"]),
        idempotencyKey: z.string().trim().min(8).max(128).optional(),
    })
    .superRefine((data, ctx) => {
        const valid =
            (data.plan === "pro_monthly" && data.billingCycle === "monthly") ||
            (data.plan === "pro_yearly" && data.billingCycle === "yearly") ||
            data.plan === "agency";
        if (!valid) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["billingCycle"],
                message: "billingCycle does not match the selected recurring plan.",
            });
        }
    });

export async function POST(req: NextRequest) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `pay-sub:ip:${ip}`, limit: IP_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) {
        return rateLimitResponse(
            ipLimit,
            "Too many subscription requests. Please wait a minute."
        );
    }

    const billingGuard = await requireBillingOwner(
        req,
        "Sign in with Google to start a recurring BillMint subscription.",
        buildRateLimitHeaders(ipLimit)
    );
    if (!billingGuard.ok) return billingGuard.response;
    const user = billingGuard.user;

    const userLimit = await checkCompositeRateLimit([
        { key: `pay-sub:user:${user.id}`, limit: USER_LIMIT, windowMs: WINDOW_MS },
    ]);
    const limited = userLimit.allowed
        ? userLimit.remaining < ipLimit.remaining
            ? userLimit
            : ipLimit
        : userLimit;
    if (!limited.allowed) {
        return rateLimitResponse(
            limited,
            "Too many subscription attempts. Please wait a moment before retrying."
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== user.id) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Please refresh before starting checkout.",
            },
            {
                status: 409,
                headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) },
            }
        );
    }

    const parsed = await parseJsonBody(req, CreateSubscriptionSchema, MAX_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const rawIdempotencyKey =
        req.headers.get("idempotency-key") ??
        req.headers.get("x-idempotency-key") ??
        parsed.data.idempotencyKey;
    const idempotencyKey = normalizeIdempotencyKey(rawIdempotencyKey);
    if (!idempotencyKey) {
        return NextResponse.json(
            {
                ok: false,
                error: "A valid Idempotency-Key header (8–128 alphanumeric/._:- chars) is required.",
            },
            {
                status: 400,
                headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) },
            }
        );
    }

    const outcome = await createOrReplayRazorpaySubscription({
        userId: user.id,
        userEmail: user.email,
        userName: user.name,
        plan: parsed.data.plan,
        billingCycle: parsed.data.billingCycle,
        idempotencyKey,
    });

    if (!outcome.ok) {
        return NextResponse.json(
            { ok: false, code: outcome.code, error: outcome.error },
            {
                status: outcome.status,
                headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) },
            }
        );
    }

    return NextResponse.json(
        {
            ok: true,
            replayed: outcome.replayed,
            subscription: outcome.subscription,
            checkout: {
                ...outcome.checkout,
                prefill: {
                    name: user.name ?? "",
                    email: user.email ?? "",
                },
            },
        },
        {
            status: outcome.replayed ? 200 : 201,
            headers: {
                "Cache-Control": "no-store",
                ...(outcome.replayed ? { "X-Idempotency-Replay": "true" } : {}),
                ...buildRateLimitHeaders(limited),
            },
        }
    );
}
