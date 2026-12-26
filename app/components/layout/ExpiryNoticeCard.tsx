"use client";

import { AlertTriangle, BellRing, CalendarClock, Flame, Loader2, RotateCcw, Zap } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { ExpiryBannerCopy } from "@/lib/subscription";
import { cn } from "@/lib/utils";

type ExpiryNoticeCardProps = {
    copy: ExpiryBannerCopy;
    resuming?: boolean;
    onResume?: () => void;
    onRecharge?: () => void;
    className?: string;
};

/**
 * Shared flat inline notice for subscription expiry, grace, and cancellation.
 * Reused across Pricing and Admin Console so both surfaces stay consistent.
 */
export default function ExpiryNoticeCard({
    copy,
    resuming = false,
    onResume,
    onRecharge,
    className,
}: ExpiryNoticeCardProps) {
    const toneClass =
        copy.severity === "amber"
            ? "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100"
            : copy.severity === "crimson"
              ? "border-red-900 bg-red-950 text-red-50 dark:border-red-800"
              : "border-red-300 bg-red-50 text-red-950 dark:border-red-900 dark:bg-red-950/50 dark:text-red-100";

    const Icon =
        copy.ctaAction === "resume"
            ? CalendarClock
            : copy.severity === "crimson"
              ? AlertTriangle
              : copy.severity === "red"
                ? Flame
                : BellRing;

    return (
        <Card className={cn("border shadow-none", toneClass, className)}>
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5 sm:items-center">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" />
                    <div>
                        <p className="text-sm font-semibold">{copy.headline}</p>
                        <p className="mt-0.5 text-xs opacity-85">{copy.subtext}</p>
                    </div>
                </div>

                {copy.ctaAction === "resume" && onResume ? (
                    <Button
                        type="button"
                        size="sm"
                        disabled={resuming}
                        variant="default"
                        onClick={onResume}
                        className="shrink-0"
                    >
                        {resuming ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        Resume Plan
                    </Button>
                ) : onRecharge ? (
                    <Button
                        type="button"
                        size="sm"
                        variant={copy.severity === "amber" ? "default" : "destructive"}
                        onClick={onRecharge}
                        className="shrink-0"
                    >
                        <Zap className="mr-1.5 h-3.5 w-3.5" />
                        Recharge Now
                    </Button>
                ) : null}
            </CardContent>
        </Card>
    );
}
