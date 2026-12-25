import { NextRequest, NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { TeamInviteAcceptSchema } from "@/lib/schemas";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { acceptTeamInviteForUser } from "@/lib/server/teamStore";
import { parseJsonBody } from "@/lib/server/validateRequest";

const TEAM_ACCEPT_LIMIT = 15;
const TEAM_WINDOW_MS = 60_000;
const MAX_ACCEPT_BODY_BYTES = 8 * 1024;

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `agency-team-accept:${getClientKey(req)}`,
        TEAM_ACCEPT_LIMIT,
        TEAM_WINDOW_MS
    );
    if (!limited.allowed) {
        return NextResponse.json(
            { ok: false, error: "Too many requests. Please wait." },
            {
                status: 429,
                headers: { "Retry-After": String(limited.retryAfterSeconds) },
            }
        );
    }

    const session = await auth.api.getSession({ headers: req.headers });
    const userId = session?.user?.id?.trim();
    const userEmail = session?.user?.email?.trim().toLowerCase();
    if (!userId || !userEmail) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to accept a team invite." },
            { status: 401 }
        );
    }

    const parsed = await parseJsonBody(
        req,
        TeamInviteAcceptSchema,
        MAX_ACCEPT_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    const res = await acceptTeamInviteForUser({
        userId,
        userEmail,
        inviteToken: parsed.data.inviteToken,
    });
    if (!res.ok) {
        const status = res.badRequest
            ? 400
            : res.forbidden
              ? 403
              : res.notFound
                ? 404
                : res.unavailable
                  ? 503
                  : 500;
        return NextResponse.json({ ok: false, error: res.error }, { status });
    }

    return NextResponse.json(
        { ok: true, userId, member: res.member },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}
