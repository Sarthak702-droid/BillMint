import crypto from "node:crypto";

import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";

const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9._:-]{8,128}$/;
const STALE_PROCESSING_MS = 2 * 60_000; // 2 minutes
const DEFAULT_TTL_MS = 24 * 60 * 60_000; // 24 hours
const MAX_MEMORY_ENTRIES = 5_000;

type MemoryEntry = {
    requestHash: string;
    status: "processing" | "completed";
    lockToken: string | null;
    responseStatus: number | null;
    responseBody: unknown;
    expiresAt: number;
    updatedAt: number;
};

const memoryStore = new Map<string, MemoryEntry>();

export type IdempotencyScope = {
    scope: string;
    actorKey: string;
    idempotencyKey: string;
    requestHash: string;
    ttlMs?: number;
};

export type IdempotencyAcquireResult =
    | { state: "acquired"; storage: "db" | "memory"; lockToken: string }
    | {
          state: "replay";
          storage: "db" | "memory";
          status: number;
          body: unknown;
      }
    | { state: "conflict"; error: string }
    | { state: "in_progress"; retryAfterSeconds: number; error: string }
    | { state: "unavailable"; error: string };

export function normalizeIdempotencyKey(
    raw: string | null | undefined
): string | null {
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!IDEMPOTENCY_KEY_REGEX.test(trimmed)) return null;
    return trimmed;
}

function canonicalizeValue(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(canonicalizeValue);
    }
    if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        const sorted: Record<string, unknown> = {};
        for (const key of Object.keys(record).sort()) {
            const val = record[key];
            if (val !== undefined) {
                sorted[key] = canonicalizeValue(val);
            }
        }
        return sorted;
    }
    return value;
}

export function hashIdempotencyPayload(payload: unknown): string {
    const serialized = JSON.stringify(canonicalizeValue(payload));
    return crypto.createHash("sha256").update(serialized, "utf8").digest("hex");
}

function memoryKey(opts: Pick<IdempotencyScope, "scope" | "actorKey" | "idempotencyKey">): string {
    return `${opts.scope}::${opts.actorKey}::${opts.idempotencyKey}`;
}

function evictMemoryIfNeeded(now: number): void {
    if (memoryStore.size < MAX_MEMORY_ENTRIES) return;
    for (const [k, entry] of memoryStore) {
        if (entry.expiresAt <= now) memoryStore.delete(k);
    }
    if (memoryStore.size >= MAX_MEMORY_ENTRIES) {
        const oldest = memoryStore.keys().next().value;
        if (oldest !== undefined) memoryStore.delete(oldest);
    }
}

function isMissingIdempotencyTableError(error: {
    code?: string;
    message?: string;
}): boolean {
    if (error.code === "23505") return false;
    return error.code === "42P01" || error.code === "PGRST205";
}

function newLockToken(): string {
    return crypto.randomBytes(12).toString("hex");
}

function acquireInMemory(opts: IdempotencyScope): IdempotencyAcquireResult {
    const now = Date.now();
    const key = memoryKey(opts);
    const existing = memoryStore.get(key);

    if (existing && existing.expiresAt > now) {
        if (existing.requestHash !== opts.requestHash) {
            return {
                state: "conflict",
                error: "This Idempotency-Key was already used with a different request payload.",
            };
        }
        if (existing.status === "completed") {
            return {
                state: "replay",
                storage: "memory",
                status: existing.responseStatus ?? 200,
                body: existing.responseBody,
            };
        }
        if (now - existing.updatedAt < STALE_PROCESSING_MS) {
            return {
                state: "in_progress",
                retryAfterSeconds: 2,
                error: "A request with this Idempotency-Key is already in progress.",
            };
        }
    }

    evictMemoryIfNeeded(now);
    const token = newLockToken();
    memoryStore.set(key, {
        requestHash: opts.requestHash,
        status: "processing",
        lockToken: token,
        responseStatus: null,
        responseBody: null,
        expiresAt: now + (opts.ttlMs ?? DEFAULT_TTL_MS),
        updatedAt: now,
    });
    return { state: "acquired", storage: "memory", lockToken: token };
}

/**
 * Atomically acquires an idempotency lock with a fencing token so a stale
 * caller cannot overwrite or release a lock taken over by a newer worker.
 */
