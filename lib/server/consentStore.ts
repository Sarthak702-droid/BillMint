import type { NextRequest } from "next/server";

import { PRIVACY_NOTICE_VERSION, type ConsentPurpose } from "@/lib/legal";
import { hashEmailForLog, hashIpForLog } from "@/lib/server/fieldEncryption";
import { getClientKey } from "@/lib/server/rateLimit";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";

export type ConsentAction = "granted" | "withdrawn";

export type ConsentLogEntry = {
    id: string;
    noticeVersion: string;
    purpose: ConsentPurpose;
    action: ConsentAction;
    accepted: boolean;
    source: string;
    createdAt: string;
};

function sanitizeUserAgent(req?: NextRequest): string | null {
    if (!req) return null;
    const ua = req.headers.get("user-agent");
    if (!ua) return null;
    return ua.trim().slice(0, 160);
}

/**
 * Records an append-only DPDP Rule 3 consent proof entry in `public.consent_logs`.
 * Never stores raw email addresses or raw IP addresses (only salted SHA-256 hashes).
 * Fail-safe: never throws or breaks primary user flows.
 */
export async function recordConsentLog(params: {
    userId?: string | null;
    email?: string | null;
    purpose: ConsentPurpose;
    action?: ConsentAction;
    accepted: boolean;
    noticeVersion?: string;
    source?: string;
    req?: NextRequest;
    metadata?: Record<string, string | number | boolean | null>;
}): Promise<{ ok: boolean; persisted: boolean }> {
    try {
        const supabase = getSupabaseAdmin();
        if (!supabase) return { ok: true, persisted: false };

        const userId = params.userId?.trim() || null;
        const emailHash = params.email?.trim()
            ? hashEmailForLog(params.email)
            : null;
        if (!userId && !emailHash) {
            return { ok: false, persisted: false };
        }

        const ipHash = params.req ? hashIpForLog(getClientKey(params.req)) : null;
        const action: ConsentAction =
            params.action ?? (params.accepted ? "granted" : "withdrawn");

        const { error } = await supabase.from("consent_logs").insert({
            user_id: userId,
            email_hash: emailHash,
            notice_version: (params.noticeVersion?.trim() || PRIVACY_NOTICE_VERSION).slice(0, 40),
            purpose: params.purpose,
            action,
            accepted: Boolean(params.accepted),
            source: (params.source?.trim() || "web").slice(0, 80),
            ip_hash: ipHash,
            user_agent_summary: sanitizeUserAgent(params.req),
            metadata: params.metadata ?? {},
        });

        if (error) {
            if (process.env.NODE_ENV !== "production") {
                console.warn("[billmint:consent] insert failed:", error.message);
            }
            return { ok: false, persisted: false };
        }

        return { ok: true, persisted: true };
    } catch (err) {
        if (process.env.NODE_ENV !== "production") {
            console.warn("[billmint:consent] failed:", err);
        }
        return { ok: false, persisted: false };
    }
}

export async function listConsentLogsForUser(
    userId: string,
    limit = 50
): Promise<{ ok: true; logs: ConsentLogEntry[]; unavailable?: boolean }> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return { ok: true, logs: [], unavailable: true };
    }

    const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 200);
    const { data, error } = await supabase
        .from("consent_logs")
        .select("id, notice_version, purpose, action, accepted, source, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(safeLimit);

    if (error) {
        return { ok: true, logs: [], unavailable: true };
    }

    const logs: ConsentLogEntry[] = ((data ?? []) as Array<Record<string, unknown>>).map(
        (row) => ({
            id: String(row.id ?? ""),
            noticeVersion: String(row.notice_version ?? ""),
            purpose: row.purpose as ConsentPurpose,
            action: (row.action === "withdrawn" ? "withdrawn" : "granted") as ConsentAction,
            accepted: Boolean(row.accepted),
            source: String(row.source ?? "web"),
            createdAt: String(row.created_at ?? ""),
        })
    );

    return { ok: true, logs };
}
