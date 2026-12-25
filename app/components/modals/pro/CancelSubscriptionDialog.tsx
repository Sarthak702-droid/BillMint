"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CalendarClock, Loader2, ShieldAlert } from "lucide-react";

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/ui/use-toast";
import {
    cancelSubscription,
    formatPlanLabel,
    formatTierLabel,
    type CancellationMode,
    type PlanTier,
    type ProPlanId,
} from "@/lib/proStore";

const REASON_OPTIONS = [
    "Only needed it temporarily",
    "Too expensive right now",
    "Switching to another tool",
    "Missing a feature I need",
    "Other",
] as const;

export type CancelSubscriptionDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    plan: ProPlanId;
    tier: PlanTier;
    expiresAt: string | null;
    isLifetime: boolean;
    isReadOnlyGrace: boolean;
    cancelAtPeriodEnd: boolean;
    expectedUserId?: string | null;
    initialMode?: CancellationMode;
    onCompleted?: (result: { mode: CancellationMode; expiresAt: string | null }) => void;
};

function formatDate(iso: string | null): string {
    if (!iso) return "the end of your current period";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "the end of your current period";
    return dt.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
    });
}

export default function CancelSubscriptionDialog({
    open,
    onOpenChange,
    plan,
    tier,
    expiresAt,
    isLifetime,
    isReadOnlyGrace,
    cancelAtPeriodEnd,
    expectedUserId,
    initialMode,
    onCompleted,
}: CancelSubscriptionDialogProps) {
    const canSchedulePeriodEnd = !isLifetime && !isReadOnlyGrace && !cancelAtPeriodEnd;
    const defaultMode: CancellationMode =
        initialMode === "immediate" || !canSchedulePeriodEnd
            ? "immediate"
            : "period_end";

    const [mode, setMode] = useState<CancellationMode>(defaultMode);
    const [reasonPreset, setReasonPreset] = useState<string>("");
    const [customReason, setCustomReason] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [openedForUserId, setOpenedForUserId] = useState<string | null>(expectedUserId ?? null);
    const wasOpenRef = useRef(false);

    useEffect(() => {
        if (open && !wasOpenRef.current) {
            setOpenedForUserId(expectedUserId ?? null);
            setMode(
                initialMode === "immediate" || !canSchedulePeriodEnd
                    ? "immediate"
                    : "period_end"
            );
            setReasonPreset("");
            setCustomReason("");
            setError(null);
            setSubmitting(false);
        }
        wasOpenRef.current = open;
    }, [open, initialMode, canSchedulePeriodEnd, expectedUserId]);

    useEffect(() => {
        if (!open) return;
        const nextUserId = expectedUserId ?? null;
        if (openedForUserId !== nextUserId) {
            onOpenChange(false);
        }
    }, [open, expectedUserId, openedForUserId, onOpenChange]);

    const handleConfirm = async () => {
        setError(null);
        setSubmitting(true);

        const resolvedReason =
            reasonPreset === "Other"
                ? customReason.trim()
                : reasonPreset || customReason.trim();

        try {
            const result = await cancelSubscription({
                mode,
                reason: resolvedReason || undefined,
                expectedUserId: openedForUserId,
            });

            if (!result.ok) {
                setError(
                    result.error ?? "Could not cancel your subscription right now."
                );
                return;
            }

            if (result.syncFailed) {
                toast({
                    title:
                        result.mode === "immediate"
                            ? "Subscription cancelled"
                            : "Cancellation scheduled",
                    description:
                        "Your change was saved, but refreshing plan status failed. Please refresh the page.",
                });
            } else if (result.mode === "immediate") {
                toast({
                    title: "Subscription cancelled",
                    description:
                        "Your workspace has switched to the Free plan. All your invoices remain safe.",
                });
            } else {
                toast({
                    title: "Cancellation scheduled",
                    description: `You keep full ${formatTierLabel(tier)} access until ${formatDate(
                        result.expiresAt ?? expiresAt
                    )}. You can resume anytime before then.`,
                });
            }

            onOpenChange(false);
            onCompleted?.({
                mode: result.mode ?? mode,
                expiresAt: result.expiresAt ?? expiresAt,
            });
        } finally {
            setSubmitting(false);
        }
    };

    const endDate = formatDate(expiresAt);

    return (
        <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
            <DialogContent
                data-testid="cancel-subscription-dialog"
                className="border-border bg-card text-foreground sm:max-w-[460px]"
            >
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-lg font-semibold">
                        <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                        Cancel {formatTierLabel(tier)} Subscription
                    </DialogTitle>
                    <DialogDescription className="text-sm text-muted-foreground">
                        Current plan:{" "}
                        <span className="font-medium text-foreground">
                            {formatPlanLabel(plan)}
                        </span>
                        {!isLifetime && expiresAt ? ` · Valid until ${endDate}` : ""}.
                        All your invoices and local data stay safe.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                    {isLifetime && (
                        <div className="rounded-xl border border-amber-300/70 bg-amber-50/80 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                            <strong>Note:</strong> Founding Lifetime is a one-time
                            purchase with zero recurring charges. Cancelling immediately
                            will permanently revoke your lifetime license key.
                        </div>
                    )}

                    {isReadOnlyGrace && (
                        <div className="rounded-xl border border-amber-300/70 bg-amber-50/80 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                            Your billing period has already ended and the workspace is in
                            read-only grace mode. Cancelling now will immediately end
                            grace access and switch you to Free.
                        </div>
                    )}

                    {canSchedulePeriodEnd && (
                        <div
                            role="radiogroup"
                            aria-labelledby="cancel-mode-label"
                            className="space-y-2"
                        >
                            <Label
                                id="cancel-mode-label"
                                className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                            >
                                When should cancellation take effect?
                            </Label>

                            <label
                                data-testid="cancel-mode-period-end"
                                className={`flex w-full cursor-pointer items-start gap-3 rounded-xl border p-3 text-left transition-colors has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 ${
                                    mode === "period_end"
                                        ? "border-emerald-600 bg-emerald-50/60 dark:border-emerald-500 dark:bg-emerald-950/30"
                                        : "border-border bg-background hover:bg-muted/50"
                                }`}
                            >
                                <input
                                    type="radio"
                                    name="cancellation-mode"
                                    value="period_end"
                                    checked={mode === "period_end"}
                                    disabled={submitting}
                                    onChange={() => setMode("period_end")}
                                    className="sr-only"
                                />
                                <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                <div className="min-w-0">
                                    <p className="text-sm font-semibold text-foreground">
                                        At end of billing period{" "}
                                        <span className="ml-1 rounded bg-emerald-600/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                            Recommended
                                        </span>
                                    </p>
                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                        Keep full {formatTierLabel(tier)} features until{" "}
                                        {endDate}. You can resume anytime before expiry.
                                    </p>
                                </div>
                            </label>

                            <label
                                data-testid="cancel-mode-immediate"
                                className={`flex w-full cursor-pointer items-start gap-3 rounded-xl border p-3 text-left transition-colors has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 ${
                                    mode === "immediate"
                                        ? "border-destructive bg-destructive/10"
                                        : "border-border bg-background hover:bg-muted/50"
                                }`}
                            >
                                <input
                                    type="radio"
                                    name="cancellation-mode"
                                    value="immediate"
                                    checked={mode === "immediate"}
                                    disabled={submitting}
                                    onChange={() => setMode("immediate")}
                                    className="sr-only"
                                />
                                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                                <div className="min-w-0">
                                    <p className="text-sm font-semibold text-foreground">
                                        Cancel immediately
                                    </p>
                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                        Revoke paid access right now and drop to the Free
                                        plan immediately. Remaining time is forfeited.
                                    </p>
                                </div>
                            </label>
                        </div>
                    )}

                    <div className="space-y-1.5">
                        <Label htmlFor="cancel-reason-select" className="text-sm">
                            Reason{" "}
                            <span className="font-normal text-muted-foreground">
                                (optional)
                            </span>
                        </Label>
                        <Select
                            value={reasonPreset}
                            onValueChange={setReasonPreset}
                            disabled={submitting}
                        >
                            <SelectTrigger id="cancel-reason-select">
                                <SelectValue placeholder="Tell us why you're leaving…" />
                            </SelectTrigger>
                            <SelectContent>
                                {REASON_OPTIONS.map((opt) => (
                                    <SelectItem key={opt} value={opt}>
                                        {opt}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        {reasonPreset === "Other" && (
                            <Input
                                placeholder="Share a short note (optional)"
                                value={customReason}
                                maxLength={300}
                                disabled={submitting}
                                onChange={(e) => setCustomReason(e.target.value)}
                            />
                        )}
                    </div>

                    {mode === "immediate" && (
                        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                            This revokes your active license key immediately. Cloud Sync,
                            Auto Reminders, and Team features pause right away until you
                            subscribe again.
                        </div>
                    )}

                    {error && (
                        <p
                            role="alert"
                            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
                        >
                            {error}
                        </p>
                    )}
                </div>

                <DialogFooter className="gap-2 sm:gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        disabled={submitting}
                        onClick={() => onOpenChange(false)}
                    >
                        Keep Subscription
                    </Button>
                    <Button
                        type="button"
                        variant="destructive"
                        data-testid="confirm-cancel-subscription"
                        disabled={submitting}
                        onClick={() => void handleConfirm()}
                    >
                        {submitting ? (
                            <>
                                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                Cancelling…
                            </>
                        ) : mode === "immediate" ? (
                            "End Access Immediately"
                        ) : (
                            "Confirm Cancellation"
                        )}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
