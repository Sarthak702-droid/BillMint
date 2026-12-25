import { NextRequest, NextResponse } from "next/server";

import { TeamMemberInviteSchema } from "@/lib/schemas";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { requirePlanTier } from "@/lib/server/requirePlan";
import {
    inviteTeamMemberForOwner,
    listTeamMembersForOwner,
} from "@/lib/server/teamStore";
import { parseJsonBody } from "@/lib/server/validateRequest";
import { MAX_TEAM_SEATS } from "@/lib/team";

const TEAM_READ_LIMIT = 60;
const TEAM_WRITE_LIMIT = 20;
const TEAM_WINDOW_MS = 60_000;
const MAX_TEAM_BODY_BYTES = 8 * 1024;

export async function GET(req: NextRequest) {
    const limited = await checkRateLimit(
        `agency-team-get:${getClientKey(req)}`,
        TEAM_READ_LIMIT,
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

    const gate = await requirePlanTier(req, "agency", { requireAuth: true, allowGrace: true, requiredFeature: "team_seats", requiredPermission: "manage_team" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to manage team seats." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            { ok: false, error: "Signed-in account changed. Reload Team." },
            { status: 409 }
        );
    }

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await listTeamMembersForOwner(workspaceOwnerId);
    if (!res.ok) {
        return NextResponse.json(
            { ok: false, error: res.error },
            { status: res.unavailable ? 503 : 500 }
        );
    }

    return NextResponse.json(
        { ok: true, userId, members: res.members, maxSeats: MAX_TEAM_SEATS },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `agency-team-post:${getClientKey(req)}`,
        TEAM_WRITE_LIMIT,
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

    const gate = await requirePlanTier(req, "agency", { requireAuth: true, requiredFeature: "team_seats", requiredPermission: "manage_team" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to invite team members." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            { ok: false, error: "Signed-in account changed. Reload Team." },
            { status: 409 }
        );
    }

    const parsed = await parseJsonBody(
        req,
        TeamMemberInviteSchema,
        MAX_TEAM_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await inviteTeamMemberForOwner(
        workspaceOwnerId,
        gate.entitlement.user?.email,
        parsed.data
    );
    if (!res.ok) {
        const status = res.conflict
            ? 409
            : res.badRequest
              ? 400
              : res.unavailable
                ? 503
                : 500;
        return NextResponse.json({ ok: false, error: res.error }, { status });
    }

    return NextResponse.json(
        {
            ok: true,
            userId,
            member: res.member,
            inviteToken: res.inviteToken,
        },
        { status: 201, headers: { "Cache-Control": "no-store" } }
    );
}
