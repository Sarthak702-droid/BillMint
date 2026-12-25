import { NextRequest, NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { TeamInviteAcceptSchema } from "@/lib/schemas";
import { recordAuditLog } from "@/lib/server/auditLog";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { acceptTeamInviteForUser } from "@/lib/server/teamStore";
import { parseJsonBody } from "@/lib/server/validateRequest";

export const runtime = "nodejs";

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
    const emailVerified = Boolean(session?.user?.emailVerified);
    if (!userId || !userEmail) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to accept a team invite." },
            { status: 401 }
        );
    }

    // Security fix: require a verified email before redeeming an invite token.
    if (!emailVerified) {
        return NextResponse.json(
            {
                ok: false,
                code: "EMAIL_NOT_VERIFIED",
                error: "Please sign in with a verified Google account to accept this invite.",
            },
            { status: 403 }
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

    void recordAuditLog({
        workspaceOwnerId: res.member.workspaceOwnerId,
        actorUserId: userId,
        actorRole: res.member.role,
        action: "team.invite_accepted",
        resource: "/api/agency/team/accept",
        status: "allowed",
        req,
        metadata: { role: res.member.role },
    });

    return NextResponse.json(
        { ok: true, userId, member: res.member },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}
