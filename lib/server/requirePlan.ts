import { NextRequest, NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import {
    formatTierLabel,
    getHigherTierPlan,
    hasTierAccess,
    maskLicenseKey,
    type PlanCapabilities,
    type PlanFeature,
    type PlanTier,
    type ProPlanId,
    resolvePlanTier,
} from "@/lib/plans";
import { recordAuditLog } from "@/lib/server/auditLog";
import { getPlanCapabilitiesFromDb } from "@/lib/server/planFeaturesStore";
import {
    getEntitlementForUser,
    verifyProLicenseKey,
} from "@/lib/server/proLicense";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import {
    mapTeamRoleToPortalRole,
    type PortalRole,
    type SubscriptionState,
} from "@/lib/subscription";
import { hasRolePermission, type TeamPermission, type TeamRole } from "@/lib/team";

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
    // Subscription lifecycle & 7-day read-only grace window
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
    expiredPlan?: ProPlanId | null;
    // Workspace RBAC (2-portal SaaS model backed by fine-grained team_members roles)
    workspaceOwnerId: string | null;
    workspaceRole: TeamRole;
    portalRole: PortalRole;
    isTeamMember: boolean;
    canManageBilling: boolean;
    canManageSettings: boolean;
};

export type PlanGuardResult =
    | { ok: true; entitlement: RequestEntitlement }
    | { ok: false; response: NextResponse };

type ActiveMembership = {
    workspaceOwnerId: string;
    role: TeamRole;
};

function isMissingTeamTableError(
    error: { code?: string; message?: string } | null | undefined
): boolean {
    if (!error) return false;
    if (error.code === "42P01" || error.code === "PGRST205") return true;
    const msg = (error.message ?? "").toLowerCase();
    return (
        msg.includes('relation "public.team_members" does not exist') ||
        msg.includes('relation "team_members" does not exist') ||
        msg.includes("could not find the table 'public.team_members'")
    );
}

type MembershipLookupResult =
    | { ok: true; membership: ActiveMembership | null }
    | { ok: false; lookupError: true };

async function getActiveMembershipForUser(
    userId: string
): Promise<MembershipLookupResult> {
    const supabase = getSupabaseAdmin();
    if (!supabase) return { ok: true, membership: null };

    const { data, error } = await supabase
        .from("team_members")
        .select("workspace_owner_id, role")
        .eq("member_user_id", userId)
        .eq("status", "active")
        .order("accepted_at", { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle();

    if (error) {
        if (isMissingTeamTableError(error)) {
            return { ok: true, membership: null };
        }
        console.warn(
            "[billmint:rbac] membership lookup failed:",
            error.message
        );
        return { ok: false, lookupError: true };
    }

    if (!data) {
        return { ok: true, membership: null };
    }

    const row = data as { workspace_owner_id?: unknown; role?: unknown };
    const ownerId =
        typeof row.workspace_owner_id === "string"
            ? row.workspace_owner_id.trim()
            : "";
    if (!ownerId || ownerId === userId) {
        return { ok: true, membership: null };
    }

    const roleRaw = typeof row.role === "string" ? row.role : "viewer";
    const role: TeamRole =
        roleRaw === "admin" || roleRaw === "editor" || roleRaw === "viewer"
            ? roleRaw
            : "viewer";

    return { ok: true, membership: { workspaceOwnerId: ownerId, role } };
}

const ERASED_CACHE_TTL_MS = 60_000;
const ERASED_CACHE_MAX = 5_000;
const erasedSessionCache = new Map<string, { erased: boolean; expiresAt: number }>();

export function markUserErasedInSessionCache(userId: string): void {
    const id = userId.trim();
    if (!id) return;
    if (erasedSessionCache.size >= ERASED_CACHE_MAX) {
        const oldestKey = erasedSessionCache.keys().next().value;
        if (oldestKey) erasedSessionCache.delete(oldestKey);
    }
    erasedSessionCache.set(id, {
        erased: true,
        expiresAt: Date.now() + 24 * 60 * 60_000,
    });
}

async function isErasedUserId(userId: string): Promise<boolean> {
    const now = Date.now();
    const cached = erasedSessionCache.get(userId);
    if (cached && cached.expiresAt > now) {
        return cached.erased;
    }
    const supabase = getSupabaseAdmin();
    if (!supabase) return false;
    const { data, error } = await supabase
        .from("erased_workspace_ids")
        .select("workspace_owner_id")
        .eq("workspace_owner_id", userId)
        .maybeSingle();
    if (error) {
        if (
            error.code === "42P01" ||
            error.code === "PGRST205"
        ) {
            return false;
        }
        console.warn("[billmint:session] erased_workspace_ids check failed:", error.message);
        return false;
    }
    const erased = Boolean(data);
    if (erasedSessionCache.size >= ERASED_CACHE_MAX) {
        const oldestKey = erasedSessionCache.keys().next().value;
        if (oldestKey) erasedSessionCache.delete(oldestKey);
    }
    erasedSessionCache.set(userId, {
        erased,
        expiresAt: now + (erased ? 24 * 60 * 60_000 : ERASED_CACHE_TTL_MS),
    });
    return erased;
}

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
        const userId = user.id.trim();
        if (await isErasedUserId(userId)) {
            return null;
        }
        return {
            id: userId,
            email: typeof user.email === "string" ? user.email.trim() : null,
            name: typeof user.name === "string" ? user.name.trim() : null,
            emailVerified: Boolean(user.emailVerified),
        };
    } catch {
        return null;
    }
}

