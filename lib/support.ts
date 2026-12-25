export const AGENCY_SLA_HOURS = 4;
export const URGENT_SLA_HOURS = 1;
export const MAX_OPEN_SUPPORT_TICKETS = 25;

export type SupportTicketCategory =
  | "billing"
  | "reminders"
  | "gst_compliance"
  | "brands_team"
  | "technical"
  | "other";

export type SupportTicketPriority = "high" | "urgent";
export type SupportTicketStatus = "open" | "in_progress" | "resolved";
export type ClientSupportStatusUpdate = "open" | "resolved";

export type SupportTicket = {
  id: string;
  userId: string;
  subject: string;
  category: SupportTicketCategory;
  message: string;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  slaTargetAt: string;
  createdAt: string;
  updatedAt: string;
};

export type SupportTicketInput = {
  subject: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  message: string;
};

export const SUPPORT_CATEGORY_LABELS: Record<SupportTicketCategory, string> = {
  billing: "Billing & Plans",
  reminders: "Priority Reminders",
  gst_compliance: "GST & CA Exports",
  brands_team: "Brands & Team Seats",
  technical: "Technical Issue",
  other: "Other",
};

export function formatSupportCategoryLabel(category: SupportTicketCategory): string {
  return SUPPORT_CATEGORY_LABELS[category] ?? "Other";
}

export function formatSupportStatusLabel(status: SupportTicketStatus): string {
  switch (status) {
    case "in_progress":
      return "In Progress";
    case "resolved":
      return "Resolved";
    default:
      return "Open";
  }
}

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

export async function listSupportTickets(
  expectedUserId?: string | null
): Promise<{
  ok: boolean;
  userId?: string;
  priorityDeliveryActive?: boolean;
  slaHours?: number;
  tickets?: SupportTicket[];
  error?: string;
}> {
  try {
    const res = await fetch("/api/agency/support", {
      method: "GET",
      headers: buildAccountHeaders(expectedUserId),
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? `Could not load support tickets (${res.status}).`,
      };
    }
    return {
      ok: true,
      userId: data.userId,
      priorityDeliveryActive: Boolean(data.priorityDeliveryActive),
      slaHours: Number(data.slaHours ?? AGENCY_SLA_HOURS),
      tickets: Array.isArray(data.tickets) ? data.tickets : [],
    };
  } catch {
    return { ok: false, error: "Network error while loading support tickets." };
  }
}

export async function createSupportTicket(
  input: SupportTicketInput,
  expectedUserId?: string | null
): Promise<{ ok: boolean; userId?: string; ticket?: SupportTicket; error?: string }> {
  try {
    const res = await fetch("/api/agency/support", {
      method: "POST",
      headers: buildAccountHeaders(expectedUserId, true),
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? `Could not create ticket (${res.status}).`,
      };
    }
    return { ok: true, userId: data.userId, ticket: data.ticket };
  } catch {
    return { ok: false, error: "Network error while submitting support ticket." };
  }
}

export async function updateSupportTicketStatus(
  id: string,
  status: ClientSupportStatusUpdate,
  expectedUserId?: string | null
): Promise<{ ok: boolean; userId?: string; ticket?: SupportTicket; error?: string }> {
  try {
    const res = await fetch(`/api/agency/support/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: buildAccountHeaders(expectedUserId, true),
      body: JSON.stringify({ status }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? `Could not update ticket (${res.status}).`,
      };
    }
    return { ok: true, userId: data.userId, ticket: data.ticket };
  } catch {
    return { ok: false, error: "Network error while updating ticket." };
  }
}