export async function acquireIdempotencyLock(
    opts: IdempotencyScope,
    options?: { allowMemoryFallback?: boolean }
): Promise<IdempotencyAcquireResult> {
    const allowMemoryFallback = options?.allowMemoryFallback ?? false;
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return allowMemoryFallback
            ? acquireInMemory(opts)
            : {
                  state: "unavailable",
                  error: "Payment database is not configured on this server.",
              };
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + (opts.ttlMs ?? DEFAULT_TTL_MS)).toISOString();
    const token = newLockToken();

    const { error: insertError } = await supabase.from("idempotency_keys").insert({
        scope: opts.scope,
        actor_key: opts.actorKey,
        idempotency_key: opts.idempotencyKey,
        request_hash: opts.requestHash,
        status: "processing",
        response_body: { __lockToken: token },
        expires_at: expiresIso,
        created_at: nowIso,
        updated_at: nowIso,
    });

    if (!insertError) {
        return { state: "acquired", storage: "db", lockToken: token };
    }

    if (insertError.code !== "23505") {
        if (isMissingIdempotencyTableError(insertError)) {
            if (allowMemoryFallback) {
                return acquireInMemory(opts);
            }
            return {
                state: "unavailable",
                error: "Payment idempotency schema is missing. Apply migration 0005_payments_and_idempotency.sql.",
            };
        }
        console.error("[billmint:idempotency] insert failed:", insertError.message);
        return {
            state: "unavailable",
            error: "Could not reserve idempotency lock right now.",
        };
    }

    const { data: existing, error: selectError } = await supabase
        .from("idempotency_keys")
        .select("id, request_hash, status, response_status, response_body, expires_at, updated_at")
        .eq("scope", opts.scope)
        .eq("actor_key", opts.actorKey)
        .eq("idempotency_key", opts.idempotencyKey)
        .maybeSingle();

    if (selectError || !existing) {
        return {
            state: "in_progress",
            retryAfterSeconds: 2,
            error: "Request with this Idempotency-Key is currently being processed.",
        };
    }

    const expiresAtMs = existing.expires_at ? new Date(existing.expires_at).getTime() : 0;
    const updatedAtMs = existing.updated_at ? new Date(existing.updated_at).getTime() : 0;

    if (expiresAtMs > 0 && expiresAtMs <= nowMs) {
        const nextToken = newLockToken();
        const { data: resetRow } = await supabase
            .from("idempotency_keys")
            .update({
                request_hash: opts.requestHash,
                status: "processing",
                response_status: null,
                response_body: { __lockToken: nextToken },
                expires_at: expiresIso,
                updated_at: nowIso,
            })
            .eq("id", existing.id)
            .eq("updated_at", existing.updated_at)
            .select("id")
            .maybeSingle();

        if (resetRow) return { state: "acquired", storage: "db", lockToken: nextToken };
        return {
            state: "in_progress",
            retryAfterSeconds: 2,
            error: "Request with this Idempotency-Key is currently being processed.",
        };
    }

    if (existing.request_hash !== opts.requestHash) {
        return {
            state: "conflict",
            error: "This Idempotency-Key was already used with a different request payload.",
        };
    }

    if (existing.status === "completed") {
        return {
            state: "replay",
            storage: "db",
            status: Number(existing.response_status ?? 200),
            body: existing.response_body,
        };
    }

    if (updatedAtMs > 0 && nowMs - updatedAtMs >= STALE_PROCESSING_MS) {
        const nextToken = newLockToken();
        const { data: takeoverRow } = await supabase
            .from("idempotency_keys")
            .update({
                response_body: { __lockToken: nextToken },
                updated_at: nowIso,
            })
            .eq("id", existing.id)
            .eq("status", "processing")
            .eq("updated_at", existing.updated_at)
            .select("id")
            .maybeSingle();

        if (takeoverRow) return { state: "acquired", storage: "db", lockToken: nextToken };
    }

    return {
        state: "in_progress",
        retryAfterSeconds: 2,
        error: "A request with this Idempotency-Key is already in progress. Please retry in a moment.",
    };
}

export async function completeIdempotencyLock(
    opts: IdempotencyScope,
    status: number,
    body: unknown,
    storage: "db" | "memory",
    lockToken: string
): Promise<void> {
    if (storage === "memory") {
        const key = memoryKey(opts);
        const existing = memoryStore.get(key);
        if (!existing || existing.status !== "processing" || existing.lockToken !== lockToken) {
            return;
        }
        const now = Date.now();
        memoryStore.set(key, {
            requestHash: opts.requestHash,
            status: "completed",
            lockToken: null,
            responseStatus: status,
            responseBody: body,
            expiresAt: now + (opts.ttlMs ?? DEFAULT_TTL_MS),
            updatedAt: now,
        });
        return;
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) return;

    const { error } = await supabase
        .from("idempotency_keys")
        .update({
            status: "completed",
            response_status: status,
            response_body: body,
            updated_at: new Date().toISOString(),
        })
        .eq("scope", opts.scope)
        .eq("actor_key", opts.actorKey)
        .eq("idempotency_key", opts.idempotencyKey)
        .eq("status", "processing")
        .eq("response_body->>__lockToken", lockToken);

    if (error) {
        console.error("[billmint:idempotency] complete failed:", error.message);
    }
}

export async function releaseIdempotencyLock(
    opts: IdempotencyScope,
    storage: "db" | "memory",
    lockToken: string
): Promise<void> {
    if (storage === "memory") {
        const key = memoryKey(opts);
        const existing = memoryStore.get(key);
        if (existing && existing.status === "processing" && existing.lockToken === lockToken) {
            memoryStore.delete(key);
        }
        return;
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) return;

    await supabase
        .from("idempotency_keys")
        .delete()
        .eq("scope", opts.scope)
        .eq("actor_key", opts.actorKey)
        .eq("idempotency_key", opts.idempotencyKey)
        .eq("status", "processing")
        .eq("response_body->>__lockToken", lockToken);
}
