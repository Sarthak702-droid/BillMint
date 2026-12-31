export const MAX_TEAM_SEATS = 15;

export type TeamRole = "owner" | "admin" | "editor" | "viewer";
export type AssignableTeamRole = "admin" | "editor" | "viewer";
export type TeamMemberStatus = "invited" | "active" | "revoked";

export type TeamPermission =
  | "manage_team"
  | "manage_billing"
  | "manage_brands"
  | "manage_reminders"
  | "create_invoices"
  | "delete_invoices"
  | "export_ca_pack"
  | "view_invoices";

export const ROLE_PERMISSIONS: Record<TeamRole, Record<TeamPermission, boolean>> = {
  owner: {
    manage_team: true,
    manage_billing: true,
    manage_brands: true,
    manage_reminders: true,
    create_invoices: true,
    delete_invoices: true,
    export_ca_pack: true,
    view_invoices: true,
  },
  admin: {
    manage_team: true,
    manage_billing: false,
    manage_brands: true,
    manage_reminders: true,
    create_invoices: true,
    delete_invoices: true,
    export_ca_pack: true,
    view_invoices: true,
  },
  editor: {
    manage_team: false,
    manage_billing: false,
    manage_brands: false,
    manage_reminders: true,
    create_invoices: true,
    delete_invoices: false,
    export_ca_pack: true,
    view_invoices: true,
  },
  viewer: {
    manage_team: false,
    manage_billing: false,
    manage_brands: false,
    manage_reminders: false,
    create_invoices: false,
    delete_invoices: false,
    export_ca_pack: true,
    view_invoices: true,
  },
};

export function hasRolePermission(
  role: TeamRole | null | undefined,
  permission: TeamPermission
): boolean {
  if (!role) return false;
  return Boolean(ROLE_PERMISSIONS[role]?.[permission]);
}

export function formatTeamRoleLabel(role: TeamRole): string {
  switch (role) {
    case "owner":
      return "Owner";
    case "admin":
      return "Admin";
    case "editor":
      return "Editor";
    case "viewer":
      return "Viewer (CA / Read-only)";
  }
}

export type TeamMember = {
  id: string;
  workspaceOwnerId: string;
  memberEmail: string;
  memberUserId: string | null;
  displayName: string;
  role: TeamRole;
  status: TeamMemberStatus;
  inviteExpiresAt: string | null;
  acceptedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function buildAccountHeaders(
  expectedUserId?: string | null,
  withJson: boolean = false
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (withJson) headers["Content-Type"] = "application/json";
  if (expectedUserId && expectedUserId.trim()) {
    headers["x-billmint-user-id"] = expectedUserId.trim();
  }
  return headers;
}

export async function listTeamMembers(
  expectedUserId?: string | null
): Promise<{
  ok: boolean;
  userId?: string;
  members?: TeamMember[];
  maxSeats?: number;
  error?: string;
}> {
  try {
    const res = await fetch("/api/agency/team", {
      method: "GET",
      headers: buildAccountHeaders(expectedUserId),
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? `Could not load team members (${res.status}).`,
      };
    }
    return {
      ok: true,
      userId: data.userId,
      members: Array.isArray(data.members) ? data.members : [],
      maxSeats: Number(data.maxSeats ?? MAX_TEAM_SEATS) || MAX_TEAM_SEATS,
    };
  } catch {
    return { ok: false, error: "Network error while loading team members." };
  }
}

export async function inviteTeamMember(
  input: { email: string; displayName?: string; role: AssignableTeamRole },
  expectedUserId?: string | null
): Promise<{
  ok: boolean;
  userId?: string;
  member?: TeamMember;
  inviteToken?: string;
  acceptUrl?: string;
  emailSent?: boolean;
  emailSkippedReason?: string;
  error?: string;
}> {
  try {
    const res = await fetch("/api/agency/team", {
      method: "POST",
      headers: buildAccountHeaders(expectedUserId, true),
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? `Could not invite member (${res.status}).`,
      };
    }
    return {
      ok: true,
      userId: data.userId,
      member: data.member,
      inviteToken: typeof data.inviteToken === "string" ? data.inviteToken : undefined,
      acceptUrl: typeof data.acceptUrl === "string" ? data.acceptUrl : undefined,
      emailSent: Boolean(data.emailSent),
      emailSkippedReason:
        typeof data.emailSkippedReason === "string"
          ? data.emailSkippedReason
          : undefined,
    };
  } catch {
    return { ok: false, error: "Network error while inviting team member." };
  }
}

export async function updateTeamMemberRole(
  id: string,
  role: AssignableTeamRole,
  expectedUserId?: string | null
): Promise<{
  ok: boolean;
  userId?: string;
  member?: TeamMember;
  error?: string;
}> {
  try {
    const res = await fetch(`/api/agency/team/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: buildAccountHeaders(expectedUserId, true),
      body: JSON.stringify({ role }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? `Could not update role (${res.status}).`,
      };
    }
    return { ok: true, userId: data.userId, member: data.member };
  } catch {
    return { ok: false, error: "Network error while updating member role." };
  }
}

export async function removeTeamMember(
  id: string,
  expectedUserId?: string | null
): Promise<{ ok: boolean; userId?: string; error?: string }> {
  try {
    const res = await fetch(`/api/agency/team/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: buildAccountHeaders(expectedUserId),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? `Could not remove member (${res.status}).`,
      };
    }
    return { ok: true, userId: data.userId };
  } catch {
    return { ok: false, error: "Network error while removing member." };
  }
}

export async function acceptTeamInvite(
  inviteToken: string,
  expectedUserId?: string | null
): Promise<{ ok: boolean; userId?: string; member?: TeamMember; error?: string }> {
  try {
    const res = await fetch("/api/agency/team/accept", {
      method: "POST",
      headers: buildAccountHeaders(expectedUserId, true),
      body: JSON.stringify({ inviteToken }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? `Could not accept invite (${res.status}).`,
      };
    }
    return { ok: true, userId: data.userId, member: data.member };
  } catch {
    return { ok: false, error: "Network error while accepting team invite." };
  }
}
