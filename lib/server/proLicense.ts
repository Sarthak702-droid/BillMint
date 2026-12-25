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
import {
    computeSubscriptionLifecycle,
    type SubscriptionLifecycle,
    type SubscriptionState,
} from "@/lib/subscription";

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
    /**
     * When true, licenses in the 7-day post-expiry read-only grace window are
     * still recognized as valid for read/export operations.
     */
    allowGrace?: boolean;
};

export type ProLicenseVerification = {
    valid: boolean;
    plan?: ProPlanId;
    tier?: PlanTier;
    source?: "env" | "db";
    boundToUser?: boolean;
    boundEmail?: string | null;
    expiresAt?: string | null;
    gracePeriodEndsAt?: string | null;
    daysRemaining?: number | null;
    graceDaysRemaining?: number | null;
    isLifetime?: boolean;
    subscriptionState?: SubscriptionState;
    isReadOnlyGrace?: boolean;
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
    expiresAt: string | null;
    gracePeriodEndsAt: string | null;
    daysRemaining: number | null;
    graceDaysRemaining: number | null;
    isLifetime: boolean;
    subscriptionState: SubscriptionState;
    isReadOnlyGrace: boolean;
    expiredPlan?: ProPlanId | null;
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

function getRecordLifecycle(
    record: DbLicenseRecord,
    nowMs?: number
): SubscriptionLifecycle {
    return computeSubscriptionLifecycle(record.status, record.expiresAt, nowMs);
}

function isRecordActive(record: DbLicenseRecord, nowMs?: number): boolean {
    const lifecycle = getRecordLifecycle(record, nowMs);
    return lifecycle.allowsWriteAccess;
}

function isRecordReadable(record: DbLicenseRecord, nowMs?: number): boolean {
    const lifecycle = getRecordLifecycle(record, nowMs);
    return lifecycle.allowsReadAccess;
}

function compareLicenseExpiry(a: DbLicenseRecord, b: DbLicenseRecord): number {
    // Lifetime (null expiresAt) always wins.
    if (!a.expiresAt && !b.expiresAt) return 0;
    if (!a.expiresAt) return 1;
    if (!b.expiresAt) return -1;
    const msA = Date.parse(a.expiresAt);
    const msB = Date.parse(b.expiresAt);
    if (Number.isNaN(msA) && Number.isNaN(msB)) return 0;
    if (Number.isNaN(msA)) return -1;
    if (Number.isNaN(msB)) return 1;
    return msA - msB;
}

function pickBestLicense(
    records: DbLicenseRecord[],
    nowMs: number
): { record: DbLicenseRecord; lifecycle: SubscriptionLifecycle } {
    let best = records[0];
    let bestLifecycle = getRecordLifecycle(best, nowMs);

    for (let i = 1; i < records.length; i += 1) {
        const candidate = records[i];
        const candidateLifecycle = getRecordLifecycle(candidate, nowMs);

        // Prefer fully active (write-allowed) licenses over grace/expired ones.
        if (candidateLifecycle.allowsWriteAccess && !bestLifecycle.allowsWriteAccess) {
            best = candidate;
            bestLifecycle = candidateLifecycle;
            continue;
        }
        if (!candidateLifecycle.allowsWriteAccess && bestLifecycle.allowsWriteAccess) {
            continue;
        }

        const bestTier = resolvePlanTier(best.plan);
        const candidateTier = resolvePlanTier(candidate.plan);
        if (candidateTier !== bestTier) {
            if (getHigherTierPlan(best.plan, candidate.plan) === candidate.plan) {
                best = candidate;
                bestLifecycle = candidateLifecycle;
            }
            continue;
        }

        // Same tier: founding_lifetime wins over time-bound plans.
        if (
            candidate.plan === "founding_lifetime" &&
            best.plan !== "founding_lifetime"
        ) {
            best = candidate;
            bestLifecycle = candidateLifecycle;
            continue;
        }
        if (
            best.plan === "founding_lifetime" &&
            candidate.plan !== "founding_lifetime"
        ) {
            continue;
        }

        // Compare expiry across BOTH same-plan and different-plan candidates (e.g. pro_monthly vs pro_yearly).
        if (compareLicenseExpiry(candidate, best) > 0) {
            best = candidate;
            bestLifecycle = candidateLifecycle;
        }
    }

    return { record: best, lifecycle: bestLifecycle };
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

function lifecycleFields(lifecycle: SubscriptionLifecycle) {
    return {
        expiresAt: lifecycle.expiresAt,
        gracePeriodEndsAt: lifecycle.gracePeriodEndsAt,
        daysRemaining: lifecycle.daysRemaining,
        graceDaysRemaining: lifecycle.graceDaysRemaining,
        isLifetime: lifecycle.isLifetime,
        subscriptionState: lifecycle.state,
        isReadOnlyGrace: lifecycle.isReadOnlyGrace,
    };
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
        const life = computeSubscriptionLifecycle("active", null);
        return {
            valid: true,
            plan: envPlan,
            tier: resolvePlanTier(envPlan),
            source: "env",
            boundToUser: Boolean(owner?.userId),
            boundEmail: normalizeEmail(owner?.email),
            ...lifecycleFields(life),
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
    if (!record) {
        return {
            valid: false,
            error: "License key not found, revoked, or expired.",
        };
    }

    const initialLifecycle = getRecordLifecycle(record);
    const allowed = options?.allowGrace
        ? initialLifecycle.allowsReadAccess
        : initialLifecycle.allowsWriteAccess;

    if (!allowed) {
        return {
            valid: false,
            subscriptionState: initialLifecycle.state,
            expiresAt: initialLifecycle.expiresAt,
            gracePeriodEndsAt: initialLifecycle.gracePeriodEndsAt,
            error:
                initialLifecycle.state === "grace"
                    ? "Your subscription has expired and is in read-only grace mode. Please renew to resume."
                    : "License key not found, revoked, or expired.",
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
            ...lifecycleFields(initialLifecycle),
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

    if (options?.bindIfUnbound && ownerUserId && initialLifecycle.allowsWriteAccess) {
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

    const finalLifecycle = getRecordLifecycle(record);
    return {
        valid: true,
        plan: record.plan,
        tier: resolvePlanTier(record.plan),
        source: "db",
        boundToUser: Boolean(record.userId && ownerUserId === record.userId),
        boundEmail: record.userEmail ?? record.email ?? null,
        ...lifecycleFields(finalLifecycle),
    };
}

/**
 * Resolves the highest active (or 7-day read-only grace) plan entitlement
 * bound to a BetterAuth user. Correctly breaks ties by lifetime / latest expiry.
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
        expiresAt: null,
        gracePeriodEndsAt: null,
        daysRemaining: null,
        graceDaysRemaining: null,
        isLifetime: false,
        subscriptionState: "free",
        isReadOnlyGrace: false,
        expiredPlan: null,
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

    // Single consistent clock observation prevents grace-boundary races during selection.
    const nowMs = Date.now();
    const allOwned = ((data ?? []) as Array<Record<string, unknown>>).map(mapDbRow);
    const records = allOwned.filter((r) => isRecordReadable(r, nowMs));
    const hasWriteEligibleOwned = records.some((r) => isRecordActive(r, nowMs));

    const normalizedEmail = normalizeEmail(email);
    // Do not let an owned grace license block claiming a newly purchased active license by email.
    if (!hasWriteEligibleOwned && normalizedEmail && emailVerified === true) {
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
                    isRecordActive(candidate, nowMs)
                ) {
                    const claimed = await tryBindLicenseToOwner(candidate, {
                        userId: trimmedUserId,
                        email: normalizedEmail,
                        emailVerified,
                    });
                    if (claimed.ok && isRecordActive(claimed.record, nowMs)) {
                        records.push(claimed.record);
                    }
                }
            }
        }
    }

    if (records.length === 0) {
        // Surface the most recently expired paid license state so Admin sees the Zomato-style expired banner.
        if (allOwned.length > 0) {
            const latestExpired = [...allOwned].sort((a, b) =>
                compareLicenseExpiry(b, a)
            )[0];
            const expiredLife = getRecordLifecycle(latestExpired, nowMs);
            if (expiredLife.state === "expired") {
                return {
                    ...empty,
                    expiresAt: expiredLife.expiresAt,
                    gracePeriodEndsAt: expiredLife.gracePeriodEndsAt,
                    daysRemaining: 0,
                    graceDaysRemaining: 0,
                    subscriptionState: "expired",
                    expiredPlan: latestExpired.plan,
                };
            }
        }
        return empty;
    }

    const { record: best, lifecycle } = pickBestLicense(records, nowMs);

    return {
        plan: best.plan,
        tier: resolvePlanTier(best.plan),
        licenseKey: best.licenseKey || null,
        boundEmail: best.userEmail ?? best.email ?? normalizedEmail,
        source: "db",
        ...lifecycleFields(lifecycle),
    };
}
