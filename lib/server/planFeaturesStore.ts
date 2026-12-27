import {
    getPlanCapabilities,
    type PlanCapabilities,
    type PlanFeature,
    type PlanTier,
} from "@/lib/plans";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";

const VALID_TIERS = new Set<PlanTier>(["free", "pro", "agency"]);
const VALID_FEATURES = new Set<PlanFeature>([
    "remove_watermark",
    "payment_tracker",
    "ca_pack",
    "live_payment_links",
    "cloud_sync",
    "recurring_invoices",
    "auto_reminders",
    "multi_brand",
    "team_seats",
    "bulk_ca_pack",
    "priority_reminders",
]);

const CACHE_TTL_MS = 60_000;

type CachedCatalog = {
    catalog: Record<PlanTier, PlanCapabilities>;
    expiresAt: number;
};

let cachedCatalog: CachedCatalog | null = null;
let inflightLoad: Promise<Record<PlanTier, PlanCapabilities>> | null = null;

function buildFallbackCatalog(): Record<PlanTier, PlanCapabilities> {
    return {
        free: getPlanCapabilities("free"),
        pro: getPlanCapabilities("pro"),
        agency: getPlanCapabilities("agency"),
    };
}

function isMissingPlanFeaturesTableError(
    error: { code?: string; message?: string } | null | undefined
): boolean {
    if (!error) return false;
    const msg = error.message ?? "";
    return (
        error.code === "42P01" ||
        error.code === "PGRST205" ||
        msg.includes("plan_features")
    );
}

async function loadCatalogFromDb(): Promise<Record<PlanTier, PlanCapabilities>> {
    const fallback = buildFallbackCatalog();
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return fallback;
    }

    const { data, error } = await supabase
        .from("plan_features")
        .select("plan_tier, feature_key, enabled");

    if (error || !data || data.length === 0) {
        if (error && !isMissingPlanFeaturesTableError(error)) {
            console.warn(
                "[billmint:plan-features] failed to load DB catalog, using defaults:",
                error.message
            );
        }
        // Cache fallback briefly so outages don't hammer Supabase per request.
        cachedCatalog = {
            catalog: fallback,
            expiresAt: Date.now() + 15_000,
        };
        return fallback;
    }

    for (const raw of data as Array<Record<string, unknown>>) {
        const tier = String(raw.plan_tier ?? "") as PlanTier;
        const feature = String(raw.feature_key ?? "") as PlanFeature;
        if (!VALID_TIERS.has(tier) || !VALID_FEATURES.has(feature)) continue;
        fallback[tier][feature] = Boolean(raw.enabled);
    }

    cachedCatalog = {
        catalog: fallback,
        expiresAt: Date.now() + CACHE_TTL_MS,
    };
    return fallback;
}

/**
 * Reads plan feature flags from `public.plan_features` with a 60s in-memory cache
 * and automatic fallback to hardcoded defaults (`getPlanCapabilities`).
 */
export async function getPlanCapabilitiesFromDb(
    tier: PlanTier
): Promise<PlanCapabilities> {
    if (cachedCatalog && cachedCatalog.expiresAt > Date.now()) {
        return { ...cachedCatalog.catalog[tier] };
    }

    if (!inflightLoad) {
        inflightLoad = loadCatalogFromDb().finally(() => {
            inflightLoad = null;
        });
    }

    const catalog = await inflightLoad;
    return { ...catalog[tier] };
}

export function invalidatePlanFeaturesCache(): void {
    cachedCatalog = null;
}
