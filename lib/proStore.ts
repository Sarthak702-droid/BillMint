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
import type {
  CancellationMode,
  PortalRole,
  SubscriptionState,
} from "@/lib/subscription";
import type { TeamRole } from "@/lib/team";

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
export type {
  CancellationMode,
  PlanCapabilities,
  PlanFeature,
  PlanTier,
  PortalRole,
  ProPlanId,
  SubscriptionState,
  TeamRole,
};

const PRO_STATE_KEY = "billmint:proState";
export const PRO_UPDATED_EVENT = "billmint:pro-updated";

export type ProState = {
  plan: ProPlanId;
  tier?: PlanTier;
  capabilities?: PlanCapabilities;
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
  // Subscription lifecycle, grace window & cancellation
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
  expiredPlan?: ProPlanId | null;
  // Workspace RBAC
  workspaceOwnerId?: string | null;
  workspaceRole?: TeamRole;
  portalRole?: PortalRole;
  isTeamMember?: boolean;
  canManageBilling?: boolean;
  canManageSettings?: boolean;
};

type VerifyApiResponse = {
  ok?: boolean;
  valid?: boolean;
  plan?: string;
  tier?: PlanTier;
  capabilities?: PlanCapabilities;
  boundToUser?: boolean;
  boundEmail?: string | null;
  licenseKeyMasked?: string | null;
  source?: "env" | "db";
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
  capabilities?: PlanCapabilities;
  licenseKeyMasked?: string | null;
  boundEmail?: string | null;
  source?: "env" | "db" | "none";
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
  expiredPlan?: ProPlanId | null;
  workspaceOwnerId?: string | null;
  workspaceRole?: TeamRole;
  portalRole?: PortalRole;
  isTeamMember?: boolean;
  canManageBilling?: boolean;
  canManageSettings?: boolean;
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
  const hasInheritedTeamEntitlement =
    Boolean(state.isTeamMember) && state.source === "db";

  if (
    !hasLocalKey &&
    !hasBoundAccountEntitlement &&
    !hasInheritedTeamEntitlement
  ) {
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
    expiresAt: data.expiresAt ?? null,
    gracePeriodEndsAt: data.gracePeriodEndsAt ?? null,
    daysRemaining: data.daysRemaining ?? null,
    graceDaysRemaining: data.graceDaysRemaining ?? null,
    isLifetime: Boolean(data.isLifetime),
    subscriptionState: data.subscriptionState ?? "active",
    isReadOnlyGrace: Boolean(data.isReadOnlyGrace),
    cancelAtPeriodEnd: Boolean(data.cancelAtPeriodEnd),
    cancelledAt: data.cancelledAt ?? null,
    cancelReason: data.cancelReason ?? null,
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

export type EntitlementSyncResult = { ok: boolean; state: ProState };
let inflightEntitlementSync: Promise<EntitlementSyncResult> | null = null;
let inflightSyncEpoch = -1;

function resolveNormalizedRoleFields(
  data: EntitlementApiResponse,
  fallbackUserId: string | null
) {
  const isTeamMember = Boolean(data.isTeamMember);
  const workspaceRole: TeamRole =
    data.workspaceRole === "owner" ||
    data.workspaceRole === "admin" ||
    data.workspaceRole === "editor" ||
    data.workspaceRole === "viewer"
      ? data.workspaceRole
      : isTeamMember
        ? "viewer"
        : "owner";
  const portalRole: PortalRole =
    data.portalRole === "user" || data.portalRole === "admin"
      ? data.portalRole
      : isTeamMember
        ? "user"
        : "admin";
  const canManageBilling =
    typeof data.canManageBilling === "boolean"
      ? data.canManageBilling
      : portalRole === "admin";
  const canManageSettings =
    typeof data.canManageSettings === "boolean"
      ? data.canManageSettings
      : portalRole === "admin";
  return {
    workspaceOwnerId: data.workspaceOwnerId ?? fallbackUserId,
    workspaceRole,
    portalRole,
    isTeamMember,
    canManageBilling,
    canManageSettings,
  };
}

async function runEntitlementSyncOnce(): Promise<EntitlementSyncResult> {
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
      return { ok: false, state: await readProState() };
    }

    if (!res.ok) {
      return { ok: false, state: await readProState() };
    }

    const data = (await res.json().catch(() => ({}))) as EntitlementApiResponse;
    if (!data.ok || data.degraded) {
      return { ok: false, state: await readProState() };
    }

    // Re-read storage immediately before writing to guard against concurrent mutations.
    if (proStateMutationEpoch !== startEpoch) {
      return { ok: false, state: await readProState() };
    }
    const latest = await readProState();
    if (proStateMutationEpoch !== startEpoch) {
      return { ok: false, state: latest };
    }

    const serverPlan = normalizePlanId(data.plan);
    const serverTier = resolvePlanTier(serverPlan);
    const authed = Boolean(data.authenticated);
    const authedUserEmail = data.user?.email ?? null;
    const authedUserId = data.user?.id ?? null;
    const roleFields = resolveNormalizedRoleFields(data, authedUserId);

    if (authed && authedUserId) {
      await clearLocalAccountDataIfSwitched(
        authedUserId,
        latest.boundUserId ?? null
      ).catch(() => false);
    }

    if (serverTier === "free") {
      const nextSubState: SubscriptionState =
        data.subscriptionState === "expired" ? "expired" : "free";
      const nextExpiredPlan = data.expiredPlan ?? null;
      const nextCapsJson = JSON.stringify(data.capabilities ?? null);
      const prevCapsJson = JSON.stringify(latest.capabilities ?? null);
      const needsUpdate =
        latest.plan !== "free" ||
        Boolean(latest.licenseKey) ||
        Boolean(latest.authenticated) !== authed ||
        (latest.userEmail ?? null) !== authedUserEmail ||
        (latest.boundUserId ?? null) !== authedUserId ||
        (latest.subscriptionState ?? "free") !== nextSubState ||
        (latest.expiredPlan ?? null) !== nextExpiredPlan ||
        (latest.expiresAt ?? null) !== (data.expiresAt ?? null) ||
        (latest.gracePeriodEndsAt ?? null) !== (data.gracePeriodEndsAt ?? null) ||
        (latest.daysRemaining ?? null) !== (data.daysRemaining ?? null) ||
        (latest.graceDaysRemaining ?? null) !== (data.graceDaysRemaining ?? null) ||
        Boolean(latest.isLifetime) !== false ||
        Boolean(latest.isReadOnlyGrace) !== false ||
        Boolean(latest.cancelAtPeriodEnd) !== false ||
        (latest.cancelledAt ?? null) !== null ||
        (latest.cancelReason ?? null) !== null ||
        prevCapsJson !== nextCapsJson ||
        (latest.workspaceOwnerId ?? null) !== (roleFields.workspaceOwnerId ?? null) ||
        (latest.portalRole ?? "admin") !== roleFields.portalRole ||
        Boolean(latest.isTeamMember) !== roleFields.isTeamMember ||
        (latest.workspaceRole ?? "owner") !== roleFields.workspaceRole ||
        (latest.canManageBilling ?? true) !== roleFields.canManageBilling ||
        (latest.canManageSettings ?? true) !== roleFields.canManageSettings;

      if (needsUpdate) {
        const cleared: ProState = {
          plan: "free",
          tier: "free",
          capabilities: data.capabilities,
          authenticated: authed,
          userEmail: authedUserEmail,
          boundUserId: authedUserId,
          waitlistEmail: latest.waitlistEmail,
          waitlistInterests: latest.waitlistInterests,
          expiresAt: data.expiresAt ?? null,
          gracePeriodEndsAt: data.gracePeriodEndsAt ?? null,
          daysRemaining: data.daysRemaining ?? null,
          graceDaysRemaining: data.graceDaysRemaining ?? null,
          isLifetime: false,
          subscriptionState: nextSubState,
          isReadOnlyGrace: false,
          cancelAtPeriodEnd: false,
          cancelledAt: null,
          cancelReason: null,
          expiredPlan: nextExpiredPlan,
          ...roleFields,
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
        return { ok: true, state: cleared };
      }
      return { ok: true, state: latest };
    }

    const nextUserId = data.user?.id ?? null;
    const nextEmail = data.boundEmail ?? data.user?.email ?? null;
    const nextMasked =
      data.licenseKeyMasked ??
      (latest.licenseKey && !roleFields.isTeamMember
        ? maskLicenseKey(latest.licenseKey)
        : null);
    const nextSource = data.source ?? "db";

    const keepLocalKey =
      !roleFields.isTeamMember &&
      latest.licenseKey &&
      (nextSource === "env" ||
        !latest.boundUserId ||
        latest.boundUserId === nextUserId);

    const nextSubState: SubscriptionState =
      data.subscriptionState ?? "active";

    const nextState: ProState = {
      ...latest,
      plan: serverPlan,
      tier: serverTier,
      capabilities: data.capabilities,
      authenticated: authed,
      userEmail: authedUserEmail,
      licenseKey: keepLocalKey ? latest.licenseKey : undefined,
      licenseKeyMasked: nextMasked,
      boundUserId: nextUserId,
      boundEmail: nextEmail,
      source: nextSource,
      expiresAt: data.expiresAt ?? null,
      gracePeriodEndsAt: data.gracePeriodEndsAt ?? null,
      daysRemaining:
        typeof data.daysRemaining === "number" ? data.daysRemaining : null,
      graceDaysRemaining:
        typeof data.graceDaysRemaining === "number"
          ? data.graceDaysRemaining
          : null,
      isLifetime: Boolean(data.isLifetime),
      subscriptionState: nextSubState,
      isReadOnlyGrace: Boolean(data.isReadOnlyGrace),
      cancelAtPeriodEnd: Boolean(data.cancelAtPeriodEnd),
      cancelledAt: data.cancelledAt ?? null,
      cancelReason: data.cancelReason ?? null,
      expiredPlan: null,
      ...roleFields,
      activatedAt: latest.activatedAt ?? Date.now(),
      verifiedAt: Date.now(),
    };

    const changed =
      latest.plan !== nextState.plan ||
      latest.tier !== nextState.tier ||
      JSON.stringify(latest.capabilities ?? null) !==
        JSON.stringify(nextState.capabilities ?? null) ||
      Boolean(latest.authenticated) !== Boolean(nextState.authenticated) ||
      (latest.userEmail ?? null) !== (nextState.userEmail ?? null) ||
      latest.boundUserId !== nextState.boundUserId ||
      latest.boundEmail !== nextState.boundEmail ||
      latest.licenseKeyMasked !== nextState.licenseKeyMasked ||
      latest.source !== nextState.source ||
      latest.licenseKey !== nextState.licenseKey ||
      (latest.expiresAt ?? null) !== (nextState.expiresAt ?? null) ||
      (latest.gracePeriodEndsAt ?? null) !==
        (nextState.gracePeriodEndsAt ?? null) ||
      (latest.daysRemaining ?? null) !== (nextState.daysRemaining ?? null) ||
      (latest.graceDaysRemaining ?? null) !==
        (nextState.graceDaysRemaining ?? null) ||
      Boolean(latest.isLifetime) !== Boolean(nextState.isLifetime) ||
      (latest.subscriptionState ?? "free") !==
        (nextState.subscriptionState ?? "free") ||
      Boolean(latest.isReadOnlyGrace) !== Boolean(nextState.isReadOnlyGrace) ||
      Boolean(latest.cancelAtPeriodEnd) !==
        Boolean(nextState.cancelAtPeriodEnd) ||
      (latest.cancelledAt ?? null) !== (nextState.cancelledAt ?? null) ||
      (latest.cancelReason ?? null) !== (nextState.cancelReason ?? null) ||
      (latest.expiredPlan ?? null) !== (nextState.expiredPlan ?? null) ||
      (latest.workspaceOwnerId ?? null) !== (nextState.workspaceOwnerId ?? null) ||
      (latest.portalRole ?? "admin") !== nextState.portalRole ||
      (latest.workspaceRole ?? "owner") !== nextState.workspaceRole ||
      Boolean(latest.isTeamMember) !== Boolean(nextState.isTeamMember) ||
      (latest.canManageBilling ?? true) !== nextState.canManageBilling ||
      (latest.canManageSettings ?? true) !== nextState.canManageSettings;

    if (changed) {
      await writeSecure(PRO_STATE_KEY, nextState);
      notifyProUpdated();
    }

    return { ok: true, state: nextState };
  } catch {
    return { ok: false, state: await readProState() };
  }
}

export async function syncEntitlementWithStatus(): Promise<EntitlementSyncResult> {
  if (typeof window === "undefined") {
    return { ok: false, state: { plan: "free", tier: "free" } };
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
    return syncEntitlementWithStatus();
  }
  return result;
}

export async function syncEntitlementFromServer(): Promise<ProState> {
  const result = await syncEntitlementWithStatus();
  return result.state;
}

export async function cancelSubscription(params: {
  mode: CancellationMode;
  reason?: string;
  expectedUserId?: string | null;
}): Promise<{
  ok: boolean;
  error?: string;
  mode?: CancellationMode;
  expiresAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  alreadyCancelled?: boolean;
  syncFailed?: boolean;
  state?: ProState;
}> {
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (params.expectedUserId) {
      headers["x-billmint-user-id"] = params.expectedUserId;
    }

    const res = await fetch("/api/payments/cancel", {
      method: "POST",
      headers,
      body: JSON.stringify({
        mode: params.mode,
        ...(params.reason?.trim() ? { reason: params.reason.trim() } : {}),
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      mode?: CancellationMode;
      expiresAt?: string | null;
      cancelAtPeriodEnd?: boolean;
      alreadyCancelled?: boolean;
    };

    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error ?? "Could not cancel your subscription right now.",
      };
    }

    bumpMutationEpoch();
    const sync = await syncEntitlementWithStatus();
    return {
      ok: true,
      mode: data.mode ?? params.mode,
      expiresAt: data.expiresAt ?? null,
      cancelAtPeriodEnd: Boolean(data.cancelAtPeriodEnd),
      alreadyCancelled: Boolean(data.alreadyCancelled),
      ...(sync.ok ? { state: sync.state } : { syncFailed: true }),
    };
  } catch {
    return {
      ok: false,
      error: "Network error while cancelling subscription. Please try again.",
    };
  }
}

export async function resumeSubscription(params?: {
  expectedUserId?: string | null;
}): Promise<{
  ok: boolean;
  error?: string;
  alreadyActive?: boolean;
  expiresAt?: string | null;
  syncFailed?: boolean;
  state?: ProState;
}> {
  try {
    const headers: Record<string, string> = {};
    if (params?.expectedUserId) {
      headers["x-billmint-user-id"] = params.expectedUserId;
    }

    const res = await fetch("/api/payments/resume", {
      method: "POST",
      headers,
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      alreadyActive?: boolean;
      expiresAt?: string | null;
    };

    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error ?? "Could not resume your subscription right now.",
      };
    }

    bumpMutationEpoch();
    const sync = await syncEntitlementWithStatus();
    return {
      ok: true,
      alreadyActive: Boolean(data.alreadyActive),
      expiresAt: data.expiresAt ?? null,
      ...(sync.ok ? { state: sync.state } : { syncFailed: true }),
    };
  } catch {
    return {
      ok: false,
      error: "Network error while resuming subscription. Please try again.",
    };
  }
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
