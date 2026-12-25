import crypto from "node:crypto";
import { z } from "zod/v3";

import { TeamMemberInviteSchema } from "@/lib/schemas";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import {
    MAX_TEAM_SEATS,
    type AssignableTeamRole,
    type TeamMember,
    type TeamMemberStatus,
    type TeamRole,
} from "@/lib/team";

export type TeamInvitePayload = z.infer<typeof TeamMemberInviteSchema>;

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVITE_TTL_DAYS = 7;

export function isValidTeamMemberId(id: string): boolean {
    return UUID_REGEX.test(id.trim());
}

function hashInviteToken(rawToken: string): string {
    return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

function isMissingTeamSchemaError(error: {
    code?: string;
    message?: string;
} | null | undefined): boolean {
    if (!error) return false;
    if (error.code === "23505") return false;
    const msg = error.message ?? "";
    return (
        error.code === "42P01" ||
        error.code === "PGRST205" ||
        msg.includes("team_members")
    );
}

function mapTeamMemberRow(row: Record<string, unknown>): TeamMember {
    return {
        id: String(row.id ?? ""),
        workspaceOwnerId: String(row.workspace_owner_id ?? ""),
        memberEmail: String(row.member_email ?? ""),
        memberUserId:
            typeof row.member_user_id === "string" && row.member_user_id
                ? row.member_user_id
                : null,
        displayName: String(row.display_name ?? ""),
        role: (row.role as TeamRole) ?? "viewer",
        status: (row.status as TeamMemberStatus) ?? "invited",
        inviteExpiresAt:
            typeof row.invite_expires_at === "string" ? row.invite_expires_at : null,
        acceptedAt: typeof row.accepted_at === "string" ? row.accepted_at : null,
        createdAt: String(row.created_at ?? ""),
        updatedAt: String(row.updated_at ?? ""),
    };
}

export async function resolveWorkspaceRoleForUser(
    workspaceOwnerId: string,
    actorUserId: string
): Promise<TeamRole | null> {
    if (workspaceOwnerId === actorUserId) return "owner";
    const supabase = getSupabaseAdmin();
    if (!supabase) return null;
    const { data, error } = await supabase
        .from("team_members")
        .select("role, status")
        .eq("workspace_owner_id", workspaceOwnerId)
        .eq("member_user_id", actorUserId)
        .eq("status", "active")
        .maybeSingle();
    if (error || !data) return null;
    return (data as { role?: TeamRole }).role ?? null;
}

export async function listTeamMembersForOwner(ownerUserId: string): Promise<
    | { ok: true; members: TeamMember[] }
    | { ok: false; unavailable?: boolean; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Team storage is not configured on this server.",
        };
    }

    const { data, error } = await supabase
        .from("team_members")
        .select(
            "id, workspace_owner_id, member_email, member_user_id, display_name, role, status, invite_expires_at, accepted_at, created_at, updated_at"
        )
        .eq("workspace_owner_id", ownerUserId)
        .neq("status", "revoked")
        .order("created_at", { ascending: true });

    if (error) {
        if (isMissingTeamSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Team RBAC migration 0008_team_seats_rbac.sql has not been applied.",
            };
        }
        console.error("[billmint:team] list error:", error.message);
        return { ok: false, error: "Could not load team members." };
    }

    return {
        ok: true,
        members: ((data ?? []) as Array<Record<string, unknown>>).map(
            mapTeamMemberRow
        ),
    };
}

export async function inviteTeamMemberForOwner(
    ownerUserId: string,
    ownerEmail: string | null | undefined,
    payload: TeamInvitePayload
): Promise<
    | { ok: true; member: TeamMember; inviteToken: string }
    | { ok: false; badRequest?: boolean; conflict?: boolean; unavailable?: boolean; error: string }
