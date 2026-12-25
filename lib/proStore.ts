import {
  AGENCY_KEY_REGEX,
  formatPlanLabel,
  formatTierLabel,
  getPlanCapabilities,
  hasTierAccess,
  isValidLicenseKeyFormat,
  LICENSE_KEY_REGEX,
  maskLicenseKey,
  normalizeLicenseKey,
  normalizePlanId,
  type PlanCapabilities,
  type PlanFeature,
  type PlanTier,
  PRO_KEY_REGEX,
  type ProPlanId,
  resolvePlanTier,
} from "@/lib/plans";
import { clearLocalAccountDataIfSwitched } from "@/lib/cloudSyncMeta";
import { readSecure, removeSecure, writeSecure } from "@/lib/secureStore";

export {
  AGENCY_KEY_REGEX,
  formatPlanLabel,
  formatTierLabel,
  getPlanCapabilities,
  hasTierAccess,
  isValidLicenseKeyFormat,
  LICENSE_KEY_REGEX,
  maskLicenseKey,
  PRO_KEY_REGEX,
  resolvePlanTier,
};
export type { PlanCapabilities, PlanFeature, PlanTier, ProPlanId };

const PRO_STATE_KEY = "billmint:proState";
export const PRO_UPDATED_EVENT = "billmint:pro-updated";

export type ProState = {
  plan: ProPlanId;
  tier?: PlanTier;
  authenticated?: boolean;
  userEmail?: string | null;
  licenseKey?: string;
  licenseKeyMasked?: string | null;
  boundUserId?: string | null;
  boundEmail?: string | null;
  source?: "env" | "db" | "none";
  waitlistEmail?: string;
  waitlistInterests?: string[];
  activatedAt?: number;
  verifiedAt?: number;
};

type VerifyApiResponse = {
  ok?: boolean;
  valid?: boolean;
  plan?: string;
  tier?: PlanTier;
  boundToUser?: boolean;
  boundEmail?: string | null;
  licenseKeyMasked?: string | null;
  source?: "env" | "db";
  error?: string;
};

type EntitlementApiResponse = {
  ok?: boolean;
  authenticated?: boolean;
  user?: {
    id?: string;
    email?: string | null;
    name?: string | null;
  } | null;
  plan?: string;
  tier?: PlanTier;
  licenseKeyMasked?: string | null;
  boundEmail?: string | null;
  source?: "env" | "db" | "none";
  degraded?: boolean;
};

let proStateMutationEpoch = 0;

function bumpMutationEpoch(): void {
  proStateMutationEpoch += 1;
}

function notifyProUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(PRO_UPDATED_EVENT));
  }
}

export function isValidProKeyFormat(key: string): boolean {
  return isValidLicenseKeyFormat(key);
}

export function deriveTierFromState(state: ProState): PlanTier {
  const plan = normalizePlanId(state.plan);
  if (plan === "free") return "free";

  const hasLocalKey =
    typeof state.licenseKey === "string" &&
    LICENSE_KEY_REGEX.test(normalizeLicenseKey(state.licenseKey));
  const hasBoundAccountEntitlement =
    Boolean(state.boundUserId) && state.source === "db";

  if (!hasLocalKey && !hasBoundAccountEntitlement) {
    return "free";
  }

  return resolvePlanTier(plan);
}

export async function readProState(): Promise<ProState> {
  const stored = await readSecure<ProState>(PRO_STATE_KEY);
  if (!stored || typeof stored !== "object" || !stored.plan) {
    return { plan: "free", tier: "free" };
  }
  const plan = normalizePlanId(stored.plan);
  const state: ProState = {
    ...stored,
    plan,
  };
  return {
    ...state,
    tier: deriveTierFromState(state),
  };
}

export async function getEffectiveTier(): Promise<PlanTier> {
  const state = await readProState();
  return deriveTierFromState(state);
}

export async function isProActive(): Promise<boolean> {
  return hasTierAccess(await getEffectiveTier(), "pro");
}

export async function isAgencyActive(): Promise<boolean> {
  return hasTierAccess(await getEffectiveTier(), "agency");
}

export async function hasPlanFeature(feature: PlanFeature): Promise<boolean> {
  const tier = await getEffectiveTier();
  return getPlanCapabilities(tier)[feature];
}