/**
 * Resolves the caller's plan entitlement, subscription lifecycle/grace window,
 * cancellation state, and strict server-side RBAC workspace role.
 *
 * - If the user owns their own paid license -> `workspaceRole: "owner"`, `portalRole: "admin"`.
 * - If the user is an active invited member without owning a paid license -> inherits the
 *   workspace owner's plan/expiry state with `portalRole: "user"` and `canManageBilling: false`.
 */
export async function resolveRequestEntitlement(
    req: NextRequest
): Promise<RequestEntitlement> {
    const user = await getSessionUserFromRequest(req);

    const ownEntitlement = user
        ? await getEntitlementForUser(user.id, user.email, user.emailVerified)
        : {
              plan: "free" as ProPlanId,
              tier: "free" as PlanTier,
              licenseKey: null,
              boundEmail: null,
              source: "none" as const,
              expiresAt: null,
              gracePeriodEndsAt: null,
              daysRemaining: null,
              graceDaysRemaining: null,
              isLifetime: false,
              subscriptionState: "free" as SubscriptionState,
              isReadOnlyGrace: false,
              cancelAtPeriodEnd: false,
              cancelledAt: null,
              cancelReason: null,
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
              { bindIfUnbound: false, allowGrace: true }
          )
        : null;

    let plan: ProPlanId = ownEntitlement.plan;
    let source: "env" | "db" | "none" = ownEntitlement.source;
    let licenseKeyMasked = maskLicenseKey(ownEntitlement.licenseKey);
    let boundEmail = ownEntitlement.boundEmail;
    let expiresAt = ownEntitlement.expiresAt;
    let gracePeriodEndsAt = ownEntitlement.gracePeriodEndsAt;
    let daysRemaining = ownEntitlement.daysRemaining;
    let graceDaysRemaining = ownEntitlement.graceDaysRemaining;
    let isLifetime = ownEntitlement.isLifetime;
    let subscriptionState = ownEntitlement.subscriptionState;
    let isReadOnlyGrace = ownEntitlement.isReadOnlyGrace;
    let cancelAtPeriodEnd = Boolean(ownEntitlement.cancelAtPeriodEnd);
    let cancelledAt = ownEntitlement.cancelledAt ?? null;
    let cancelReason = ownEntitlement.cancelReason ?? null;
    let expiredPlan: ProPlanId | null =
        "expiredPlan" in ownEntitlement ? (ownEntitlement.expiredPlan ?? null) : null;
    let ownerLookupError = false;

    let workspaceOwnerId: string | null = user?.id ?? null;
    let workspaceRole: TeamRole = "owner";
    let isTeamMember = false;

    // Resolve active team membership BEFORE accepting an unbound/env header key,
    // so an invited Team User cannot spoof Admin/Owner portal access via header.
    const membershipLookup: MembershipLookupResult =
        user && resolvePlanTier(ownEntitlement.plan) === "free"
            ? await getActiveMembershipForUser(user.id)
            : { ok: true, membership: null };
    const membershipLookupError = !membershipLookup.ok;
    const membership = membershipLookup.ok ? membershipLookup.membership : null;

    const allowHeaderElevation =
        Boolean(headerVerification?.valid && headerVerification.plan) &&
        ((!membership && !membershipLookupError) ||
            (headerVerification?.source === "db" &&
                headerVerification?.boundToUser === true));

    if (allowHeaderElevation && headerVerification?.plan) {
        const currentWriteEligible =
            resolvePlanTier(plan) !== "free" && !isReadOnlyGrace;
        const headerWriteEligible = !Boolean(headerVerification.isReadOnlyGrace);
        const bestPlan = getHigherTierPlan(plan, headerVerification.plan);
        const headerBeatsPlan =
            bestPlan === headerVerification.plan &&
            (plan === "free" || bestPlan !== plan);
        // Never replace an active write-eligible entitlement with a higher-tier grace license.
        const headerShouldReplace =
            (headerWriteEligible && !currentWriteEligible) ||
            (headerWriteEligible === currentWriteEligible && headerBeatsPlan);
        if (headerShouldReplace) {
            plan = headerVerification.plan;
            source = headerVerification.source ?? "env";
            licenseKeyMasked = maskLicenseKey(headerKey);
            boundEmail = headerVerification.boundEmail ?? boundEmail;
            expiresAt = headerVerification.expiresAt ?? null;
            gracePeriodEndsAt = headerVerification.gracePeriodEndsAt ?? null;
            daysRemaining = headerVerification.daysRemaining ?? null;
            graceDaysRemaining = headerVerification.graceDaysRemaining ?? null;
            isLifetime = Boolean(headerVerification.isLifetime);
            subscriptionState = headerVerification.subscriptionState ?? "active";
            isReadOnlyGrace = Boolean(headerVerification.isReadOnlyGrace);
            cancelAtPeriodEnd = Boolean(headerVerification.cancelAtPeriodEnd);
            cancelledAt = headerVerification.cancelledAt ?? null;
            cancelReason = headerVerification.cancelReason ?? null;
            expiredPlan = null;
        }
    }

    // If caller has no personal paid entitlement (nor personally bound key), inherit team workspace.
    if (user && membership && resolvePlanTier(plan) === "free") {
        const ownerEnt = await getEntitlementForUser(
            membership.workspaceOwnerId,
            null,
            null
        );
        ownerLookupError = Boolean(ownerEnt.lookupError);
        workspaceOwnerId = membership.workspaceOwnerId;
        workspaceRole = membership.role;
        isTeamMember = true;

        const ownerHasTeamAccess =
            resolvePlanTier(ownerEnt.plan) === "agency" ||
            ownerEnt.subscriptionState === "expired";
        if (ownerHasTeamAccess) {
            plan = ownerEnt.plan;
            source = ownerEnt.source;
            // Never expose the owner's license key string or cancel reason to invited users.
            licenseKeyMasked = null;
            boundEmail = null;
            expiresAt = ownerEnt.expiresAt;
            gracePeriodEndsAt = ownerEnt.gracePeriodEndsAt;
            daysRemaining = ownerEnt.daysRemaining;
            graceDaysRemaining = ownerEnt.graceDaysRemaining;
            isLifetime = ownerEnt.isLifetime;
            subscriptionState = ownerEnt.subscriptionState;
            isReadOnlyGrace = ownerEnt.isReadOnlyGrace;
            cancelAtPeriodEnd = Boolean(ownerEnt.cancelAtPeriodEnd);
            cancelledAt = ownerEnt.cancelledAt ?? null;
            cancelReason = null;
            expiredPlan = ownerEnt.expiredPlan ?? null;
        }
    }

    const tier = resolvePlanTier(plan);
    // Fail closed if team membership lookup errored: never retain owner permissions.
    if (membershipLookupError) {
        workspaceRole = "viewer";
    }
    const portalRole: PortalRole = membershipLookupError
        ? "user"
        : mapTeamRoleToPortalRole(workspaceRole);
    const canManageBilling = membershipLookupError
        ? false
        : hasRolePermission(workspaceRole, "manage_billing");
    const canManageSettings = !membershipLookupError && portalRole === "admin";
    const degraded = Boolean(
        ("lookupError" in ownEntitlement && ownEntitlement.lookupError) ||
            headerVerification?.lookupError ||
            ownerLookupError ||
            membershipLookupError
    );
    const capabilities = await getPlanCapabilitiesFromDb(tier);

    return {
        authenticated: Boolean(user),
        user,
        plan,
        tier,
        capabilities,
        licenseKeyMasked,
        boundEmail,
        source,
        degraded,
        expiresAt,
        gracePeriodEndsAt,
        daysRemaining,
        graceDaysRemaining,
        isLifetime,
        subscriptionState,
        isReadOnlyGrace,
        cancelAtPeriodEnd,
        cancelledAt,
        cancelReason,
        expiredPlan,
        workspaceOwnerId,
        workspaceRole,
        portalRole,
        isTeamMember,
        canManageBilling,
        canManageSettings,
    };
}

