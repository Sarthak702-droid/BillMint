import { NextResponse } from "next/server";

import { getFoundingLifetimeStatus } from "@/lib/server/subscriptionStore";

export const runtime = "nodejs";

/**
 * Public endpoint returning live remaining Founding Lifetime (₹2,499) seats
 * so Pricing & ProModal can transparently display the capped offer.
 */
export async function GET() {
    const status = await getFoundingLifetimeStatus();
    if (status.unavailable) {
        return NextResponse.json(
            { ok: false, error: "Seat availability temporarily unavailable." },
            { status: 503, headers: { "Cache-Control": "no-store" } }
        );
    }
    return NextResponse.json(
        {
            ok: true,
            ...status,
        },
        {
            status: 200,
            headers: {
                "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
            },
        }
    );
}