export async function activateLicenseKey(
  key: string
): Promise<{ ok: boolean; error?: string; state?: ProState }> {
  const normalized = normalizeLicenseKey(key);
  if (!LICENSE_KEY_REGEX.test(normalized)) {
    return {
      ok: false,
      error:
        "Invalid key format. Expected BM-PRO-XXXX-XXXX or BM-AGY-XXXX-XXXX.",
    };
  }

  let data: VerifyApiResponse;
  try {
    const res = await fetch("/api/pro/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ licenseKey: normalized }),
    });
    data = (await res.json().catch(() => ({}))) as VerifyApiResponse;
    if (!res.ok) {
      return {
        ok: false,
        error:
          data.error ??
          (res.status === 403
            ? "This license key is bound to another BillMint account."
            : "Unable to verify license key right now."),
      };
    }
  } catch {
    return {
      ok: false,
      error: "Network error while verifying license key. Please try again.",
    };
  }

  if (!data.valid || !data.plan) {
    return {
      ok: false,
      error:
        data.error ?? "License key not recognized, revoked, or expired.",
    };
  }

  const verifiedPlan = normalizePlanId(data.plan);
  const verifiedTier = resolvePlanTier(verifiedPlan);
  if (verifiedTier === "free") {
    return {
      ok: false,
      error: "License key did not map to an active paid plan.",
    };
  }

  bumpMutationEpoch();
  const existing = await readProState();
  const nextState: ProState = {
    ...existing,
    plan: verifiedPlan,
    tier: verifiedTier,
    licenseKey: normalized,
    licenseKeyMasked: data.licenseKeyMasked ?? maskLicenseKey(normalized),
    boundEmail: data.boundEmail ?? existing.boundEmail ?? null,
    source: data.source ?? "db",
    activatedAt: existing.activatedAt ?? Date.now(),
    verifiedAt: Date.now(),
  };

  const saved = await writeSecure(PRO_STATE_KEY, nextState);
  if (!saved) {
    return {
      ok: false,
      error: "Unable to save license key in browser storage.",
    };
  }

  notifyProUpdated();
  return { ok: true, state: nextState };
}

let inflightEntitlementSync: Promise<ProState> | null = null;
let inflightSyncEpoch = -1;

