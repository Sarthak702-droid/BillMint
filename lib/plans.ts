export type PlanTier = "free" | "pro" | "agency";

export type ProPlanId =
  | "free"
  | "pro_monthly"
  | "pro_yearly"
  | "agency"
  | "founding_lifetime";

export type PlanFeature =
  | "remove_watermark"
  | "payment_tracker"
  | "ca_pack"
  | "live_payment_links"
  | "cloud_sync"
  | "recurring_invoices"
  | "auto_reminders"
  | "multi_brand"
  | "team_seats"
  | "bulk_ca_pack"
  | "priority_reminders";

export type PlanCapabilities = Record<PlanFeature, boolean>;

/** Conversion-ladder limits (non-destructive soft hooks on Free). */
export const FREE_ACCOUNT_INVOICE_SYNC_LIMIT = 10;
export const DEFAULT_FOUNDING_LIFETIME_CAP = 100;

export const PRO_KEY_REGEX = /^BM-PRO-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
export const AGENCY_KEY_REGEX = /^BM-AGY-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
export const LICENSE_KEY_REGEX = /^BM-(?:PRO|AGY)-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

const TIER_RANK: Record<PlanTier, number> = {
  free: 0,
  pro: 1,
  agency: 2,
};

const VALID_PLANS = new Set<ProPlanId>([
  "free",
  "pro_monthly",
  "pro_yearly",
  "agency",
  "founding_lifetime",
]);

export function normalizeLicenseKey(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidLicenseKeyFormat(raw: string): boolean {
  return LICENSE_KEY_REGEX.test(normalizeLicenseKey(raw));
}

export function normalizePlanId(plan: string | null | undefined): ProPlanId {
  if (typeof plan !== "string") return "free";
  const normalized = plan.trim().toLowerCase() as ProPlanId;
  return VALID_PLANS.has(normalized) ? normalized : "free";
}

export function inferPlanFromKeyFormat(rawKey: string): ProPlanId | null {
  const normalized = normalizeLicenseKey(rawKey);
  if (AGENCY_KEY_REGEX.test(normalized)) return "agency";
  if (PRO_KEY_REGEX.test(normalized)) return "founding_lifetime";
  return null;
}

export function resolvePlanTier(plan: string | null | undefined): PlanTier {
  const normalized = normalizePlanId(plan);
  if (normalized === "agency") return "agency";
  if (
    normalized === "pro_monthly" ||
    normalized === "pro_yearly" ||
    normalized === "founding_lifetime"
  ) {
    return "pro";
  }
  return "free";
}

export function hasTierAccess(
  currentTier: PlanTier,
  requiredTier: PlanTier
): boolean {
  return TIER_RANK[currentTier] >= TIER_RANK[requiredTier];
}

export function getHigherTierPlan(a: ProPlanId, b: ProPlanId): ProPlanId {
  const rankA = TIER_RANK[resolvePlanTier(a)];
  const rankB = TIER_RANK[resolvePlanTier(b)];
  if (rankB > rankA) return b;
  if (rankA > rankB) return a;
  if (a === "founding_lifetime" || b === "founding_lifetime") {
    return "founding_lifetime";
  }
  return a !== "free" ? a : b;
}

export function getPlanCapabilities(tier: PlanTier): PlanCapabilities {
  const isPro = hasTierAccess(tier, "pro");
  const isAgency = hasTierAccess(tier, "agency");
  return {
    remove_watermark: isPro,
    payment_tracker: true,
    // Monthly CA GST Zip Pack (PDFs + GSTR-ready CSV) is strictly Pro/Agency.
    ca_pack: isPro,
    // 1-Click Live Payment Link (/i/[slug]) + view tracking is Pro/Agency by default
    // (flippable via public.plan_features without a code deploy).
    live_payment_links: isPro,
    cloud_sync: isPro,
    recurring_invoices: isPro,
    auto_reminders: isPro,
    multi_brand: isAgency,
    team_seats: isAgency,
    bulk_ca_pack: isAgency,
    priority_reminders: isAgency,
  };
}

export function formatPlanLabel(plan: string | null | undefined): string {
  switch (normalizePlanId(plan)) {
    case "agency":
      return "Agency / Studio";
    case "pro_monthly":
      return "Pro Monthly";
    case "pro_yearly":
      return "Pro Yearly";
    case "founding_lifetime":
      return "Founding Lifetime";
    default:
      return "Free";
  }
}

export function formatTierLabel(tier: PlanTier): string {
  switch (tier) {
    case "agency":
      return "Agency";
    case "pro":
      return "Pro";
    default:
      return "Free";
  }
}

export function maskLicenseKey(
  rawKey: string | null | undefined
): string | null {
  if (!rawKey) return null;
  const normalized = normalizeLicenseKey(rawKey);
  const parts = normalized.split("-");
  if (parts.length !== 4) {
    return normalized.length <= 4
      ? "••••"
      : `${"•".repeat(normalized.length - 4)}${normalized.slice(-4)}`;
  }
  return `${parts[0]}-${parts[1]}-••••-${parts[3]}`;
}
