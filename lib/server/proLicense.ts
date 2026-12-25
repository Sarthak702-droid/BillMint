import crypto from "node:crypto";

import {
    getHigherTierPlan,
    inferPlanFromKeyFormat,
    normalizeLicenseKey,
    normalizePlanId,
    type PlanTier,
    type ProPlanId,
    resolvePlanTier,
} from "@/lib/plans";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";

export type LicenseOwnerContext = {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
};

export type VerifyProLicenseOptions = {
    /**
     * When true and an authenticated user is provided, an unbound DB license
     * must be atomically persisted with that user's BetterAuth `user_id`.
     */
    bindIfUnbound?: boolean;
};

export type ProLicenseVerification = {
    valid: boolean;
    plan?: ProPlanId;
    tier?: PlanTier;
    source?: "env" | "db";
    boundToUser?: boolean;
    boundEmail?: string | null;
    conflict?: boolean;
    lookupError?: boolean;
    error?: string;
};

export type UserEntitlement = {
    plan: ProPlanId;
    tier: PlanTier;
    licenseKey: string | null;
    boundEmail: string | null;
    source: "db" | "none";
    lookupError?: boolean;
};

type DbLicenseRecord = {
    id: string;
    licenseKey: string;
    plan: ProPlanId;
    status: string;
    expiresAt: string | null;
    email: string | null;
    userId: string | null;
    userEmail: string | null;
    activatedAt: string | null;
};

type DbLookupResult =
    | { ok: true; record: DbLicenseRecord | null }
    | { ok: false; lookupError: true };

type BindResult =
    | { ok: true; record: DbLicenseRecord }
    | {
          ok: false;
          reason: "conflict_or_inactive" | "persistence_error";
      };

type CachedDbLookup = {
    record: DbLicenseRecord | null;
    expiresAt: number;
};

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 1_000;
const licenseCache = new Map<string, CachedDbLookup>();

function sha256(value: string): Buffer {
    return crypto.createHash("sha256").update(value, "utf8").digest();
}

function matchesConfiguredEnvList(
    configured: string | undefined,
    supplied: string
): boolean {
    if (!configured) return false;

    const suppliedHash = sha256(supplied);
    const keys = configured
        .split(",")
        .map((k) => normalizeLicenseKey(k))
        .filter(Boolean);

    return keys.some((key) =>
        crypto.timingSafeEqual(sha256(key), suppliedHash)
    );
}

function matchEnvLicensePlan(supplied: string): ProPlanId | null {
    if (matchesConfiguredEnvList(process.env.BILLMINT_AGENCY_KEYS, supplied)) {
        return "agency";
    }
    if (matchesConfiguredEnvList(process.env.BILLMINT_PRO_KEYS, supplied)) {
        return inferPlanFromKeyFormat(supplied) ?? "founding_lifetime";
    }
    return null;
}

function setCachedRecord(key: string, record: DbLicenseRecord | null): void {
    const now = Date.now();
    if (licenseCache.size >= MAX_CACHE_ENTRIES) {
        for (const [k, entry] of licenseCache) {
            if (entry.expiresAt <= now) licenseCache.delete(k);
        }
        if (licenseCache.size >= MAX_CACHE_ENTRIES) {
            const oldest = licenseCache.keys().next().value;
            if (oldest !== undefined) licenseCache.delete(oldest);
        }
    }
    licenseCache.set(key, { record, expiresAt: now + CACHE_TTL_MS });
}

export function invalidateLicenseCache(rawKey: string): void {
    licenseCache.delete(normalizeLicenseKey(rawKey));
}

function mapDbRow(row: Record<string, unknown>): DbLicenseRecord {
    const licenseKey =
        typeof row.license_key === "string"
            ? normalizeLicenseKey(row.license_key)
            : "";
    return {
        id: typeof row.id === "string" ? row.id : "",
        licenseKey,
        plan: normalizePlanId(
            typeof row.plan === "string" ? row.plan : "founding_lifetime"
        ),
        status: typeof row.status === "string" ? row.status : "revoked",
        expiresAt: typeof row.expires_at === "string" ? row.expires_at : null,
        email: typeof row.email === "string" ? row.email.trim().toLowerCase() : null,
        userId: typeof row.user_id === "string" ? row.user_id : null,
        userEmail:
            typeof row.user_email === "string"
                ? row.user_email.trim().toLowerCase()
                : null,
        activatedAt:
            typeof row.activated_at === "string" ? row.activated_at : null,
    };
}

function isMissingBindingColumnError(error: {
    code?: string;
    message?: string;
}): boolean {
    const msg = error.message ?? "";
    return (
        error.code === "42703" ||
        msg.includes("user_id") ||
        msg.includes("user_email")
    );
}