async function runEntitlementSyncOnce(): Promise<ProState> {
  const startEpoch = proStateMutationEpoch;
  const existing = await readProState();

  try {
    const headers: Record<string, string> = {};
    if (existing.licenseKey) {
      headers["x-billmint-license"] = normalizeLicenseKey(existing.licenseKey);
    }

    const res = await fetch("/api/pro/entitlement", {
      method: "GET",
      headers,
      cache: "no-store",
    });

    if (proStateMutationEpoch !== startEpoch) {
      return await readProState();
    }

    if (!res.ok) {
      return await readProState();
    }

    const data = (await res.json().catch(() => ({}))) as EntitlementApiResponse;
    if (!data.ok || data.degraded) {
      return await readProState();
    }

    // Re-read storage immediately before writing to guard against concurrent mutations.
    if (proStateMutationEpoch !== startEpoch) {
      return await readProState();
    }
    const latest = await readProState();
    if (proStateMutationEpoch !== startEpoch) {
      return latest;
    }

    const serverPlan = normalizePlanId(data.plan);
    const serverTier = resolvePlanTier(serverPlan);
    const authed = Boolean(data.authenticated);
    const authedUserEmail = data.user?.email ?? null;
    const authedUserId = data.user?.id ?? null;

    if (authed && authedUserId) {
      await clearLocalAccountDataIfSwitched(
        authedUserId,
        latest.boundUserId ?? null
      ).catch(() => false);
    }

    if (serverTier === "free") {
      const needsUpdate =
        latest.plan !== "free" ||
        Boolean(latest.licenseKey) ||
        Boolean(latest.authenticated) !== authed ||
        (latest.userEmail ?? null) !== authedUserEmail ||
        (latest.boundUserId ?? null) !== authedUserId;

      if (needsUpdate) {
        const cleared: ProState = {
          plan: "free",
          tier: "free",
          authenticated: authed,
          userEmail: authedUserEmail,
          boundUserId: authedUserId,
          waitlistEmail: latest.waitlistEmail,
          waitlistInterests: latest.waitlistInterests,
        };
        if (
          !cleared.waitlistEmail &&
          !(cleared.waitlistInterests?.length) &&
          !cleared.authenticated
        ) {
          await removeSecure(PRO_STATE_KEY);
        } else {
          await writeSecure(PRO_STATE_KEY, cleared);
        }
        notifyProUpdated();
        return cleared;
      }
      return latest;
    }

    const nextUserId = data.user?.id ?? null;
    const nextEmail = data.boundEmail ?? data.user?.email ?? null;
    const nextMasked =
      data.licenseKeyMasked ??
      (latest.licenseKey ? maskLicenseKey(latest.licenseKey) : null);
    const nextSource = data.source ?? "db";

    const keepLocalKey =
      latest.licenseKey &&
      (nextSource === "env" ||
        !latest.boundUserId ||
        latest.boundUserId === nextUserId);

    const nextState: ProState = {
      ...latest,
      plan: serverPlan,
      tier: serverTier,
      authenticated: authed,
      userEmail: authedUserEmail,
      licenseKey: keepLocalKey ? latest.licenseKey : undefined,
      licenseKeyMasked: nextMasked,
      boundUserId: nextUserId,
      boundEmail: nextEmail,
      source: nextSource,
      activatedAt: latest.activatedAt ?? Date.now(),
      verifiedAt: Date.now(),
    };

    const changed =
      latest.plan !== nextState.plan ||
      latest.tier !== nextState.tier ||
      Boolean(latest.authenticated) !== Boolean(nextState.authenticated) ||
      (latest.userEmail ?? null) !== (nextState.userEmail ?? null) ||
      latest.boundUserId !== nextState.boundUserId ||
      latest.boundEmail !== nextState.boundEmail ||
      latest.licenseKeyMasked !== nextState.licenseKeyMasked ||
      latest.source !== nextState.source ||
      latest.licenseKey !== nextState.licenseKey;

    if (changed) {
      await writeSecure(PRO_STATE_KEY, nextState);
      notifyProUpdated();
    }

    return nextState;
  } catch {
    return await readProState();
  }
}

export async function syncEntitlementFromServer(): Promise<ProState> {
  if (typeof window === "undefined") {
    return { plan: "free", tier: "free" };
  }

  if (inflightEntitlementSync && inflightSyncEpoch === proStateMutationEpoch) {
    return inflightEntitlementSync;
  }

  const capturedEpoch = proStateMutationEpoch;
  inflightSyncEpoch = capturedEpoch;
  const promise = runEntitlementSyncOnce().finally(() => {
    if (inflightEntitlementSync === promise) {
      inflightEntitlementSync = null;
    }
  });
  inflightEntitlementSync = promise;

  const result = await promise;
  if (proStateMutationEpoch !== capturedEpoch) {
    return syncEntitlementFromServer();
  }
  return result;
}

export async function clearProLicense(): Promise<void> {
  bumpMutationEpoch();
  const existing = await readProState();
  if (
    !existing.waitlistEmail &&
    !(existing.waitlistInterests?.length) &&
    !existing.authenticated
  ) {
    await removeSecure(PRO_STATE_KEY);
    notifyProUpdated();
    return;
  }
  await writeSecure(PRO_STATE_KEY, {
    plan: "free",
    tier: "free",
    authenticated: existing.authenticated,
    userEmail: existing.userEmail,
    boundUserId: existing.boundUserId,
    waitlistEmail: existing.waitlistEmail,
    waitlistInterests: existing.waitlistInterests,
  } satisfies ProState);
  notifyProUpdated();
}

export async function saveWaitlistEntry(
  email: string,
  plan?: ProPlanId,
  feature?: string
): Promise<boolean> {
  bumpMutationEpoch();
  const trimmedEmail = email.trim();
  const existing = await readProState();
  const interests = new Set(existing.waitlistInterests ?? []);
  if (plan && plan !== "free") interests.add(plan);
  if (feature && feature.trim()) interests.add(feature.trim());

  const nextState: ProState = {
    ...existing,
    waitlistEmail: trimmedEmail,
    waitlistInterests: Array.from(interests),
  };

  return writeSecure(PRO_STATE_KEY, nextState);
}
