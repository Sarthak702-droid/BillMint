import { NextRequest, NextResponse } from "next/server";

import { getAndReconcileOrderForUser } from "@/lib/server/paymentStore";
import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { getSessionUserFromRequest } from "@/lib/server/requirePlan";

export const runtime = "nodejs";

const IP_LIMIT = 40;
const USER_LIMIT = 25;
const WINDOW_MS = 60_000;

export async function GET(
    req: NextRequest,
    context: { params: Promise<{ orderId: string }> }
) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `pay-order-get:ip:${ip}`, limit: IP_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) {
        return rateLimitResponse(ipLimit);
    }

    const user = await getSessionUserFromRequest(req);
    if (!user) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to inspect payment status." },
            { status: 401, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(ipLimit) } }
        );
    }

    const userLimit = await checkCompositeRateLimit([
        { key: `pay-order-get:user:${user.id}`, limit: USER_LIMIT, windowMs: WINDOW_MS },
    ]);
    const limited = userLimit.allowed
        ? (userLimit.remaining < ipLimit.remaining ? userLimit : ipLimit)
        : userLimit;
    if (!limited.allowed) {
        return rateLimitResponse(limited);
    }

    const { orderId } = await context.params;
    const trimmedOrderId = orderId?.trim();
    if (!trimmedOrderId || trimmedOrderId.length > 64) {
        return NextResponse.json(
            { ok: false, error: "Invalid order ID." },
            { status: 400, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }

    const reconcile = req.nextUrl.searchParams.get("reconcile") === "1";
    const res = await getAndReconcileOrderForUser({
        userId: user.id,
        orderId: trimmedOrderId,
        reconcile,
    });

    if (!res.ok) {
        return NextResponse.json(
            { ok: false, error: res.error },
            { status: res.status, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }

    return NextResponse.json(
        { ok: true, order: res.order, reconciled: res.reconciled },
        { status: 200, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
    );
}
