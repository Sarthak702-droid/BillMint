import type { PlanTier } from "@/lib/plans";

export type PortalRole = "admin" | "user";

export type SubscriptionState =
    | "free"
    | "active"
    | "expiring_soon"
    | "grace"
    | "expired";

export type CancellationMode = "period_end" | "immediate";

export const EXPIRING_SOON_DAYS = 7;
export const URGENT_EXPIRY_DAYS = 3;
export const GRACE_PERIOD_DAYS = 7;

const MS_PER_DAY = 86_400_000;

export type SubscriptionLifecycle = {
    state: SubscriptionState;
    isLifetime: boolean;
    expiresAt: string | null;
    gracePeriodEndsAt: string | null;
    daysRemaining: number | null;
    graceDaysRemaining: number | null;
    isReadOnlyGrace: boolean;
    allowsReadAccess: boolean;
    allowsWriteAccess: boolean;
};

/**
 * Computes subscription lifecycle, countdown, and 7-day read-only grace window
 * from a license's `status` and `expiresAt`.
 */
export function computeSubscriptionLifecycle(
    status: string | null | undefined,
    expiresAt: string | null | undefined,
    nowMs: number = Date.now()
): SubscriptionLifecycle {
    if (!status || status !== "active") {
        return {
            state: "expired",
            isLifetime: false,
            expiresAt: expiresAt ?? null,
            gracePeriodEndsAt: null,
            daysRemaining: null,
            graceDaysRemaining: null,
            isReadOnlyGrace: false,
            allowsReadAccess: false,
            allowsWriteAccess: false,
        };
    }

    if (!expiresAt) {
        return {
            state: "active",
            isLifetime: true,
            expiresAt: null,
            gracePeriodEndsAt: null,
            daysRemaining: null,
            graceDaysRemaining: null,
            isReadOnlyGrace: false,
            allowsReadAccess: true,
            allowsWriteAccess: true,
        };
    }

    const expiryMs = Date.parse(expiresAt);
    if (Number.isNaN(expiryMs)) {
        // Fail closed if an expiresAt timestamp is corrupted/unparseable.
        return {
            state: "expired",
            isLifetime: false,
            expiresAt,
            gracePeriodEndsAt: null,
            daysRemaining: 0,
            graceDaysRemaining: 0,
            isReadOnlyGrace: false,
            allowsReadAccess: false,
            allowsWriteAccess: false,
        };
    }

    const diffMs = expiryMs - nowMs;
    const graceEndMs = expiryMs + GRACE_PERIOD_DAYS * MS_PER_DAY;
    const gracePeriodEndsAt = new Date(graceEndMs).toISOString();

    if (diffMs > 0) {
        const daysRemaining = Math.ceil(diffMs / MS_PER_DAY);
        return {
            state: daysRemaining <= EXPIRING_SOON_DAYS ? "expiring_soon" : "active",
            isLifetime: false,
            expiresAt,
            gracePeriodEndsAt,
            daysRemaining,
            graceDaysRemaining: null,
            isReadOnlyGrace: false,
            allowsReadAccess: true,
            allowsWriteAccess: true,
        };
    }

    if (nowMs <= graceEndMs) {
        const graceDaysRemaining = Math.max(
            0,
            Math.ceil((graceEndMs - nowMs) / MS_PER_DAY)
        );
        return {
            state: "grace",
            isLifetime: false,
            expiresAt,
            gracePeriodEndsAt,
            daysRemaining: 0,
            graceDaysRemaining,
            isReadOnlyGrace: true,
            allowsReadAccess: true,
            allowsWriteAccess: false,
        };
    }

    return {
        state: "expired",
        isLifetime: false,
        expiresAt,
        gracePeriodEndsAt,
        daysRemaining: 0,
        graceDaysRemaining: 0,
        isReadOnlyGrace: false,
        allowsReadAccess: false,
        allowsWriteAccess: false,
    };
}

export type ExpiryBannerCopy = {
    severity: "amber" | "red" | "crimson";
    badge: string;
    headline: string;
    subtext: string;
    ctaLabel: string | null;
    ctaAction?: "renew" | "resume";
    dismissible: boolean;
};

function formatShortDate(iso: string | null | undefined): string | null {
    if (!iso) return null;
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return null;
    return dt.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
    });
}

/**
 * Generates witty, friendly Zomato-style Hinglish expiry notification copy
 * (and calm cancellation notices when `cancelAtPeriodEnd` is enabled).
 * Strictly hides payment/recharge/resume CTAs from non-admin team members (`user` role).
 */
