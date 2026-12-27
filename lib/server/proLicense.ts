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
    GRACE_PERIOD_DAYS,
    computeSubscriptionLifecycle,
    type CancellationMode,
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
    cancelAtPeriodEnd?: boolean;
    cancelledAt?: string | null;
    cancelReason?: string | null;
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
    cancelAtPeriodEnd: boolean;
    cancelledAt: string | null;
    cancelReason: string | null;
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
    cancelAtPeriodEnd: boolean;
    cancelledAt: string | null;
    cancelReason: string | null;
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

const SELECT_WITH_CANCEL =
    "id, license_key, plan, status, expires_at, email, user_id, user_email, activated_at, cancel_at_period_end, cancelled_at, cancel_reason";
const SELECT_WITH_BINDING =
    "id, license_key, plan, status, expires_at, email, user_id, user_email, activated_at";
const SELECT_LEGACY =
    "id, license_key, plan, status, expires_at, email, activated_at";

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 1_000;
const licenseCache = new Map<string, CachedDbLookup>();
const licenseCacheGeneration = new Map<string, number>();
let cacheFloorGeneration = 0;
let cacheGenerationSeq = 0;

function getCacheGeneration(normalizedKey: string): number {
    return licenseCacheGeneration.get(normalizedKey) ?? cacheFloorGeneration;
}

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

function setCachedRecord(
    key: string,
    record: DbLicenseRecord | null,
    expectedGeneration: number
): void {
    // Discard stale lookup results that started before a cache invalidation.
    if (getCacheGeneration(key) !== expectedGeneration) return;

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
    const key = normalizeLicenseKey(rawKey);
    if (!key) return;
    const nextGen = ++cacheGenerationSeq;
    if (licenseCacheGeneration.size >= MAX_CACHE_ENTRIES * 2) {
        cacheFloorGeneration = nextGen;
        licenseCacheGeneration.clear();
    }
    licenseCacheGeneration.set(key, nextGen);
    licenseCache.delete(key);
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
        cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
        cancelledAt:
            typeof row.cancelled_at === "string" ? row.cancelled_at : null,
        cancelReason:
            typeof row.cancel_reason === "string" ? row.cancel_reason : null,
    };
}

function isMissingBindingColumnError(error: {
    code?: string;
    message?: string;
}): boolean {
    const isUndefinedCol =
        error.code === "42703" || error.code === "PGRST204";
    if (!isUndefinedCol) return false;
    const msg = error.message ?? "";
    return msg.includes("user_id") || msg.includes("user_email");
}