/**
 * Enforces a minimum plan tier (and optionally authentication / grace read-only
 * / workspace permission) on a server route.
 */
export async function requirePlanTier(
    req: NextRequest,
    minTier: PlanTier,
    options?: {
        requireAuth?: boolean;
        allowGrace?: boolean;
        requiredFeature?: PlanFeature;
        requiredPermission?: TeamPermission;
        requireBillingOwner?: boolean;
        requireAdminPortal?: boolean;
    }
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

    if (options?.requireBillingOwner && !entitlement.canManageBilling) {
        if (entitlement.workspaceOwnerId) {
            void recordAuditLog({
                workspaceOwnerId: entitlement.workspaceOwnerId,
                actorUserId: entitlement.user?.id,
                actorRole: entitlement.workspaceRole,
                action: "rbac.billing_denied",
                resource: req.nextUrl.pathname,
                status: "denied",
                req,
            });
        }
        return {
            ok: false,
            response: NextResponse.json(
                {
                    ok: false,
                    code: "BILLING_ADMIN_ONLY",
                    error: "Only the Workspace Admin can manage billing and payments.",
                },
                { status: 403 }
            ),
        };
    }

    if (options?.requireAdminPortal && entitlement.portalRole !== "admin") {
        if (entitlement.workspaceOwnerId) {
            void recordAuditLog({
                workspaceOwnerId: entitlement.workspaceOwnerId,
                actorUserId: entitlement.user?.id,
                actorRole: entitlement.workspaceRole,
                action: "rbac.admin_portal_denied",
                resource: req.nextUrl.pathname,
                status: "denied",
                req,
            });
        }
        return {
            ok: false,
            response: NextResponse.json(
                {
                    ok: false,
                    code: "ADMIN_ONLY",
                    error: "This area is restricted to your Workspace Admin.",
                },
                { status: 403 }
            ),
        };
    }

    if (
        options?.requiredPermission &&
        !hasRolePermission(entitlement.workspaceRole, options.requiredPermission)
    ) {
        if (entitlement.workspaceOwnerId) {
            void recordAuditLog({
                workspaceOwnerId: entitlement.workspaceOwnerId,
                actorUserId: entitlement.user?.id,
                actorRole: entitlement.workspaceRole,
                action: `rbac.permission_denied:${options.requiredPermission}`,
                resource: req.nextUrl.pathname,
                status: "denied",
                req,
            });
        }
        return {
            ok: false,
            response: NextResponse.json(
                {
                    ok: false,
                    code: "INSUFFICIENT_ROLE",
                    error: "Your workspace role does not have permission for this action.",
                },
                { status: 403 }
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

    if (
        options?.requiredFeature &&
        !entitlement.capabilities[options.requiredFeature]
    ) {
        return {
            ok: false,
            response: NextResponse.json(
                {
                    ok: false,
                    code: "FEATURE_DISABLED",
                    error: "This feature is currently disabled for your plan.",
                    feature: options.requiredFeature,
                    currentTier: entitlement.tier,
                },
                { status: 403 }
            ),
        };
    }

    if (entitlement.isReadOnlyGrace && !options?.allowGrace) {
        return {
            ok: false,
            response: NextResponse.json(
                {
                    ok: false,
                    code: "SUBSCRIPTION_GRACE_READONLY",
                    error:
                        entitlement.portalRole === "admin"
                            ? "Your subscription is in 7-day read-only grace mode. View & export still work — renew now to resume edits."
                            : "Workspace subscription is in read-only grace mode. Ask your Admin to renew the plan.",
                    subscriptionState: entitlement.subscriptionState,
                    gracePeriodEndsAt: entitlement.gracePeriodEndsAt,
                },
                { status: 402 }
            ),
        };
    }

    return { ok: true, entitlement };
}
