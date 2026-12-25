"use client";

import { useCallback, useEffect, useState } from "react";

import {
  deriveTierFromState,
  getPlanCapabilities,
  hasTierAccess,
  type PlanCapabilities,
  type PlanTier,
  PRO_UPDATED_EVENT,
  type ProPlanId,
  type ProState,
  readProState,
  syncEntitlementFromServer,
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
  const capabilities = getPlanCapabilities(tier);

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
    loading,
    refresh,
  };
}
