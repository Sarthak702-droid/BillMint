import { NextRequest, NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import {
    formatTierLabel,
    getHigherTierPlan,
    getPlanCapabilities,
    hasTierAccess,
    maskLicenseKey,
    type PlanCapabilities,
    type PlanTier,
    type ProPlanId,
    resolvePlanTier,
} from "@/lib/plans";
import {
    getEntitlementForUser,
    verifyProLicenseKey,
} from "@/lib/server/proLicense";

export type SessionUserSummary = {
    id: string;
    email: string | null;
    name: string | null;
    emailVerified: boolean;
};

export type RequestEntitlement = {
    authenticated: boolean;
    user: SessionUserSummary | null;
    plan: ProPlanId;
    tier: PlanTier;
    capabilities: PlanCapabilities;
    licenseKeyMasked: string | null;
    boundEmail: string | null;
    source: "env" | "db" | "none";
    degraded: boolean;
};

export type PlanGuardResult =
    | { ok: true; entitlement: RequestEntitlement }
    | { ok: false; response: NextResponse };

export async function getSessionUserFromRequest(
    req: NextRequest
): Promise<SessionUserSummary | null> {
    try {
        const session = await auth.api.getSession({
            headers: req.headers,
        });
        const user = session?.user;
        if (!user || typeof user.id !== "string" || !user.id.trim()) {
            return null;
        }
        return {
            id: user.id.trim(),
            email: typeof user.email === "string" ? user.email.trim() : null,
            name: typeof user.name === "string" ? user.name.trim() : null,
            emailVerified: Boolean(user.emailVerified),
        };
    } catch {
        return null;
    }
}

/**
 * Resolves the caller's plan entitlement from their BetterAuth session
 * (account-bound license in Supabase) and/or `x-billmint-license` header.
 */
export async function resolveRequestEntitlement(
    req: NextRequest
): Promise<RequestEntitlement> {
    const user = await getSessionUserFromRequest(req);

    const userEntitlement = user
        ? await getEntitlementForUser(
              user.id,
              user.email,
              user.emailVerified
          )
        : {
              plan: "free" as ProPlanId,
              tier: "free" as PlanTier,
              licenseKey: null,
              boundEmail: null,
              source: "none" as const,
          };

    const headerKey = req.headers.get("x-billmint-license");
    const headerVerification = headerKey
        ? await verifyProLicenseKey(
              headerKey,
              user
                  ? {
                        userId: user.id,
                        email: user.email,
                        emailVerified: user.emailVerified,
                    }
                  : undefined,
              { bindIfUnbound: false }
          )
        : null;

    let plan: ProPlanId = userEntitlement.plan;
    let source: "env" | "db" | "none" = userEntitlement.source;
    let licenseKeyMasked = maskLicenseKey(userEntitlement.licenseKey);
    let boundEmail = userEntitlement.boundEmail;

    if (headerVerification?.valid && headerVerification.plan) {
        const bestPlan = getHigherTierPlan(plan, headerVerification.plan);
        const headerIsHigher =
            bestPlan === headerVerification.plan &&
            (plan === "free" || bestPlan !== plan);
        if (headerIsHigher) {
            plan = headerVerification.plan;
            source = headerVerification.source ?? "env";
            licenseKeyMasked = maskLicenseKey(headerKey);
            boundEmail = headerVerification.boundEmail ?? boundEmail;
        }
    }

    const tier = resolvePlanTier(plan);
    const degraded = Boolean(
        ("lookupError" in userEntitlement && userEntitlement.lookupError) ||
            headerVerification?.lookupError
    );

    return {
        authenticated: Boolean(user),
        user,
        plan,
        tier,
        capabilities: getPlanCapabilities(tier),
        licenseKeyMasked,
        boundEmail,
        source,
        degraded,
    };
}

/**
 * Enforces a minimum plan tier (and optionally authentication) on a server route.
 */
export async function requirePlanTier(
    req: NextRequest,
    minTier: PlanTier,
    options?: { requireAuth?: boolean }
): Promise<PlanGuardResult> {
    const entitlement = await resolveRequestEntitlement(req);

    if (options?.requireAuth && !entitlement.authenticated) {
        return {
            ok: false,
            response: NextResponse.json(
                {
                    ok: false,
                    error: "Sign in with Google to access this feature.",
                },
                { status: 401 }
            ),
        };
    }

    if (!hasTierAccess(entitlement.tier, minTier)) {
        return {
            ok: false,
            response: NextResponse.json(
                {
                    ok: false,
                    error: `BillMint ${formatTierLabel(minTier)} plan is required for this feature.`,
                    requiredTier: minTier,
                    currentTier: entitlement.tier,
                },
                { status: 403 }
            ),
        };
    }

    return { ok: true, entitlement };
}
