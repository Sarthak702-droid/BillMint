import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

import { buildReadinessReport } from "@/lib/server/readiness";
import {
    buildRateLimitHeaders,
    checkRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { resolveRequestEntitlement } from "@/lib/server/requirePlan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const READY_LIMIT = 30;
const READY_WINDOW_MS = 60_000;

function hasValidCronBearer(req: NextRequest): boolean {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret) return false;
    const authHeader = req.headers.get("authorization") ?? "";
    const expected = `Bearer ${secret}`;
    const a = crypto.createHash("sha256").update(authHeader, "utf8").digest();
    const b = crypto.createHash("sha256").update(expected, "utf8").digest();
    return crypto.timingSafeEqual(a, b);
}

/**
 * GET /api/health/ready
 * Protected deep-readiness endpoint for deploy pipelines & Workspace Admins.
 * Intentionally requires either `Authorization: Bearer <CRON_SECRET>` or an
 * authenticated admin session so internal dependency status is never leaked publicly.
 */
export async function GET(req: NextRequest) {
    const limited = await checkRateLimit(
        `health-ready:${getClientKey(req)}`,
        READY_LIMIT,
        READY_WINDOW_MS
    );
    if (!limited.allowed) return rateLimitResponse(limited);

    let authorized = hasValidCronBearer(req);
    if (!authorized) {
        const entitlement = await resolveRequestEntitlement(req);
        authorized =
            entitlement.authenticated &&
            entitlement.portalRole === "admin" &&
            entitlement.canManageBilling;
    }

    if (!authorized) {
        return NextResponse.json(
            { ok: false, error: "Unauthorized readiness check." },
            {
                status: 401,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(limited),
                },
            }
        );
    }

    const report = await buildReadinessReport();
    return NextResponse.json(report, {
        status: report.ok ? 200 : 503,
        headers: {
            "Cache-Control": "no-store",
            ...buildRateLimitHeaders(limited),
        },
    });
}
