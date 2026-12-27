import { NextRequest, NextResponse } from "next/server";

import { getBrowser, isLowMemoryMode } from "@/services/invoice/server/browser";
import { checkRateLimit, getClientKey, rateLimitResponse } from "@/lib/server/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Warms the shared Chromium instance.
 *
 * Launching Chromium costs roughly 2.3s, and on a cold serverless instance the
 * user pays all of it on their first Generate — the slowest possible moment to
 * be surprised. The client pings this on mount, so the launch overlaps with
 * filling in the form and the first real request finds a warm browser.
 *
 * In LOW_MEMORY_MODE=true (512 MB free containers), warming on mount is skipped
 * so casual/free visitors (who print client-side via window.print()) never
 * trigger an unnecessary ~250 MB Chromium spike.
 */
export async function GET(req: NextRequest) {
    const limited = await checkRateLimit(`warm:${getClientKey(req)}`, 30, 60_000);

    if (!limited.allowed) {
        return rateLimitResponse(limited, "Too many requests");
    }

    if (isLowMemoryMode()) {
        return NextResponse.json(
            { ready: false, skipped: "low_memory_mode" },
            { headers: { "Cache-Control": "no-store" } }
        );
    }

    try {
        await getBrowser();
        return NextResponse.json({ ready: true }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        console.error("Browser warm-up failed:", error);
        return NextResponse.json({ ready: false }, { headers: { "Cache-Control": "no-store" } });
    }
}
