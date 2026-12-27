import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Lightweight liveness endpoint for Docker HEALTHCHECK, Caddy, and uptime monitors.
 * Intentionally reveals no secrets, versions, or internal dependency details.
 */
export async function GET() {
    return NextResponse.json(
        { ok: true, status: "healthy" },
        {
            status: 200,
            headers: { "Cache-Control": "no-store" },
        }
    );
}
