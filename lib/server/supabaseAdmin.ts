import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let cachedClient: SupabaseClient | null | undefined;

/**
 * Returns a server-only Supabase admin client using `SUPABASE_SERVICE_ROLE_KEY`.
 * Returns `null` when Supabase env vars are not configured so callers can
 * gracefully fall back in local development and CI.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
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