export function buildExpiryBannerCopy(params: {
    subscriptionState: SubscriptionState;
    tier: PlanTier;
    daysRemaining: number | null;
    graceDaysRemaining: number | null;
    portalRole: PortalRole;
    cancelAtPeriodEnd?: boolean;
    expiresAt?: string | null;
}): ExpiryBannerCopy | null {
    const {
        subscriptionState,
        tier,
        daysRemaining,
        graceDaysRemaining,
        portalRole,
        cancelAtPeriodEnd = false,
        expiresAt = null,
    } = params;
    const isAdmin = portalRole === "admin";
    const planName = tier === "agency" ? "Agency" : "Pro";

    if (subscriptionState === "free") {
        return null;
    }

    if (
        cancelAtPeriodEnd &&
        (subscriptionState === "active" || subscriptionState === "expiring_soon")
    ) {
        const endDate = formatShortDate(expiresAt);
        const dateText = endDate ?? "the end of your current period";
        return {
            severity: "amber",
            badge: "CANCELLING",
            headline: isAdmin
                ? `Your ${planName} subscription is scheduled to cancel on ${dateText}.`
                : `Workspace ${planName} plan is scheduled to end on ${dateText}.`,
            subtext: isAdmin
                ? "Full access stays active until then — no further charges will happen. Changed your mind? Resume anytime."
                : "Access remains active until then. Your invoices and data stay safe.",
            ctaLabel: isAdmin ? "Resume Plan" : null,
            ctaAction: "resume",
            dismissible: true,
        };
    }

    if (subscriptionState === "active") {
        return null;
    }

    if (subscriptionState === "expiring_soon") {
        const days = Math.max(0, daysRemaining ?? 0);

        if (days <= 1) {
            const label = days === 0 ? "Aaj raat picture khatam!" : "Bas 1 din bacha hai boss!";
            return {
                severity: "red",
                badge: "URGENT",
                headline: isAdmin
                    ? `${label} ${planName} plan kal se pehle recharge maar do, warna invoicing speed slow ho jaayegi.`
                    : `${label} Workspace ka ${planName} plan kal khatam hone wala hai — Admin ko jaldi ping kar do!`,
                subtext: isAdmin
                    ? "Chai thandi ho jaaye chalega, billing workflow nahi. Ek click mein renew karo."
                    : "Data bilkul safe hai. Renewal sirf aapke Workspace Admin ke paas hai.",
                ctaLabel: isAdmin ? "Recharge Now" : null,
                ctaAction: "renew",
                dismissible: false,
            };
        }

        if (days <= URGENT_EXPIRY_DAYS) {
            return {
                severity: "red",
                badge: `${days}D LEFT`,
                headline: isAdmin
                    ? `Arrey boss, ${planName} plan bas ${days} din ka mehmaan hai! Abhi recharge kar lo, tension khatam.`
                    : `Heads up! Workspace ${planName} plan ${days} din mein khatam ho raha hai.`,
                subtext: isAdmin
                    ? "Expiry ke baad bhi 7 din read-only grace milega, par full speed ke liye abhi renew kar do."
                    : "Apne Admin ko reminder bhej do taaki Cloud Sync & Reminders chalu rahein.",
                ctaLabel: isAdmin ? "Recharge Now" : null,
                ctaAction: "renew",
                dismissible: false,
            };
        }

        return {
            severity: "amber",
            badge: `${days}D LEFT`,
            headline: isAdmin
                ? `Gentle reminder: ${planName} subscription ${days} din mein khatam hone wala hai — pizza thanda ho jaaye chalega, billing nahi!`
                : `Quick update: Workspace ${planName} plan ${days} din mein renew hona hai.`,
            subtext: isAdmin
                ? "Samay se recharge kar lo taaki auto reminders aur cloud sync bina ruke chalte rahein."
                : "Aapko kuch pay nahi karna hai — bas Admin ko ek heads-up de sakte ho.",
            ctaLabel: isAdmin ? "Renew Plan" : null,
            ctaAction: "renew",
            dismissible: true,
        };
    }

    if (subscriptionState === "grace") {
        const gDays = Math.max(0, graceDaysRemaining ?? 0);
        return {
            severity: "red",
            badge: "GRACE MODE",
            headline: isAdmin
                ? `Plan ne chhota break le liya hai boss! ${gDays} din ka read-only grace period chalu hai.`
                : `Workspace plan break pe hai (${gDays} din read-only grace). View & export chalu hai!`,
            subtext: isAdmin
                ? "Aapke saare invoices 100% safe hain. Recharge karo aur wapas full speed pakdo!"
                : "Naye cloud updates pause hain. Apne Admin ko plan renew karne ke liye bol do.",
            ctaLabel: isAdmin ? "Recharge Now" : null,
            ctaAction: "renew",
            dismissible: false,
        };
    }

    // expired
    return {
        severity: "crimson",
        badge: "EXPIRED",
        headline: isAdmin
            ? `Oops! ${planName} subscription expire ho chuka hai — bina recharge gaadi aage nahi badhegi boss!`
            : `Workspace ka ${planName} subscription expire ho gaya hai.`,
        subtext: isAdmin
            ? "Data kahin nahi gaya, sab safe hai. Turant renew karke Cloud Sync & Pro features unlock karo."
            : "Billing access sirf Admin ke paas hai. Admin ko recharge karne ke liye bol do.",
        ctaLabel: isAdmin ? "Recharge Now" : null,
        ctaAction: "renew",
        dismissible: false,
    };
}

export function formatPortalRoleLabel(role: PortalRole): string {
    return role === "admin" ? "Admin" : "Team User";
}

export function mapTeamRoleToPortalRole(
    teamRole: string | null | undefined
): PortalRole {
    if (teamRole === "owner") return "admin";
    return "user";
}
