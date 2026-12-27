import crypto from "node:crypto";
import type { NextRequest } from "next/server";

import { deriveHmacKey } from "@/lib/server/fieldEncryption";
import { getClientKey } from "@/lib/server/rateLimit";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";

export type AuditStatus = "allowed" | "denied" | "failed" | "info";

export type AuditLogEntry = {
    id: string;
    workspaceOwnerId: string;
    actorUserId: string | null;
    actorRole: string;
    action: string;
    resource: string;
    status: AuditStatus;
    metadata: Record<string, unknown>;
    createdAt: string;
};

const VALID_ACTOR_ROLES = new Set([
    "owner",
    "admin",
    "editor",
    "viewer",
    "user",
    "system",
    "anonymous",
    "unknown",
]);

function hashClientIp(req?: NextRequest): string | null {
    if (!req) return null;
    try {
        const key = getClientKey(req);
        if (!key) return null;
        const hmacKey = deriveHmacKey("audit-ip");
        return crypto
            .createHmac("sha256", hmacKey)
            .update(key, "utf8")
            .digest("hex")
            .slice(0, 16);
    } catch {
        return null;
    }
}

/**
 * Strips secrets and direct PII from 12-month audit log metadata (DPDP Rules 6 & 8).
 */
function isSensitiveAuditKey(key: string): boolean {
    const lk = key.toLowerCase();
    return (
        lk.includes("secret") ||
        lk.includes("token") ||
        lk.includes("password") ||
        lk.includes("signature") ||
        lk.includes("email") ||
        lk.includes("phone") ||
        lk.includes("mobile") ||
        lk.includes("upi") ||
        lk.includes("accountnumber") ||
        lk.includes("account_number") ||
        lk.includes("bankaccount") ||
        lk.includes("ifsc") ||
        lk.includes("gstin") ||
        lk.includes("address") ||
        lk === "pan" ||
        lk === "licensekey" ||
        lk === "license_key" ||
        lk === "authorization" ||
        lk === "cookie"
    );
}

function sanitizeValue(value: unknown, depth: number): unknown {
    if (depth > 5) return "[truncated]";
    if (Array.isArray(value)) {
        return value.map((item) => sanitizeValue(item, depth + 1));
    }
    if (value && typeof value === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            if (isSensitiveAuditKey(k)) continue;
            out[k] = sanitizeValue(v, depth + 1);
        }
        return out;
    }
    return value;
}

function sanitizeMetadata(
    meta: Record<string, unknown> | undefined
): Record<string, unknown> {
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) return {};
    return sanitizeValue(meta, 0) as Record<string, unknown>;
}

/**
 * Records a security/RBAC/billing audit log entry in Supabase.
 * Fail-safe: never throws or blocks primary request execution.
 */
export async function recordAuditLog(params: {
    workspaceOwnerId: string;
    actorUserId?: string | null;
    actorRole?: string | null;
    action: string;
    resource?: string;
    status?: AuditStatus;
    req?: NextRequest;
    metadata?: Record<string, unknown>;
}): Promise<void> {
    try {
        const supabase = getSupabaseAdmin();
        if (!supabase) return;

        const role =
            params.actorRole && VALID_ACTOR_ROLES.has(params.actorRole)
                ? params.actorRole
                : "unknown";

        await supabase.from("saas_audit_logs").insert({
            workspace_owner_id: params.workspaceOwnerId,
            actor_user_id: params.actorUserId ?? null,
            actor_role: role,
            action: params.action.slice(0, 120),
            resource: (params.resource ?? "workspace").slice(0, 120),
            status: params.status ?? "allowed",
            ip_hash: hashClientIp(params.req),
            metadata: sanitizeMetadata(params.metadata),
        });
    } catch (err) {
        // Non-fatal: audit write errors must never break user flows.
        if (process.env.NODE_ENV !== "production") {
            console.warn("[billmint:audit] failed to record audit event:", err);
        }
    }
}

export async function listAuditLogsForWorkspace(
    workspaceOwnerId: string,
    limit: number = 25
): Promise<{ ok: true; logs: AuditLogEntry[]; unavailable?: boolean }> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return { ok: true, logs: [], unavailable: true };
    }

    const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 100);
    const { data, error } = await supabase
        .from("saas_audit_logs")
        .select(
            "id, workspace_owner_id, actor_user_id, actor_role, action, resource, status, metadata, created_at"
        )
        .eq("workspace_owner_id", workspaceOwnerId)
        .order("created_at", { ascending: false })
        .limit(safeLimit);

    if (error) {
        // Missing migration 0011 should degrade gracefully without breaking Admin Console.
        return { ok: true, logs: [], unavailable: true };
    }

    const logs: AuditLogEntry[] = ((data ?? []) as Array<Record<string, unknown>>).map(
        (row) => ({
            id: String(row.id ?? ""),
            workspaceOwnerId: String(row.workspace_owner_id ?? ""),
            actorUserId:
                typeof row.actor_user_id === "string" ? row.actor_user_id : null,
            actorRole: String(row.actor_role ?? "unknown"),
            action: String(row.action ?? ""),
            resource: String(row.resource ?? "workspace"),
            status: (row.status as AuditStatus) ?? "info",
            metadata:
                row.metadata && typeof row.metadata === "object"
                    ? (row.metadata as Record<string, unknown>)
                    : {},
            createdAt: String(row.created_at ?? ""),
        })
    );

    return { ok: true, logs };
}
