import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let cachedClient: SupabaseClient | null | undefined;

/**
 * Returns a server-only Supabase admin client using `SUPABASE_SERVICE_ROLE_KEY`.
 * Throws immediately if ever imported/executed in a browser runtime so the
 * service-role key can never be exposed client-side (DPDP Rule 6).
 * Returns `null` when Supabase env vars are not configured so callers can
 * gracefully fall back in local development and CI.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
    if (typeof window !== "undefined") {
        throw new Error(
            "[billmint:security] getSupabaseAdmin() must never run in the browser."
        );
    }
    if (cachedClient !== undefined) return cachedClient;

    const url = process.env.SUPABASE_URL?.trim();
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

    if (!url || !serviceRoleKey) {
        cachedClient = null;
        return null;
    }

    cachedClient = createClient(url, serviceRoleKey, {
        auth: {
            persistSession: false,
            autoRefreshToken: false,
        },
    });
    return cachedClient;
}
