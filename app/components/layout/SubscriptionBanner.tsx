"use client";

import { useState } from "react";
import { AlertTriangle, BellRing, Flame, X, Zap } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { useEntitlement } from "@/hooks/useEntitlement";
import { buildExpiryBannerCopy } from "@/lib/subscription";

/**
 * Full-width Zomato-style top expiry notification banner.
 * - Active (>7 days or lifetime) / Free -> renders nothing.
 * - 4–7 days left -> warm amber reminder bar (dismissible).
 * - 1–3 days left / grace -> urgent red rectangle bar.
 * - Expired -> deep crimson sticky bar.
 * Strictly hides payment/recharge CTA buttons from invited Team Users.
 */
export default function SubscriptionBanner() {
    const {
        authenticated,
        tier,
        plan,
        daysRemaining,
        graceDaysRemaining,
        subscriptionState,
        expiredPlan,
        portalRole,
        canManageBilling,
    } = useEntitlement();
    const [dismissedKey, setDismissedKey] = useState<string | null>(null);

    if (!authenticated) return null;

    const effectiveTier =
        tier === "free" && subscriptionState === "expired"
            ? expiredPlan === "agency"
                ? "agency"
                : "pro"
            : tier;

    const copy = buildExpiryBannerCopy({
        subscriptionState,
        tier: effectiveTier,
        daysRemaining,
        graceDaysRemaining,
        portalRole,
    });

    if (!copy) return null;

    const bannerKey = `${subscriptionState}:${plan}:${daysRemaining ?? "na"}:${graceDaysRemaining ?? "na"}`;
    if (copy.dismissible && dismissedKey === bannerKey) {
        return null;
    }

    const styles =
        copy.severity === "crimson"
            ? "bg-gradient-to-r from-[#8f0e1c] via-[#b81224] to-[#8f0e1c] text-white border-b border-red-950/60"
            : copy.severity === "red"
              ? "bg-gradient-to-r from-[#E23744] via-[#d32735] to-[#c41f2d] text-white border-b border-red-800/40"
              : "bg-gradient-to-r from-amber-500 via-amber-500 to-orange-500 text-slate-950 border-b border-amber-600/30";

    const badgeStyles =
        copy.severity === "amber"
            ? "bg-slate-950/15 text-slate-950 border border-slate-950/20"
            : "bg-white/20 text-white border border-white/30";

    const renewPlan =
        tier === "free" && subscriptionState === "expired" && expiredPlan
            ? expiredPlan
            : plan;
    const ctaHref =
        renewPlan === "agency"
            ? "/pricing?renew=1&plan=agency"
            : renewPlan === "pro_monthly"
              ? "/pricing?renew=1&plan=pro_monthly"
              : "/pricing?renew=1&plan=pro_yearly";

    return (
        <div
            role="alert"
            aria-live="polite"
            data-testid="subscription-expiry-banner"
            className={`print-hidden relative z-[60] w-full ${styles}`}
        >
            <div className="container flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:py-2">
                <div className="flex items-start gap-2.5 sm:items-center">
                    <span
                        className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider sm:mt-0 ${badgeStyles}`}
                    >
                        {copy.severity === "crimson" ? (
                            <AlertTriangle className="h-3 w-3" />
                        ) : copy.severity === "red" ? (
                            <Flame className="h-3 w-3" />
                        ) : (
                            <BellRing className="h-3 w-3" />
                        )}
                        {copy.badge}
                    </span>
                    <div className="min-w-0 leading-snug">
                        <p className="text-xs font-semibold sm:text-[13px]">
                            {copy.headline}
                        </p>
                        <p
                            className={`text-[11px] sm:text-xs ${
                                copy.severity === "amber"
                                    ? "text-slate-900/80"
                                    : "text-white/90"
                            }`}
                        >
                            {copy.subtext}
                        </p>
                    </div>
                </div>

                <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                    {copy.ctaLabel && canManageBilling && portalRole === "admin" && (
                        <Link
                            href={ctaHref}
                            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold shadow-sm transition-transform hover:scale-[1.02] active:scale-[0.98] ${
                                copy.severity === "amber"
                                    ? "bg-slate-950 text-white hover:bg-slate-800"
                                    : "bg-white text-[#E23744] hover:bg-red-50"
                            }`}
                        >
                            <Zap className="h-3.5 w-3.5" />
                            {copy.ctaLabel}
                        </Link>
                    )}

                    {copy.dismissible && (
                        <button
                            type="button"
                            aria-label="Dismiss reminder"
                            onClick={() => setDismissedKey(bannerKey)}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                                copy.severity === "amber"
                                    ? "text-slate-950/75 hover:bg-slate-950/10 hover:text-slate-950"
                                    : "text-white/80 hover:bg-white/15 hover:text-white"
                            }`}
                        >
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
