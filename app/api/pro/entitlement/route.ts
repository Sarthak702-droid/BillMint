import { NextRequest, NextResponse } from "next/server";

import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { resolveRequestEntitlement } from "@/lib/server/requirePlan";

const ENTITLEMENT_RATE_LIMIT = 60;
const ENTITLEMENT_RATE_WINDOW_MS = 60_000;

export async function GET(req: NextRequest) {
    const limited = await checkRateLimit(
        `pro-entitlement:${getClientKey(req)}`,
        ENTITLEMENT_RATE_LIMIT,
        ENTITLEMENT_RATE_WINDOW_MS
    );
    if (!limited.allowed) {
        return NextResponse.json(
            { ok: false, error: "Too many entitlement checks. Please wait." },
            {
                status: 429,
                headers: { "Retry-After": String(limited.retryAfterSeconds) },
            }
        );
    }

    const entitlement = await resolveRequestEntitlement(req);

    if (entitlement.degraded && entitlement.tier === "free") {
        return NextResponse.json(
            {
                ok: false,
                error: "Temporary entitlement lookup failure. Please try again.",
            },
            {
                status: 503,
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );
    }

    return NextResponse.json(
        {
            ok: true,
            ...entitlement,
        },
        {
            status: 200,
            headers: {
                "Cache-Control": "no-store",
            },
        }
    );
}