> {
    const email = payload.email.trim().toLowerCase();
    if (ownerEmail && ownerEmail.trim().toLowerCase() === email) {
        return {
            ok: false,
            badRequest: true,
            error: "You are already the workspace owner.",
        };
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Team storage is not configured on this server.",
        };
    }

    const { data: existing, error: existingErr } = await supabase
        .from("team_members")
        .select("id, status")
        .eq("workspace_owner_id", ownerUserId)
        .eq("member_email", email)
        .maybeSingle();

    if (existingErr) {
        if (isMissingTeamSchemaError(existingErr)) {
            return {
                ok: false,
                unavailable: true,
                error: "Team RBAC migration 0008_team_seats_rbac.sql has not been applied.",
            };
        }
        return { ok: false, error: "Could not check existing team members." };
    }

    if (existing && (existing as { status?: string }).status !== "revoked") {
        return {
            ok: false,
            conflict: true,
            error: "That email is already invited or active in your workspace.",
        };
    }

    const { count, error: countErr } = await supabase
        .from("team_members")
        .select("id", { count: "exact", head: true })
        .eq("workspace_owner_id", ownerUserId)
        .neq("status", "revoked");

    if (countErr) {
        if (isMissingTeamSchemaError(countErr)) {
            return {
                ok: false,
                unavailable: true,
                error: "Team RBAC migration 0008_team_seats_rbac.sql has not been applied.",
            };
        }
        return { ok: false, error: "Could not check seat quota." };
    }

    if ((count ?? 0) >= MAX_TEAM_SEATS) {
        return {
            ok: false,
            badRequest: true,
            error: `Workspace seat limit reached (${MAX_TEAM_SEATS} seats max).`,
        };
    }

    const rawToken = crypto.randomBytes(24).toString("base64url");
    const tokenHash = hashInviteToken(rawToken);
    const expiresIso = new Date(
        Date.now() + INVITE_TTL_DAYS * 86_400_000
    ).toISOString();
    const nowIso = new Date().toISOString();

    const { data: saved, error: saveErr } = existing
        ? await supabase
              .from("team_members")
              .update({
                  display_name: payload.displayName.trim(),
                  role: payload.role,
                  status: "invited",
                  member_user_id: null,
                  invite_token_hash: tokenHash,
                  invite_expires_at: expiresIso,
                  invited_by_user_id: ownerUserId,
                  accepted_at: null,
                  updated_at: nowIso,
              })
              .eq("id", String((existing as { id: string }).id))
              .eq("workspace_owner_id", ownerUserId)
              .select(
                  "id, workspace_owner_id, member_email, member_user_id, display_name, role, status, invite_expires_at, accepted_at, created_at, updated_at"
              )
              .single()
        : await supabase
              .from("team_members")
              .insert({
                  workspace_owner_id: ownerUserId,
                  member_email: email,
                  display_name: payload.displayName.trim(),
                  role: payload.role,
                  status: "invited",
                  invite_token_hash: tokenHash,
                  invite_expires_at: expiresIso,
                  invited_by_user_id: ownerUserId,
                  updated_at: nowIso,
              })
              .select(
                  "id, workspace_owner_id, member_email, member_user_id, display_name, role, status, invite_expires_at, accepted_at, created_at, updated_at"
              )
              .single();

    if (saveErr) {
        if (saveErr.code === "23505") {
            return {
                ok: false,
                conflict: true,
                error: "That email is already invited in your workspace.",
            };
        }
        if (isMissingTeamSchemaError(saveErr)) {
            return {
                ok: false,
                unavailable: true,
                error: "Team RBAC migration 0008_team_seats_rbac.sql has not been applied.",
            };
        }
        console.error("[billmint:team] invite error:", saveErr.message);
        return { ok: false, error: "Could not invite team member." };
    }

    return {
        ok: true,
        member: mapTeamMemberRow(saved as Record<string, unknown>),
        inviteToken: rawToken,
    };
}

export async function updateTeamMemberRoleForOwner(
    ownerUserId: string,
    memberId: string,
    role: AssignableTeamRole
): Promise<
    | { ok: true; member: TeamMember }
    | { ok: false; badRequest?: boolean; notFound?: boolean; unavailable?: boolean; error: string }
> {
    if (!isValidTeamMemberId(memberId)) {
        return { ok: false, badRequest: true, error: "Invalid team member ID." };
    }
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Team storage is not configured on this server.",
        };
    }

    const { data, error } = await supabase
        .from("team_members")
        .update({ role, updated_at: new Date().toISOString() })
        .eq("id", memberId.trim())
        .eq("workspace_owner_id", ownerUserId)
        .neq("role", "owner")
        .neq("status", "revoked")
        .select(
            "id, workspace_owner_id, member_email, member_user_id, display_name, role, status, invite_expires_at, accepted_at, created_at, updated_at"
        )
        .maybeSingle();

    if (error) {
        if (isMissingTeamSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Team RBAC migration 0008_team_seats_rbac.sql has not been applied.",
            };
        }
        console.error("[billmint:team] update role error:", error.message);
        return { ok: false, error: "Could not update team member role." };
    }
    if (!data) {
        return { ok: false, notFound: true, error: "Team member not found." };
    }

    return { ok: true, member: mapTeamMemberRow(data as Record<string, unknown>) };
}

