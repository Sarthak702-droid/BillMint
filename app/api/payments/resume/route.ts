import { NextRequest, NextResponse } from "next/server";

import { recordAuditLog } from "@/lib/server/auditLog";
import { resumeSubscriptionForUser } from "@/lib/server/proLicense";
import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { requireBillingOwner } from "@/lib/server/requireBillingOwner";
import { resolveRequestEntitlement } from "@/lib/server/requirePlan";
import { hasCancelledRecurringMandateForUser } from "@/lib/server/subscriptionStore";

export const runtime = "nodejs";

const IP_LIMIT = 15;
const USER_LIMIT = 10;
const WINDOW_MS = 60_000;

/**
 * POST /api/payments/resume
 * Reverses a pending period-end cancellation while the subscription is still active.
 * Strictly restricted to authenticated Workspace Admins (`requireBillingOwner`).
 */
export async function POST(req: NextRequest) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `pay-resume:ip:${ip}`, limit: IP_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) {
        return rateLimitResponse(
            ipLimit,
            "Too many resume requests. Please wait a minute."
        );
    }

    const billingGuard = await requireBillingOwner(
        req,
        "Sign in with Google to resume your subscription.",
        buildRateLimitHeaders(ipLimit)
    );
    if (!billingGuard.ok) return billingGuard.response;
    const user = billingGuard.user;

    const userLimit = await checkCompositeRateLimit([
        { key: `pay-resume:user:${user.id}`, limit: USER_LIMIT, windowMs: WINDOW_MS },
    ]);
    const limited = userLimit.allowed
        ? userLimit.remaining < ipLimit.remaining
            ? userLimit
            : ipLimit
        : userLimit;
    if (!limited.allowed) {
        return rateLimitResponse(
            limited,
            "Too many resume attempts. Please wait a moment before retrying."
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== user.id) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Please refresh before resuming.",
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

    // Razorpay does not allow un-cancelling a cancelled recurring AutoPay mandate.
    // Prevent showing "auto-renew restored" when the gateway will not charge again.
    const mandateCheck = await hasCancelledRecurringMandateForUser(user.id);
    if (mandateCheck.lookupError) {
        return NextResponse.json(
            {
                ok: false,
                error: "Could not verify AutoPay mandate status right now. Please try again shortly.",
            },
            {
                status: 503,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(limited),
                },
            }
        );
    }
    if (mandateCheck.hasCancelled) {
        return NextResponse.json(
            {
                ok: false,
                code: "mandate_cancelled",
                error: "Your Razorpay AutoPay mandate has already been cancelled and cannot be resumed. You will keep access until the end of your current period and can start a new subscription afterward.",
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

    const outcome = await resumeSubscriptionForUser({
        userId: user.id,
        userEmail: user.email,
        emailVerified: user.emailVerified,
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
        action: "subscription.resumed",
        resource: "/api/payments/resume",
        status: "allowed",
        req,
        metadata: {
            plan: outcome.plan,
            tier: outcome.tier,
            affectedCount: outcome.affectedCount,
            alreadyActive: outcome.alreadyActive,
        },
    });

    const entitlement = await resolveRequestEntitlement(req);

    return NextResponse.json(
        {
            ok: true,
            alreadyActive: outcome.alreadyActive,
            plan: outcome.plan,
            tier: outcome.tier,
            affectedCount: outcome.affectedCount,
            expiresAt: outcome.expiresAt,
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
