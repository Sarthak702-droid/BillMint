"use client";

import { useCallback, useEffect, useState } from "react";

import {
  deriveTierFromState,
  getPlanCapabilities,
  hasTierAccess,
  type PlanCapabilities,
  type PlanTier,
  type PortalRole,
  PRO_UPDATED_EVENT,
  type ProPlanId,
  type ProState,
  readProState,
  type SubscriptionState,
  syncEntitlementFromServer,
  type TeamRole,
} from "@/lib/proStore";

export type UseEntitlementResult = {
  plan: ProPlanId;
  tier: PlanTier;
  capabilities: PlanCapabilities;
  isPro: boolean;
  isAgency: boolean;
  licenseKey: string | undefined;
  licenseKeyMasked: string | null | undefined;
  boundUserId: string | null | undefined;
  boundEmail: string | null | undefined;
  source: "env" | "db" | "none" | undefined;
  authenticated: boolean;
  userEmail: string | null;
  // Subscription lifecycle, grace window & cancellation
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
  expiredPlan: ProPlanId | null;
  // Workspace RBAC
  workspaceOwnerId: string | null;
  workspaceRole: TeamRole;
  portalRole: PortalRole;
  isTeamMember: boolean;
  canManageBilling: boolean;
  canManageSettings: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
};

export function useEntitlement(): UseEntitlementResult {
  const [proState, setProState] = useState<ProState>({
    plan: "free",
    tier: "free",
  });
  const [loading, setLoading] = useState(true);

  const loadLocal = useCallback(async () => {
    try {
      const next = await readProState();
      setProState(next);
    } catch {
      setProState({ plan: "free", tier: "free" });
    }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      await loadLocal();
      const synced = await syncEntitlementFromServer();
      setProState(synced);
    } finally {
      setLoading(false);
    }
  }, [loadLocal]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const local = await readProState();
        if (active) setProState(local);
        const synced = await syncEntitlementFromServer();
        if (active) setProState(synced);
      } finally {
        if (active) setLoading(false);
      }
    };
    void init();

    const onUpdated = () => {
      void readProState().then((next) => {
        if (active) setProState(next);
      });
    };
    window.addEventListener(PRO_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(PRO_UPDATED_EVENT, onUpdated);
    };
  }, []);

  const tier = deriveTierFromState(proState);
  const capabilities = proState.capabilities ?? getPlanCapabilities(tier);
  const portalRole: PortalRole =
    proState.portalRole ?? (proState.isTeamMember ? "user" : "admin");
  const workspaceRole: TeamRole =
    proState.workspaceRole ?? (proState.isTeamMember ? "viewer" : "owner");
  const subscriptionState: SubscriptionState =
    proState.subscriptionState ?? (tier === "free" ? "free" : "active");

  return {
    plan: proState.plan,
    tier,
    capabilities,
    isPro: hasTierAccess(tier, "pro"),
    isAgency: hasTierAccess(tier, "agency"),
    licenseKey: proState.licenseKey,
    licenseKeyMasked: proState.licenseKeyMasked,
    boundUserId: proState.boundUserId,
    boundEmail: proState.boundEmail,
    source: proState.source,
    authenticated: Boolean(
      proState.authenticated || proState.boundUserId || proState.userEmail
    ),
    userEmail: proState.userEmail ?? proState.boundEmail ?? null,
    expiresAt: proState.expiresAt ?? null,
    gracePeriodEndsAt: proState.gracePeriodEndsAt ?? null,
    daysRemaining:
      typeof proState.daysRemaining === "number"
        ? proState.daysRemaining
        : null,
    graceDaysRemaining:
      typeof proState.graceDaysRemaining === "number"
        ? proState.graceDaysRemaining
        : null,
    isLifetime: Boolean(proState.isLifetime),
    subscriptionState,
    isReadOnlyGrace: Boolean(proState.isReadOnlyGrace),
    cancelAtPeriodEnd: Boolean(proState.cancelAtPeriodEnd),
    cancelledAt: proState.cancelledAt ?? null,
    cancelReason: proState.cancelReason ?? null,
    expiredPlan: proState.expiredPlan ?? null,
    workspaceOwnerId: proState.workspaceOwnerId ?? proState.boundUserId ?? null,
    workspaceRole,
    portalRole,
    isTeamMember: Boolean(proState.isTeamMember),
    canManageBilling:
      typeof proState.canManageBilling === "boolean"
        ? proState.canManageBilling
        : portalRole === "admin",
    canManageSettings:
      typeof proState.canManageSettings === "boolean"
        ? proState.canManageSettings
        : portalRole === "admin",
    loading,
    refresh,
  };
}