export async function revokeTeamMemberForOwner(
    ownerUserId: string,
    memberId: string
): Promise<
    | { ok: true }
    | { ok: false; badRequest?: boolean; notFound?: boolean; unavailable?: boolean; error: string }
> {
    if (!isValidTeamMemberId(memberId)) {
        return { ok: false, badRequest: true, error: "Invalid team member ID." };
    }
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Team storage is not configured on this server.",
        };
    }

    const { data, error } = await supabase
        .from("team_members")
        .update({
            status: "revoked",
            invite_token_hash: null,
            invite_expires_at: null,
            updated_at: new Date().toISOString(),
        })
        .eq("id", memberId.trim())
        .eq("workspace_owner_id", ownerUserId)
        .neq("role", "owner")
        .select("id")
        .maybeSingle();

    if (error) {
        if (isMissingTeamSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Team RBAC migration 0008_team_seats_rbac.sql has not been applied.",
            };
        }
        console.error("[billmint:team] revoke error:", error.message);
        return { ok: false, error: "Could not remove team member." };
    }
    if (!data) {
        return { ok: false, notFound: true, error: "Team member not found." };
    }

    return { ok: true };
}

export async function acceptTeamInviteForUser(params: {
    userId: string;
    userEmail: string;
    inviteToken: string;
}): Promise<
    | { ok: true; member: TeamMember }
    | {
          ok: false;
          badRequest?: boolean;
          forbidden?: boolean;
          notFound?: boolean;
          unavailable?: boolean;
          error: string;
      }
> {
    const cleanToken = params.inviteToken.trim();
    const cleanEmail = params.userEmail.trim().toLowerCase();
    if (!cleanToken || !cleanEmail) {
        return {
            ok: false,
            badRequest: true,
            error: "Invite token and signed-in email are required.",
        };
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Team storage is not configured on this server.",
        };
    }

    const tokenHash = hashInviteToken(cleanToken);
    const { data: inviteRow, error: findErr } = await supabase
        .from("team_members")
        .select("*")
        .eq("invite_token_hash", tokenHash)
        .eq("status", "invited")
        .maybeSingle();

    if (findErr) {
        if (isMissingTeamSchemaError(findErr)) {
            return {
                ok: false,
                unavailable: true,
                error: "Team RBAC migration 0008_team_seats_rbac.sql has not been applied.",
            };
        }
        console.error("[billmint:team] lookup invite error:", findErr.message);
        return { ok: false, error: "Could not verify team invite token." };
    }

    if (!inviteRow) {
        return {
            ok: false,
            notFound: true,
            error: "Invite token is invalid or has already been used.",
        };
    }

    const row = inviteRow as Record<string, unknown>;
    const expiresAt = typeof row.invite_expires_at === "string"
        ? Date.parse(row.invite_expires_at)
        : 0;
    if (!expiresAt || Number.isNaN(expiresAt) || expiresAt < Date.now()) {
        return {
            ok: false,
            badRequest: true,
            error: "This invite token has expired. Ask the workspace owner for a new invite.",
        };
    }

    const invitedEmail = String(row.member_email ?? "").trim().toLowerCase();
    if (invitedEmail !== cleanEmail) {
        return {
            ok: false,
            forbidden: true,
            error: "This invite was issued for a different email address.",
        };
    }

    const nowIso = new Date().toISOString();
    const { data: activated, error: updErr } = await supabase
        .from("team_members")
        .update({
            member_user_id: params.userId,
            status: "active",
            invite_token_hash: null,
            invite_expires_at: null,
            accepted_at: nowIso,
            updated_at: nowIso,
        })
        .eq("id", String(row.id))
        .eq("status", "invited")
        .eq("invite_token_hash", tokenHash)
        .select("*")
        .maybeSingle();

    if (updErr) {
        console.error("[billmint:team] accept invite error:", updErr.message);
        return { ok: false, error: "Could not accept team invite." };
    }
    if (!activated) {
        return {
            ok: false,
            notFound: true,
            error: "Invite token was already redeemed.",
        };
    }

    return { ok: true, member: mapTeamMemberRow(activated as Record<string, unknown>) };
}