function isMissingCancellationColumnError(error: {
    code?: string;
    message?: string;
}): boolean {
    const isUndefinedCol =
        error.code === "42703" || error.code === "PGRST204";
    if (!isUndefinedCol) return false;
    const msg = error.message ?? "";
    return (
        msg.includes("cancel_at_period_end") ||
        msg.includes("cancelled_at") ||
        msg.includes("cancel_reason")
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

    const lookupGen = getCacheGeneration(supplied);

    let { data, error } = await supabase
        .from("pro_licenses")
        .select(SELECT_WITH_CANCEL)
        .eq("license_key", supplied)
        .maybeSingle();

    if (error && isMissingCancellationColumnError(error)) {
        const withoutCancel = await supabase
            .from("pro_licenses")
            .select(SELECT_WITH_BINDING)
            .eq("license_key", supplied)
            .maybeSingle();
        data = withoutCancel.data
            ? {
                  ...withoutCancel.data,
                  cancel_at_period_end: false,
                  cancelled_at: null,
                  cancel_reason: null,
              }
            : null;
        error = withoutCancel.error;
    }

    if (error && isMissingBindingColumnError(error)) {
        console.warn(
            "[billmint:pro-license] binding columns missing; apply migration 0002_user_license_binding.sql"
        );
        const legacy = await supabase
            .from("pro_licenses")
            .select(SELECT_LEGACY)
            .eq("license_key", supplied)
            .maybeSingle();
        data = legacy.data
            ? {
                  ...legacy.data,
                  user_id: null,
                  user_email: null,
                  cancel_at_period_end: false,
                  cancelled_at: null,
                  cancel_reason: null,
              }
            : null;
        error = legacy.error;
    }

    if (error) {
        console.error("[billmint:pro-license] lookup failed:", error.message);
        return { ok: false, lookupError: true };
    }

    // If invalidated while in-flight, discard and refetch once so callers never see stale state.
    if (getCacheGeneration(supplied) !== lookupGen) {
        if (!bypassCache) {
            return fetchDbLicenseByKey(supplied, true);
        }
        return { ok: true, record: null };
    }

    const record = data ? mapDbRow(data as Record<string, unknown>) : null;
    setCachedRecord(supplied, record, lookupGen);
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
        const expiryDiff = compareLicenseExpiry(candidate, best);
        if (expiryDiff > 0) {
            best = candidate;
            bestLifecycle = candidateLifecycle;
        } else if (expiryDiff === 0 && !candidate.cancelAtPeriodEnd && best.cancelAtPeriodEnd) {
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
    const cacheGenBeforeBind = getCacheGeneration(record.licenseKey);

    let { data, error } = await supabase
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
        .select(SELECT_WITH_CANCEL)
        .maybeSingle();

    if (error && isMissingCancellationColumnError(error)) {
        const fallback = await supabase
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
            .select(SELECT_WITH_BINDING)
            .maybeSingle();
        data = fallback.data
            ? {
                  ...fallback.data,
                  cancel_at_period_end: false,
                  cancelled_at: null,
                  cancel_reason: null,
              }
            : null;
        error = fallback.error;
    }

    const invalidatedDuringBind =
        getCacheGeneration(record.licenseKey) !== cacheGenBeforeBind;
    invalidateLicenseCache(record.licenseKey);
    const cacheGenAfterBind = getCacheGeneration(record.licenseKey);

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

    if (!invalidatedDuringBind) {
        setCachedRecord(record.licenseKey, updated, cacheGenAfterBind);
    }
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

function cancellationFields(record: DbLicenseRecord) {
    return {
        cancelAtPeriodEnd: record.cancelAtPeriodEnd,
        cancelledAt: record.cancelledAt,
        cancelReason: record.cancelReason,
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
            cancelAtPeriodEnd: false,
            cancelledAt: null,
            cancelReason: null,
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
            cancelAtPeriodEnd: record.cancelAtPeriodEnd,
            cancelledAt: record.cancelledAt,
            cancelReason: record.cancelReason,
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
            ...cancellationFields(record),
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
        ...cancellationFields(record),
        ...lifecycleFields(finalLifecycle),
    };
}

async function fetchOwnedActiveLicenseRows(userId: string): Promise<
    | { ok: true; rows: DbLicenseRecord[]; cancellationColumnsAvailable: boolean }
    | { ok: false; error: { code?: string; message?: string } }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return { ok: true, rows: [], cancellationColumnsAvailable: true };
    }

    const primary = await supabase
        .from("pro_licenses")
        .select(SELECT_WITH_CANCEL)
        .eq("user_id", userId)
        .eq("status", "active");

    if (!primary.error) {
        return {
            ok: true,
            rows: ((primary.data ?? []) as Array<Record<string, unknown>>).map(mapDbRow),
            cancellationColumnsAvailable: true,
        };
    }

    if (isMissingCancellationColumnError(primary.error)) {
        const fallback = await supabase
            .from("pro_licenses")
            .select(SELECT_WITH_BINDING)
            .eq("user_id", userId)
            .eq("status", "active");
        if (fallback.error) {
            return { ok: false, error: fallback.error };
        }
        return {
            ok: true,
            rows: ((fallback.data ?? []) as Array<Record<string, unknown>>).map((row) =>
                mapDbRow({
                    ...row,
                    cancel_at_period_end: false,
                    cancelled_at: null,
                    cancel_reason: null,
                })
            ),
            cancellationColumnsAvailable: false,
        };
    }

    return { ok: false, error: primary.error };
}

type EmailReservedLookupResult =
    | { ok: true; rows: DbLicenseRecord[] }
    | { ok: false; error: { message?: string; code?: string } };

async function fetchUnboundEmailReservedLicenses(
    email: string,
    cancellationColumnsAvailable: boolean
): Promise<EmailReservedLookupResult> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return { ok: false, error: { message: "Database client unavailable" } };
    }

    const escapedEmail = email.replace(/[%_\\]/g, "\\$&");
    const selectCols = cancellationColumnsAvailable
        ? SELECT_WITH_CANCEL
        : SELECT_WITH_BINDING;
    const { data, error } = await supabase
        .from("pro_licenses")
        .select(selectCols)
        .is("user_id", null)
        .eq("status", "active")
        .ilike("email", escapedEmail);

    if (error) {
        return { ok: false, error };
    }
    if (!data?.length) {
        return { ok: true, rows: [] };
    }

    return {
        ok: true,
        rows: (data as unknown as Array<Record<string, unknown>>)
            .map(mapDbRow)
            .filter((r) => r.email === email),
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
        cancelAtPeriodEnd: false,
        cancelledAt: null,
        cancelReason: null,
        expiredPlan: null,
    };

    const trimmedUserId = userId?.trim();
    if (!trimmedUserId) return empty;

    const supabase = getSupabaseAdmin();
    if (!supabase) return empty;

    const ownedLookup = await fetchOwnedActiveLicenseRows(trimmedUserId);
    if (!ownedLookup.ok) {
        if (isMissingBindingColumnError(ownedLookup.error)) {
            return empty;
        }
        console.error(
            "[billmint:pro-license] user entitlement query failed:",
            ownedLookup.error.message
        );
        return { ...empty, lookupError: true };
    }

    // Single consistent clock observation prevents grace-boundary races during selection.
    const nowMs = Date.now();
    const allOwned = ownedLookup.rows;
    const records = allOwned.filter((r) => isRecordReadable(r, nowMs));
    const hasWriteEligibleOwned = records.some((r) => isRecordActive(r, nowMs));

    const normalizedEmail = normalizeEmail(email);
    // Do not let an owned grace license block claiming a newly purchased active license by email.
    if (!hasWriteEligibleOwned && normalizedEmail && emailVerified === true) {
        const emailLookup = await fetchUnboundEmailReservedLicenses(
            normalizedEmail,
            ownedLookup.cancellationColumnsAvailable
        );
        if (!emailLookup.ok) {
            console.error(
                "[billmint:pro-license] unbound email license lookup failed:",
                emailLookup.error.message
            );
        } else {
            for (const candidate of emailLookup.rows) {
                if (isRecordActive(candidate, nowMs)) {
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
        ...cancellationFields(best),
        ...lifecycleFields(lifecycle),
    };
}

export type CancelSubscriptionOutcome =
    | {
          ok: true;
          alreadyCancelled: boolean;
          mode: CancellationMode;
          plan: ProPlanId;
          tier: PlanTier;
          affectedCount: number;
          expiresAt: string | null;
          cancelAtPeriodEnd: boolean;
          cancelledAt: string | null;
      }
    | { ok: false; status: number; error: string };

/**
 * Cancels the authenticated owner's active subscription across ALL of their
 * active/grace DB licenses (and verified email-reserved unbound licenses) so
 * stacked or unclaimed rows can never silently restore access after cancellation.
 */
export async function cancelSubscriptionForUser(params: {
    userId: string;
    userEmail?: string | null;
    emailVerified?: boolean | null;
    mode: CancellationMode;
    reason?: string | null;
}): Promise<CancelSubscriptionOutcome> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            status: 503,
            error: "Subscription database is not configured on this server.",
        };
    }

    const { data, error } = await supabase.rpc("cancel_user_subscription", {
        p_user_id: params.userId,
        p_user_email: normalizeEmail(params.userEmail),
        p_email_verified: params.emailVerified === true,
        p_mode: params.mode,
        p_reason: params.reason?.trim().slice(0, 300) || null,
        p_grace_days: GRACE_PERIOD_DAYS,
    });

    if (error) {
        if (error.code === "PGRST202" || error.code === "42883") {
            return {
                ok: false,
                status: 503,
                error: "Subscription cancellation schema is missing. Apply migration 0012_subscription_cancellation.sql.",
            };
        }
        console.error(
            "[billmint:pro-license] cancel_user_subscription rpc failed:",
            error.message
        );
        return {
            ok: false,
            status: 500,
            error: "Could not cancel your subscription right now.",
        };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== "object") {
        return {
            ok: false,
            status: 500,
            error: "Unexpected cancellation response from database.",
        };
    }

    const r = row as {
        result_status?: string;
        already_changed?: boolean;
        plan?: string | null;
        expires_at?: string | null;
        cancelled_at?: string | null;
        affected_count?: number;
        affected_keys?: string[] | null;
    };

    if (r.result_status === "not_found") {
        return {
            ok: false,
            status: 404,
            error: "No active subscription found to cancel.",
        };
    }
    if (r.result_status === "lifetime_blocked") {
        return {
            ok: false,
            status: 400,
            error: "Founding Lifetime is a one-time license with no recurring billing period to cancel at period end.",
        };
    }
    if (r.result_status === "grace_blocked") {
        return {
            ok: false,
            status: 400,
            error: "Your billing period has already ended. Choose immediate cancellation to end grace access now.",
        };
    }
    if (r.result_status !== "ok") {
        return {
            ok: false,
            status: 400,
            error: "Invalid cancellation request.",
        };
    }

    for (const key of r.affected_keys ?? []) {
        if (key) invalidateLicenseCache(key);
    }

    const resolvedPlan = normalizePlanId(r.plan ?? "free");
    return {
        ok: true,
        alreadyCancelled: Boolean(r.already_changed),
        mode: params.mode,
        plan: resolvedPlan,
        tier: resolvePlanTier(resolvedPlan),
        affectedCount: typeof r.affected_count === "number" ? r.affected_count : 0,
        expiresAt: params.mode === "immediate" ? null : (r.expires_at ?? null),
        cancelAtPeriodEnd: params.mode === "period_end",
        cancelledAt: r.cancelled_at ?? new Date().toISOString(),
    };
}

