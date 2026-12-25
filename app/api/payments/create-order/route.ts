import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import { normalizeIdempotencyKey } from "@/lib/server/idempotency";
import { createOrReplayPaymentOrder } from "@/lib/server/paymentStore";
import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { getSessionUserFromRequest } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4 * 1024;
const IP_LIMIT = 15;
const USER_LIMIT = 10;
const WINDOW_MS = 60_000;

const CreateOrderSchema = z
    .object({
        plan: z.enum(["pro_monthly", "pro_yearly", "agency", "founding_lifetime"]),
        billingCycle: z.enum(["monthly", "yearly", "one_time"]).optional(),
        idempotencyKey: z.string().trim().min(8).max(128).optional(),
    })
    .superRefine((data, ctx) => {
        if (!data.billingCycle) return;
        const valid =
            (data.plan === "pro_monthly" && data.billingCycle === "monthly") ||
            (data.plan === "pro_yearly" && data.billingCycle === "yearly") ||
            (data.plan === "founding_lifetime" && data.billingCycle === "one_time") ||
            (data.plan === "agency" &&
                (data.billingCycle === "monthly" || data.billingCycle === "yearly"));
        if (!valid) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["billingCycle"],
                message: "billingCycle does not match the selected plan.",
            });
        }
    });

export async function POST(req: NextRequest) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `pay-order:ip:${ip}`, limit: IP_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) {
        return rateLimitResponse(
            ipLimit,
            "Too many checkout requests. Please wait a minute."
        );
    }

    const user = await getSessionUserFromRequest(req);
    if (!user) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to upgrade your BillMint plan." },
            { status: 401, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(ipLimit) } }
        );
    }

    const userLimit = await checkCompositeRateLimit([
        { key: `pay-order:user:${user.id}`, limit: USER_LIMIT, windowMs: WINDOW_MS },
    ]);
    const limited = userLimit.allowed
        ? (userLimit.remaining < ipLimit.remaining ? userLimit : ipLimit)
        : userLimit;
    if (!limited.allowed) {
        return rateLimitResponse(
            limited,
            "Too many checkout attempts. Please wait a moment before retrying."
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== user.id) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Please refresh before starting checkout.",
            },
            { status: 409, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }

    const parsed = await parseJsonBody(req, CreateOrderSchema, MAX_BODY_BYTES);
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
            { status: 400, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }

    const outcome = await createOrReplayPaymentOrder({
        userId: user.id,
        userEmail: user.email,
        userName: user.name,
        plan: parsed.data.plan,
        billingCycle: parsed.data.billingCycle ?? null,
        idempotencyKey,
    });

    if (!outcome.ok) {
        const headers: Record<string, string> = {
            "Cache-Control": "no-store",
            ...buildRateLimitHeaders(limited),
        };
        if (outcome.retryAfterSeconds) {
            headers["Retry-After"] = String(outcome.retryAfterSeconds);
        }
        return NextResponse.json(
            { ok: false, error: outcome.error },
            { status: outcome.status, headers }
        );
    }

    const headers: Record<string, string> = {
        "Cache-Control": "no-store",
        ...buildRateLimitHeaders(limited),
    };
    if (outcome.replayed) {
        headers["X-Idempotency-Replay"] = "true";
    }

    return NextResponse.json(
        {
            ok: true,
            replayed: outcome.replayed,
            order: outcome.order,
            checkout: {
                ...outcome.checkout,
                prefill: {
                    name: user.name ?? "",
                    email: user.email ?? "",
                },
            },
        },
        { status: outcome.replayed ? 200 : 201, headers }
    );
}
