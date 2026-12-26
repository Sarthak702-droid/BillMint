"use client";

import { useState } from "react";
import {
    AlertTriangle,
    BellRing,
    CalendarClock,
    Flame,
    Loader2,
    RotateCcw,
    X,
    Zap,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/use-toast";
import { useEntitlement } from "@/hooks/useEntitlement";
import { Link } from "@/i18n/navigation";
import { resumeSubscription } from "@/lib/proStore";
import { buildExpiryBannerCopy } from "@/lib/subscription";

/**
 * Full-width top subscription status notification banner.
 * Flat semantic surfaces aligned to the app container width.
 * Strictly hides payment/recharge/resume CTAs from invited Team Users.
 */
export default function SubscriptionBanner() {
    const {
        authenticated,
        boundUserId,
        tier,
        plan,
        expiresAt,
        daysRemaining,
        graceDaysRemaining,
        subscriptionState,
        cancelAtPeriodEnd,
        expiredPlan,
        portalRole,
        canManageBilling,
    } = useEntitlement();
    const [dismissedKey, setDismissedKey] = useState<string | null>(null);
    const [resuming, setResuming] = useState(false);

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
        cancelAtPeriodEnd,
        expiresAt,
    });

    if (!copy) return null;

    const bannerKey = `${subscriptionState}:${plan}:${cancelAtPeriodEnd ? "c" : "a"}:${daysRemaining ?? "na"}:${graceDaysRemaining ?? "na"}`;
    if (copy.dismissible && dismissedKey === bannerKey) {
        return null;
    }

    const styles =
        copy.severity === "crimson"
            ? "border-b border-red-950 bg-[#8f0e1c] text-white"
            : copy.severity === "red"
              ? "border-b border-red-800 bg-[#d32735] text-white"
              : "border-b border-amber-600/40 bg-amber-400 text-slate-950";

    const badgeStyles =
        copy.severity === "amber"
            ? "border border-slate-950/20 bg-slate-950/10 text-slate-950"
            : "border border-white/25 bg-white/15 text-white";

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

    const handleResume = async () => {
        if (resuming) return;
        setResuming(true);
        try {
            const res = await resumeSubscription({ expectedUserId: boundUserId });
            if (!res.ok) {
                toast({
                    variant: "destructive",
                    title: "Could not resume subscription",
                    description: res.error ?? "Please try again shortly.",
                });
                return;
            }
            toast({
                title: "Subscription resumed",
                description: res.syncFailed
                    ? "Your change was saved, but refreshing plan status failed. Please refresh the page."
                    : "Your plan cancellation has been reversed.",
            });
        } finally {
            setResuming(false);
        }
    };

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
                        className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-sm px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider sm:mt-0 ${badgeStyles}`}
                    >
                        {copy.ctaAction === "resume" ? (
                            <CalendarClock className="h-3 w-3" />
                        ) : copy.severity === "crimson" ? (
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
                    {copy.ctaLabel &&
                        canManageBilling &&
                        portalRole === "admin" &&
                        (copy.ctaAction === "resume" ? (
                            <Button
                                type="button"
                                size="sm"
                                disabled={resuming}
                                onClick={() => void handleResume()}
                                className="h-8 bg-slate-950 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                            >
                                {resuming ? (
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                                )}
                                {copy.ctaLabel}
                            </Button>
                        ) : (
                            <Button
                                asChild
                                size="sm"
                                className={
                                    copy.severity === "amber"
                                        ? "h-8 bg-slate-950 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                                        : "h-8 bg-white px-3 text-xs font-semibold text-[#c41f2d] hover:bg-red-50"
                                }
                            >
                                <Link href={ctaHref}>
                                    <Zap className="mr-1.5 h-3.5 w-3.5" />
                                    {copy.ctaLabel}
                                </Link>
                            </Button>
                        ))}

                    {copy.dismissible && (
                        <button
                            type="button"
                            aria-label="Dismiss reminder"
                            onClick={() => setDismissedKey(bannerKey)}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-sm transition-colors ${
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