async function fetchDbLicenseByKey(
    supplied: string,
    bypassCache = false
): Promise<DbLookupResult> {
    if (!bypassCache) {
        const cached = licenseCache.get(supplied);
        if (cached && cached.expiresAt > Date.now()) {
            return { ok: true, record: cached.record };
        }
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) return { ok: true, record: null };

    let { data, error } = await supabase
        .from("pro_licenses")
        .select(
            "id, license_key, plan, status, expires_at, email, user_id, user_email, activated_at"
        )
        .eq("license_key", supplied)
        .maybeSingle();

    if (error && isMissingBindingColumnError(error)) {
        console.warn(
            "[billmint:pro-license] binding columns missing; apply migration 0002_user_license_binding.sql"
        );
        const legacy = await supabase
            .from("pro_licenses")
            .select("id, license_key, plan, status, expires_at, email, activated_at")
            .eq("license_key", supplied)
            .maybeSingle();
        data = legacy.data ? { ...legacy.data, user_id: null, user_email: null } : null;
        error = legacy.error;
    }

    if (error) {
        console.error("[billmint:pro-license] lookup failed:", error.message);
        return { ok: false, lookupError: true };
    }

    const record = data ? mapDbRow(data as Record<string, unknown>) : null;
    setCachedRecord(supplied, record);
    return { ok: true, record };
}

function isRecordActive(record: DbLicenseRecord): boolean {
    if (record.status !== "active") return false;
    if (record.expiresAt && new Date(record.expiresAt).getTime() <= Date.now()) {
        return false;
    }
    return true;
}

function normalizeEmail(email: string | null | undefined): string | null {
    if (typeof email !== "string") return null;
    const trimmed = email.trim().toLowerCase();
    return trimmed || null;
}

async function tryBindLicenseToOwner(
    record: DbLicenseRecord,
    owner: LicenseOwnerContext
): Promise<BindResult> {
    const supabase = getSupabaseAdmin();
    if (!supabase || !owner.userId || !record.id) {
        return { ok: false, reason: "persistence_error" };
    }

    const nowIso = new Date().toISOString();
    const ownerEmail = normalizeEmail(owner.email);

    const { data, error } = await supabase
        .from("pro_licenses")
        .update({
            user_id: owner.userId,
            user_email: ownerEmail,
            activated_at: record.activatedAt ?? nowIso,
            updated_at: nowIso,
        })
        .eq("id", record.id)
        .eq("status", "active")
        .is("user_id", null)
        .select(
            "id, license_key, plan, status, expires_at, email, user_id, user_email, activated_at"
        )
        .maybeSingle();

    invalidateLicenseCache(record.licenseKey);

    if (error) {
        if (isMissingBindingColumnError(error)) {
            console.error(
                "[billmint:pro-license] cannot bind license: apply migration 0002_user_license_binding.sql"
            );
        } else {
            console.error("[billmint:pro-license] user bind failed:", error.message);
        }
        return { ok: false, reason: "persistence_error" };
    }

    if (!data) {
        return { ok: false, reason: "conflict_or_inactive" };
    }

    const updated = mapDbRow(data as Record<string, unknown>);
    if (!isRecordActive(updated) || updated.userId !== owner.userId) {
        return { ok: false, reason: "conflict_or_inactive" };
    }

    setCachedRecord(record.licenseKey, updated);
    return { ok: true, record: updated };
}

/**
 * Validates a BillMint Pro/Agency license key on the server and optionally
 * binds an unbound DB license to the signed-in BetterAuth user.
 */
