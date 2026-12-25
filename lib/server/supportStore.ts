import { z } from "zod/v3";

import { SupportTicketCreateSchema } from "@/lib/schemas";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import {
    AGENCY_SLA_HOURS,
    MAX_OPEN_SUPPORT_TICKETS,
    URGENT_SLA_HOURS,
    type ClientSupportStatusUpdate,
    type SupportTicket,
    type SupportTicketCategory,
    type SupportTicketPriority,
    type SupportTicketStatus,
} from "@/lib/support";

export type SupportTicketCreatePayload = z.infer<typeof SupportTicketCreateSchema>;

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidSupportTicketId(id: string): boolean {
    return UUID_REGEX.test(id.trim());
}

function isMissingSupportSchemaError(
    error: { code?: string; message?: string } | null | undefined
): boolean {
    if (!error) return false;
    const msg = error.message ?? "";
    return (
        error.code === "42P01" ||
        error.code === "PGRST205" ||
        msg.includes("priority_support_tickets")
    );
}

function mapTicketRow(row: Record<string, unknown>): SupportTicket {
    return {
        id: String(row.id ?? ""),
        userId: String(row.user_id ?? ""),
        subject: String(row.subject ?? ""),
        category: (row.category as SupportTicketCategory) ?? "other",
        message: String(row.message ?? ""),
        priority: row.priority === "urgent" ? "urgent" : ("high" as SupportTicketPriority),
        status: (row.status as SupportTicketStatus) ?? "open",
        slaTargetAt: String(row.sla_target_at ?? ""),
        createdAt: String(row.created_at ?? ""),
        updatedAt: String(row.updated_at ?? ""),
    };
}

export async function listSupportTicketsForUser(userId: string): Promise<
    | { ok: true; tickets: SupportTicket[] }
    | { ok: false; unavailable?: boolean; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Priority support storage is not configured on this server.",
        };
    }

    const { data, error } = await supabase
        .from("priority_support_tickets")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(50);

    if (error) {
        if (isMissingSupportSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Support database migration 0010_priority_support.sql has not been applied.",
            };
        }
        return { ok: false, error: "Could not load support tickets." };
    }

    return {
        ok: true,
        tickets: (data ?? []).map((row) =>
            mapTicketRow(row as Record<string, unknown>)
        ),
    };
}

export async function createSupportTicketForUser(
    userId: string,
    payload: SupportTicketCreatePayload
): Promise<
    | { ok: true; ticket: SupportTicket }
    | { ok: false; badRequest?: boolean; unavailable?: boolean; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Priority support storage is not configured on this server.",
        };
    }

    const { count, error: countErr } = await supabase
        .from("priority_support_tickets")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .in("status", ["open", "in_progress"]);

    if (countErr) {
        if (isMissingSupportSchemaError(countErr)) {
            return {
                ok: false,
                unavailable: true,
                error: "Support database migration 0010_priority_support.sql has not been applied.",
            };
        }
        return { ok: false, error: "Could not verify open ticket count." };
    }

    if ((count ?? 0) >= MAX_OPEN_SUPPORT_TICKETS) {
        return {
            ok: false,
            badRequest: true,
            error: `You already have ${MAX_OPEN_SUPPORT_TICKETS} open priority tickets. Resolve an existing ticket first.`,
        };
    }

    const now = Date.now();
    const slaHours =
        payload.priority === "urgent" ? URGENT_SLA_HOURS : AGENCY_SLA_HOURS;
    const nowIso = new Date(now).toISOString();
    const slaIso = new Date(now + slaHours * 3_600_000).toISOString();

    const { data, error } = await supabase
        .from("priority_support_tickets")
        .insert({
            user_id: userId,
            subject: payload.subject.trim(),
            category: payload.category,
            priority: payload.priority,
            message: payload.message.trim(),
            status: "open",
            sla_target_at: slaIso,
            created_at: nowIso,
            updated_at: nowIso,
        })
        .select("*")
        .single();

    if (error) {
        if (isMissingSupportSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Support database migration 0010_priority_support.sql has not been applied.",
            };
        }
        return { ok: false, error: "Could not create support ticket." };
    }

    return { ok: true, ticket: mapTicketRow(data as Record<string, unknown>) };
}

export async function updateSupportTicketStatusForUser(
    userId: string,
    ticketId: string,
    status: ClientSupportStatusUpdate
): Promise<
    | { ok: true; ticket: SupportTicket }
    | {
          ok: false;
          badRequest?: boolean;
          notFound?: boolean;
          unavailable?: boolean;
          error: string;
      }
> {
    if (!isValidSupportTicketId(ticketId)) {
        return { ok: false, badRequest: true, error: "Invalid support ticket ID." };
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Priority support storage is not configured on this server.",
        };
    }

    const { data, error } = await supabase
        .from("priority_support_tickets")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", ticketId.trim())
        .eq("user_id", userId)
        .select("*")
        .maybeSingle();

    if (error) {
        if (isMissingSupportSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Support database migration 0010_priority_support.sql has not been applied.",
            };
        }
        return { ok: false, error: "Could not update support ticket." };
    }

    if (!data) {
        return { ok: false, notFound: true, error: "Support ticket not found." };
    }

    return { ok: true, ticket: mapTicketRow(data as Record<string, unknown>) };
}