export type ResumeSubscriptionOutcome =
    | {
          ok: true;
          alreadyActive: boolean;
          plan: ProPlanId;
          tier: PlanTier;
          affectedCount: number;
          expiresAt: string | null;
      }
    | { ok: false; status: number; error: string };

/**
 * Atomically reverses a pending period-end cancellation across all active owned
 * and verified email-reserved licenses for an owner.
 */
export async function resumeSubscriptionForUser(params: {
    userId: string;
    userEmail?: string | null;
    emailVerified?: boolean | null;
}): Promise<ResumeSubscriptionOutcome> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            status: 503,
            error: "Subscription database is not configured on this server.",
        };
    }

    const { data, error } = await supabase.rpc("resume_user_subscription", {
        p_user_id: params.userId,
        p_user_email: normalizeEmail(params.userEmail),
        p_email_verified: params.emailVerified === true,
    });

    if (error) {
        if (error.code === "PGRST202" || error.code === "42883") {
            return {
                ok: false,
                status: 503,
                error: "Subscription cancellation schema is missing. Apply migration 0012_subscription_cancellation.sql.",
            };
        }
        console.error(
            "[billmint:pro-license] resume_user_subscription rpc failed:",
            error.message
        );
        return {
            ok: false,
            status: 500,
            error: "Could not resume your subscription right now.",
        };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== "object") {
        return {
            ok: false,
            status: 500,
            error: "Unexpected resume response from database.",
        };
    }

    const r = row as {
        result_status?: string;
        already_changed?: boolean;
        plan?: string | null;
        expires_at?: string | null;
        affected_count?: number;
        affected_keys?: string[] | null;
    };

    if (r.result_status === "not_found") {
        return {
            ok: false,
            status: 404,
            error: "No active subscription found to resume. You can start a new plan anytime from Pricing.",
        };
    }
    if (r.result_status !== "ok") {
        return {
            ok: false,
            status: 500,
            error: "Could not resume your subscription right now.",
        };
    }

    for (const key of r.affected_keys ?? []) {
        if (key) invalidateLicenseCache(key);
    }

    const resolvedPlan = normalizePlanId(r.plan ?? "free");
    return {
        ok: true,
        alreadyActive: Boolean(r.already_changed),
        plan: resolvedPlan,
        tier: resolvePlanTier(resolvedPlan),
        affectedCount: typeof r.affected_count === "number" ? r.affected_count : 0,
        expiresAt: r.expires_at ?? null,
    };
}