export async function verifyProLicenseKey(
    rawKey: string | null | undefined,
    owner?: LicenseOwnerContext,
    options?: VerifyProLicenseOptions
): Promise<ProLicenseVerification> {
    const supplied = rawKey ? normalizeLicenseKey(rawKey) : "";
    if (!supplied) return { valid: false };

    const envPlan = matchEnvLicensePlan(supplied);
    if (envPlan) {
        return {
            valid: true,
            plan: envPlan,
            tier: resolvePlanTier(envPlan),
            source: "env",
            boundToUser: Boolean(owner?.userId),
            boundEmail: normalizeEmail(owner?.email),
        };
    }

    const lookup = await fetchDbLicenseByKey(supplied);
    if (!lookup.ok) {
        return {
            valid: false,
            lookupError: true,
            error: "Unable to verify license key right now. Please try again shortly.",
        };
    }

    let record = lookup.record;
    if (!record || !isRecordActive(record)) {
        return {
            valid: false,
            error: "License key not found, revoked, or expired.",
        };
    }

    const ownerUserId = owner?.userId?.trim() || null;
    const ownerEmail = normalizeEmail(owner?.email);

    if (record.userId) {
        if (!ownerUserId || ownerUserId !== record.userId) {
            return {
                valid: false,
                conflict: true,
                error:
                    "This license key is already linked to a different BillMint account. Sign in with that account to use it.",
            };
        }

        return {
            valid: true,
            plan: record.plan,
            tier: resolvePlanTier(record.plan),
            source: "db",
            boundToUser: true,
            boundEmail: record.userEmail ?? ownerEmail,
        };
    }

    if (record.email) {
        if (!ownerUserId || !ownerEmail || owner?.emailVerified !== true) {
            return {
                valid: false,
                conflict: true,
                error:
                    "Sign in with the verified Google account that purchased this license key.",
            };
        }
        if (ownerEmail !== record.email) {
            return {
                valid: false,
                conflict: true,
                error: "This license key is reserved for a different email address.",
            };
        }
    }

    if (options?.bindIfUnbound && ownerUserId) {
        const bindResult = await tryBindLicenseToOwner(record, owner ?? {});
        if (bindResult.ok) {
            record = bindResult.record;
        } else if (bindResult.reason === "persistence_error") {
            return {
                valid: false,
                lookupError: true,
                error:
                    "Could not save account license binding right now. Please try again shortly.",
            };
        } else {
            const reloaded = await fetchDbLicenseByKey(supplied, true);
            if (!reloaded.ok) {
                return {
                    valid: false,
                    lookupError: true,
                    error:
                        "Unable to confirm license binding status right now. Please try again shortly.",
                };
            }
            if (!reloaded.record || !isRecordActive(reloaded.record)) {
                return {
                    valid: false,
                    error: "License key is no longer active.",
                };
            }
            if (reloaded.record.userId && reloaded.record.userId !== ownerUserId) {
                return {
                    valid: false,
                    conflict: true,
                    error:
                        "This license key was just claimed by another BillMint account.",
                };
            }
            if (reloaded.record.userId !== ownerUserId) {
                return {
                    valid: false,
                    lookupError: true,
                    error:
                        "Account license binding could not be completed. Please try again.",
                };
            }
            record = reloaded.record;
        }
    }

    return {
        valid: true,
        plan: record.plan,
        tier: resolvePlanTier(record.plan),
        source: "db",
        boundToUser: Boolean(record.userId && ownerUserId === record.userId),
        boundEmail: record.userEmail ?? record.email ?? null,
    };
}

/**
 * Resolves the highest active plan entitlement bound to a BetterAuth user.
 */
export async function getEntitlementForUser(
    userId: string | null | undefined,
    email?: string | null,
    emailVerified?: boolean | null
): Promise<UserEntitlement> {
    const empty: UserEntitlement = {
        plan: "free",
        tier: "free",
        licenseKey: null,
        boundEmail: null,
        source: "none",
    };

    const trimmedUserId = userId?.trim();
    if (!trimmedUserId) return empty;

    const supabase = getSupabaseAdmin();
    if (!supabase) return empty;

    const { data, error } = await supabase
        .from("pro_licenses")
        .select(
            "id, license_key, plan, status, expires_at, email, user_id, user_email, activated_at"
        )
        .eq("user_id", trimmedUserId)
        .eq("status", "active");

    if (error) {
        if (isMissingBindingColumnError(error)) {
            return empty;
        }
        console.error(
            "[billmint:pro-license] user entitlement query failed:",
            error.message
        );
        return { ...empty, lookupError: true };
    }

    const records = ((data ?? []) as Array<Record<string, unknown>>)
        .map(mapDbRow)
        .filter(isRecordActive);

    const normalizedEmail = normalizeEmail(email);
    if (records.length === 0 && normalizedEmail && emailVerified === true) {
        const escapedEmail = normalizedEmail.replace(/[%_\\]/g, "\\$&");
        const { data: emailRows, error: emailError } = await supabase
            .from("pro_licenses")
            .select(
                "id, license_key, plan, status, expires_at, email, user_id, user_email, activated_at"
            )
            .is("user_id", null)
            .eq("status", "active")
            .ilike("email", escapedEmail);

        if (emailError && !isMissingBindingColumnError(emailError)) {
            console.error(
                "[billmint:pro-license] email entitlement lookup failed:",
                emailError.message
            );
            return { ...empty, lookupError: true };
        }

        if (!emailError && emailRows?.length) {
            for (const raw of emailRows as Array<Record<string, unknown>>) {
                const candidate = mapDbRow(raw);
                if (
                    candidate.email === normalizedEmail &&
                    isRecordActive(candidate)
                ) {
                    const claimed = await tryBindLicenseToOwner(candidate, {
                        userId: trimmedUserId,
                        email: normalizedEmail,
                        emailVerified,
                    });
                    if (claimed.ok && isRecordActive(claimed.record)) {
                        records.push(claimed.record);
                    }
                }
            }
        }
    }

    if (records.length === 0) return empty;

    let best = records[0];
    for (let i = 1; i < records.length; i += 1) {
        const candidate = records[i];
        if (getHigherTierPlan(best.plan, candidate.plan) === candidate.plan) {
            if (
                resolvePlanTier(candidate.plan) !== resolvePlanTier(best.plan) ||
                candidate.plan !== best.plan
            ) {
                best = candidate;
            }
        }
    }

    return {
        plan: best.plan,
        tier: resolvePlanTier(best.plan),
        licenseKey: best.licenseKey || null,
        boundEmail: best.userEmail ?? best.email ?? normalizedEmail,
        source: "db",
    };
}
