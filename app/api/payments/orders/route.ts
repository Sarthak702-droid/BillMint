import { NextRequest, NextResponse } from "next/server";

import { listPaymentOrdersForUser } from "@/lib/server/paymentStore";
import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { requireBillingOwner } from "@/lib/server/requireBillingOwner";

export const runtime = "nodejs";

const IP_LIMIT = 40;
const USER_LIMIT = 30;
const WINDOW_MS = 60_000;

export async function GET(req: NextRequest) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `pay-orders:ip:${ip}`, limit: IP_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) {
        return rateLimitResponse(ipLimit);
    }

    const billingGuard = await requireBillingOwner(
        req,
        "Sign in with Google to view payment history.",
        buildRateLimitHeaders(ipLimit)
    );
    if (!billingGuard.ok) return billingGuard.response;
    const user = billingGuard.user;

    const userLimit = await checkCompositeRateLimit([
        { key: `pay-orders:user:${user.id}`, limit: USER_LIMIT, windowMs: WINDOW_MS },
    ]);
    const limited = userLimit.allowed
        ? (userLimit.remaining < ipLimit.remaining ? userLimit : ipLimit)
        : userLimit;
    if (!limited.allowed) {
        return rateLimitResponse(limited);
    }

    const res = await listPaymentOrdersForUser(user.id);
    if (!res.ok) {
        return NextResponse.json(
            { ok: false, error: res.error },
            { status: res.status, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
        );
    }

    return NextResponse.json(
        { ok: true, orders: res.orders },
        { status: 200, headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) } }
    );
}
