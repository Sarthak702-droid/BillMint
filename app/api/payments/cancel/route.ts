import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import { recordAuditLog } from "@/lib/server/auditLog";
import { cancelSubscriptionForUser } from "@/lib/server/proLicense";
import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { requireBillingOwner } from "@/lib/server/requireBillingOwner";
import { resolveRequestEntitlement } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 2 * 1024;
const IP_LIMIT = 15;
const USER_LIMIT = 10;
const WINDOW_MS = 60_000;

const CancelSubscriptionSchema = z.object({
    mode: z.enum(["period_end", "immediate"]).default("period_end"),
    reason: z.string().trim().max(300).optional(),
});

/**
 * POST /api/payments/cancel
 * Self-serve subscription cancellation for authenticated Workspace Admins only.
 * Supports:
 * - `mode: "period_end"` (default): keep access until `expiresAt`, mark cancelling.
 * - `mode: "immediate"`: revoke active/grace DB licenses immediately and drop to Free.
 */
export async function POST(req: NextRequest) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `pay-cancel:ip:${ip}`, limit: IP_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) {
        return rateLimitResponse(
            ipLimit,
            "Too many cancellation requests. Please wait a minute."
        );
    }

    const billingGuard = await requireBillingOwner(
        req,
        "Sign in with Google to manage your subscription.",
        buildRateLimitHeaders(ipLimit)
    );
    if (!billingGuard.ok) return billingGuard.response;
    const user = billingGuard.user;

    const userLimit = await checkCompositeRateLimit([
        { key: `pay-cancel:user:${user.id}`, limit: USER_LIMIT, windowMs: WINDOW_MS },
    ]);
    const limited = userLimit.allowed
        ? userLimit.remaining < ipLimit.remaining
            ? userLimit
            : ipLimit
        : userLimit;
    if (!limited.allowed) {
        return rateLimitResponse(
            limited,
            "Too many cancellation attempts. Please wait a moment before retrying."
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== user.id) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Please refresh before cancelling.",
            },
            {
                status: 409,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(limited),
                },
            }
        );
    }

    const parsed = await parseJsonBody(req, CancelSubscriptionSchema, MAX_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const outcome = await cancelSubscriptionForUser({
        userId: user.id,
        userEmail: user.email,
        emailVerified: user.emailVerified,
        mode: parsed.data.mode,
        reason: parsed.data.reason ?? null,
    });

    if (!outcome.ok) {
        return NextResponse.json(
            { ok: false, error: outcome.error },
            {
                status: outcome.status,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(limited),
                },
            }
        );
    }

    void recordAuditLog({
        workspaceOwnerId: user.id,
        actorUserId: user.id,
        actorRole: "owner",
        action:
            outcome.mode === "immediate"
                ? "subscription.cancelled_immediate"
                : "subscription.cancelled_period_end",
        resource: "/api/payments/cancel",
        status: "allowed",
        req,
        metadata: {
            mode: outcome.mode,
            plan: outcome.plan,
            tier: outcome.tier,
            affectedCount: outcome.affectedCount,
            alreadyCancelled: outcome.alreadyCancelled,
            hasReason: Boolean(parsed.data.reason?.trim()),
        },
    });

    const entitlement = await resolveRequestEntitlement(req);

    return NextResponse.json(
        {
            ok: true,
            alreadyCancelled: outcome.alreadyCancelled,
            mode: outcome.mode,
            plan: outcome.plan,
            tier: outcome.tier,
            affectedCount: outcome.affectedCount,
            expiresAt: outcome.expiresAt,
            cancelAtPeriodEnd: outcome.cancelAtPeriodEnd,
            cancelledAt: outcome.cancelledAt,
            entitlement,
        },
        {
            status: 200,
            headers: {
                "Cache-Control": "no-store",
                ...buildRateLimitHeaders(limited),
            },
        }
    );
}
