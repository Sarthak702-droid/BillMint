import { NextRequest, NextResponse } from "next/server";

import { TeamMemberUpdateSchema } from "@/lib/schemas";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { requirePlanTier } from "@/lib/server/requirePlan";
import {
    revokeTeamMemberForOwner,
    updateTeamMemberRoleForOwner,
} from "@/lib/server/teamStore";
import { parseJsonBody } from "@/lib/server/validateRequest";

const TEAM_WRITE_LIMIT = 30;
const TEAM_WINDOW_MS = 60_000;
const MAX_TEAM_BODY_BYTES = 4 * 1024;

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const limited = await checkRateLimit(
        `agency-team-patch:${getClientKey(req)}`,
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
            { ok: false, error: "Sign in with Google to update team roles." },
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
        TeamMemberUpdateSchema,
        MAX_TEAM_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    const { id } = await context.params;
    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await updateTeamMemberRoleForOwner(workspaceOwnerId, id, parsed.data.role);
    if (!res.ok) {
        const status = res.notFound
            ? 404
            : res.badRequest
              ? 400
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

export async function DELETE(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const limited = await checkRateLimit(
        `agency-team-delete:${getClientKey(req)}`,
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
            { ok: false, error: "Sign in with Google to remove team members." },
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

    const { id } = await context.params;
    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await revokeTeamMemberForOwner(workspaceOwnerId, id);
    if (!res.ok) {
        const status = res.notFound
            ? 404
            : res.badRequest
              ? 400
              : res.unavailable
                ? 503
                : 500;
        return NextResponse.json({ ok: false, error: res.error }, { status });
    }

    return NextResponse.json(
        { ok: true, userId },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}
