import crypto from "node:crypto";

import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";

export type ProLicenseVerification = {
    valid: boolean;
    plan?: string;
    source?: "env" | "db";
};

type CachedLicense = {
    result: ProLicenseVerification;
    expiresAt: number;
};

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 1_000;
const licenseCache = new Map<string, CachedLicense>();

function matchesEnvProKey(supplied: string): boolean {
    const configured = process.env.BILLMINT_PRO_KEYS;
    if (!configured) return false;

    const suppliedBuf = Buffer.from(supplied, "utf8");
    const keys = configured
        .split(",")
        .map((k) => k.trim().toUpperCase())
        .filter(Boolean);

    return keys.some((key) => {
        const keyBuf = Buffer.from(key, "utf8");
        return (
            keyBuf.length === suppliedBuf.length &&
            crypto.timingSafeEqual(keyBuf, suppliedBuf)
        );
    });
}

function setCache(key: string, result: ProLicenseVerification): void {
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
    licenseCache.set(key, { result, expiresAt: now + CACHE_TTL_MS });
}

/**
 * Validates a BillMint Pro license key on the server.
 *
 * Checks `BILLMINT_PRO_KEYS` (constant-time) first, then queries Supabase
 * `pro_licenses` when configured (with a 60s bounded in-memory TTL cache).
 */
export async function verifyProLicenseKey(
    rawKey: string | null | undefined
): Promise<ProLicenseVerification> {
    const supplied = rawKey?.trim().toUpperCase();
    if (!supplied) return { valid: false };

    if (matchesEnvProKey(supplied)) {
        return { valid: true, plan: "founding_lifetime", source: "env" };
    }

    const cached = licenseCache.get(supplied);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.result;
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return { valid: false };
    }

    const { data, error } = await supabase
        .from("pro_licenses")
        .select("plan, status, expires_at")
        .eq("license_key", supplied)
        .maybeSingle();

    if (error) {
        console.error("[billmint:pro-license] lookup failed:", error.message);
        return { valid: false };
    }

    if (!data || data.status !== "active") {
        const result: ProLicenseVerification = { valid: false };
        setCache(supplied, result);
        return result;
    }

    if (data.expires_at && new Date(data.expires_at).getTime() <= Date.now()) {
        const result: ProLicenseVerification = { valid: false };
        setCache(supplied, result);
        return result;
    }

    const result: ProLicenseVerification = {
        valid: true,
        plan: typeof data.plan === "string" ? data.plan : "founding_lifetime",
        source: "db",
    };
    setCache(supplied, result);
    return result;
}
