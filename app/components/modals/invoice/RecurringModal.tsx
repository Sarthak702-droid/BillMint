"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    CalendarClock,
    Loader2,
    Pause,
    Play,
    Plus,
    Repeat,
    Trash2,
    Zap,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/use-toast";
import { formatINR, formatNumberWithCommas } from "@/lib/helpers";
import { getInvoiceTotal } from "@/lib/invoiceTracker";
import {
    createRecurringScheduleApi,
    deleteRecurringScheduleApi,
    formatRecurringFrequency,
    getTodayIstDateString,
    listRecurringSchedules,
    type RecurringFrequency,
    type RecurringSchedule,
    triggerRecurringScheduleNowApi,
    updateRecurringScheduleApi,
} from "@/lib/recurring";
import type { InvoiceType } from "@/types";

export type RecurringModalProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    invoices: InvoiceType[];
    currentDraft?: InvoiceType;
    expectedUserId?: string | null;
    onInvoiceGenerated: (
        invoice: InvoiceType,
        expectedUserId?: string | null
    ) => Promise<{ ok: boolean; error?: string }>;
};

function formatAmount(invoice: InvoiceType): string {
    const amount = getInvoiceTotal(invoice);
    const currency = (invoice?.details?.currency || "INR").toUpperCase();
    if (currency === "INR") return formatINR(amount);
    return `${currency} ${formatNumberWithCommas(amount)}`;
}

function getSourceLabel(invoice: InvoiceType, index: number): string {
    const num = invoice?.details?.invoiceNumber?.trim() || `Draft #${index + 1}`;
    const client = invoice?.receiver?.name?.trim() || "Unnamed client";
    return `${num} — ${client} (${formatAmount(invoice)})`;
}

// Persists in-flight schedule mutation flags across close/reopen so delayed
// Generate Now calls cannot be double-triggered after reopening the modal.
const IN_FLIGHT_SCHEDULE_OPS = new Map<string, number>();
const IN_FLIGHT_LISTENERS = new Set<(userId: string | null | undefined) => void>();

function notifyInFlightListeners(userId: string | null | undefined) {
    for (const listener of IN_FLIGHT_LISTENERS) {
        listener(userId);
    }
}

function getInFlightKey(userId: string | null | undefined, scheduleId: string): string {
    return `${userId ?? "anon"}:${scheduleId}`;
}

function readInFlightPendingMap(userId: string | null | undefined): Record<string, boolean> {
    const map: Record<string, boolean> = {};
    const prefix = `${userId ?? "anon"}:`;
    for (const [k, count] of IN_FLIGHT_SCHEDULE_OPS.entries()) {
        if (count > 0 && k.startsWith(prefix)) {
            map[k.slice(prefix.length)] = true;
        }
    }
    return map;
}

export default function RecurringModal({
    open,
    onOpenChange,
    invoices,
    currentDraft,
    expectedUserId,
    onInvoiceGenerated,
}: RecurringModalProps) {
    const [schedules, setSchedules] = useState<RecurringSchedule[]>([]);
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [creating, setCreating] = useState(false);
    const [pendingIds, setPendingIds] = useState<Record<string, boolean>>({});
    const refreshSeqRef = useRef(0);
    const mutationDuringRefreshRef = useRef(false);
    const openRef = useRef(open);
    openRef.current = open;
    const expectedUserIdRef = useRef(expectedUserId);
    expectedUserIdRef.current = expectedUserId;

    const setSchedulePending = useCallback((id: string, pending: boolean) => {
        const userId = expectedUserIdRef.current;
        const opKey = getInFlightKey(userId, id);
        if (pending) {
            IN_FLIGHT_SCHEDULE_OPS.set(opKey, (IN_FLIGHT_SCHEDULE_OPS.get(opKey) ?? 0) + 1);
        } else {
            const remaining = (IN_FLIGHT_SCHEDULE_OPS.get(opKey) ?? 1) - 1;
            if (remaining <= 0) {
                IN_FLIGHT_SCHEDULE_OPS.delete(opKey);
            } else {
                IN_FLIGHT_SCHEDULE_OPS.set(opKey, remaining);
            }
        }
        notifyInFlightListeners(userId);
    }, []);

    const templateOptions = useMemo(() => {
        const list: Array<{ id: string; label: string; invoice: InvoiceType }> = [];
        const seenKeys = new Map<string, number>();
        invoices.forEach((inv, idx) => {
            const num = inv.details?.invoiceNumber?.trim() || "";
            const recId = inv.details?.recurringScheduleId?.trim() || "";
            const clientId = inv.details?.clientInvoiceId?.trim() || "";
            const baseKey = clientId
                ? `cid:${clientId}`
                : recId
                  ? `rec:${recId}:${num}`
                  : num
                    ? `num:${num}`
                    : `anon:${inv.receiver?.name?.trim() || ""}:${inv.details?.invoiceDate || ""}:${getInvoiceTotal(inv)}`;
            const dupCount = seenKeys.get(baseKey) ?? 0;
            seenKeys.set(baseKey, dupCount + 1);
            const key = dupCount === 0 ? `saved:${baseKey}` : `saved:${baseKey}:dup${dupCount}`;
            list.push({
                id: key,
                label: getSourceLabel(inv, idx),
                invoice: inv,
            });
        });
        if (currentDraft && (currentDraft.receiver?.name?.trim() || (currentDraft.details?.items?.length ?? 0) > 0)) {
            list.unshift({
                id: "current-draft",
                label: `Current Builder Draft — ${currentDraft.receiver?.name?.trim() || "Client"} (${formatAmount(currentDraft)})`,
                invoice: currentDraft,
            });
        }
        return list;
    }, [invoices, currentDraft]);

    const [selectedSourceId, setSelectedSourceId] = useState<string>("");
    const [frequency, setFrequency] = useState<RecurringFrequency>("monthly");
    const [invoicePrefix, setInvoicePrefix] = useState<string>("RET");
    const [dueDaysAfterIssue, setDueDaysAfterIssue] = useState<string>("15");
    const [nextRunDate, setNextRunDate] = useState<string>(() =>
        getTodayIstDateString()
    );
    const [endDate, setEndDate] = useState<string>("");
    const [autoEmail, setAutoEmail] = useState<boolean>(false);

    useEffect(() => {
        if (!open) return;
        if (!selectedSourceId || !templateOptions.some((o) => o.id === selectedSourceId)) {
            setSelectedSourceId(templateOptions[0]?.id ?? "");
        }
    }, [open, selectedSourceId, templateOptions]);

    const refreshSchedules = useCallback(async () => {
        const requestSeq = ++refreshSeqRef.current;
        const accountAtStart = expectedUserIdRef.current;
        mutationDuringRefreshRef.current = false;
        setLoading(true);
        setLoadError(null);
        const res = await listRecurringSchedules(accountAtStart);
        if (
            requestSeq !== refreshSeqRef.current ||
            accountAtStart !== expectedUserIdRef.current
        ) {
            return;
        }
        if (mutationDuringRefreshRef.current) {
            mutationDuringRefreshRef.current = false;
            if (openRef.current) {
                void refreshSchedules();
            } else {
                setLoading(false);
            }
            return;
        }
        if (res.ok && res.schedules) {
            setSchedules(res.schedules);
        } else {
            setLoadError(res.error ?? "Could not load recurring schedules.");
        }
        setLoading(false);
    }, []);

    useEffect(() => {
        refreshSeqRef.current += 1;
        mutationDuringRefreshRef.current = false;
        setSchedules([]);
        setLoadError(null);
        setPendingIds(readInFlightPendingMap(expectedUserId));
        if (open) {
            void refreshSchedules();
        }
        const listener = (changedUserId: string | null | undefined) => {
            if ((changedUserId ?? "anon") !== (expectedUserId ?? "anon")) return;
            const nextMap = readInFlightPendingMap(expectedUserId);
            setPendingIds((prev) => {
                const hadCompleted = Object.keys(prev).some((id) => !nextMap[id]);
                if (hadCompleted && openRef.current) {
                    mutationDuringRefreshRef.current = true;
                    void refreshSchedules();
                }
                return nextMap;
            });
        };
        IN_FLIGHT_LISTENERS.add(listener);
        return () => {
            IN_FLIGHT_LISTENERS.delete(listener);
        };
    }, [open, expectedUserId, refreshSchedules]);

    const handleCreate = async (e: React.FormEvent) => {
        e.preventDefault();
        const chosen = templateOptions.find((o) => o.id === selectedSourceId);
        if (!chosen) {
            toast({
                variant: "destructive",
                title: "Select a template invoice",
                description:
                    "Save an invoice or fill out the builder draft first to turn it into a recurring retainer.",
            });
            return;
        }

        const cleanPrefix = invoicePrefix.trim();
        if (!/^[A-Za-z0-9_-]{1,24}$/.test(cleanPrefix)) {
            toast({
                variant: "destructive",
                title: "Invalid invoice prefix",
                description:
                    "Use 1-24 letters, numbers, hyphens, or underscores (e.g. RET).",
            });
            return;
        }

        const dueDays = Math.max(0, Math.min(365, Math.trunc(Number(dueDaysAfterIssue) || 0)));

        const capturedUserId = expectedUserIdRef.current;
        if (!capturedUserId) {
            toast({
                variant: "destructive",
                title: "Account not ready",
                description: "Wait for account session binding to complete and try again.",
            });
            return;
        }

        setCreating(true);
        try {
            const res = await createRecurringScheduleApi(
                {
                    frequency,
                    invoicePrefix: cleanPrefix,
                    dueDaysAfterIssue: dueDays,
                    nextRunDate,
                    endDate: endDate.trim() ? endDate.trim() : null,
                    autoEmail,
                    templateInvoice: JSON.parse(JSON.stringify(chosen.invoice)) as InvoiceType,
                },
                capturedUserId
            );

            if (!res.ok || !res.schedule) {
                toast({
                    variant: "destructive",
                    title: "Could not create schedule",
                    description: res.error ?? "Please try again.",
                });
                return;
            }

            if (capturedUserId !== expectedUserIdRef.current) {
                return;
            }

            mutationDuringRefreshRef.current = true;
            setSchedules((prev) => [res.schedule!, ...prev.filter((s) => s.id !== res.schedule!.id)]);
            toast({
                title: "Recurring schedule created",
                description: `${res.schedule.clientName} (${formatRecurringFrequency(res.schedule.frequency)}) starting ${res.schedule.nextRunDate}.`,
            });
        } finally {
            setCreating(false);
        }
    };

    const handleToggleStatus = async (schedule: RecurringSchedule) => {
        const capturedUserId = expectedUserIdRef.current ?? schedule.userId;
        const targetStatus = schedule.status === "paused" ? "active" : "paused";
        setSchedulePending(schedule.id, true);
        try {
            const res = await updateRecurringScheduleApi(
                schedule.id,
                { status: targetStatus },
                capturedUserId
            );
            if (!res.ok || !res.schedule) {
                toast({
                    variant: "destructive",
                    title: "Could not update schedule",
                    description: res.error ?? "Please try again.",
                });
                return;
            }
            if (
                expectedUserIdRef.current &&
                capturedUserId !== expectedUserIdRef.current
            ) {
                return;
            }
            mutationDuringRefreshRef.current = true;
            setSchedules((prev) =>
                prev.map((s) => (s.id === schedule.id ? res.schedule! : s))
            );
            toast({
                title:
                    targetStatus === "paused"
                        ? "Schedule paused"
                        : "Schedule resumed",
                description: schedule.clientName,
            });
        } finally {
            setSchedulePending(schedule.id, false);
        }
    };

    const handleGenerateNow = async (schedule: RecurringSchedule) => {
        const capturedUserId = expectedUserIdRef.current ?? schedule.userId;
        setSchedulePending(schedule.id, true);
        try {
            const res = await triggerRecurringScheduleNowApi(
                schedule.id,
                capturedUserId
            );

            if (!res.ok || !res.schedule || !res.generatedInvoice) {
                toast({
                    variant: "destructive",
                    title: "Could not generate invoice",
                    description: res.error ?? "Please try again.",
                });
                return;
            }

            const ownerUserId = res.userId ?? res.schedule.userId ?? capturedUserId;
            const savedLocally = await onInvoiceGenerated(
                res.generatedInvoice,
                ownerUserId
            );
            if (
                expectedUserIdRef.current &&
                capturedUserId !== expectedUserIdRef.current
            ) {
                return;
            }
            mutationDuringRefreshRef.current = true;
            setSchedules((prev) =>
                prev.map((s) => (s.id === schedule.id ? res.schedule! : s))
            );
            toast({
                title: `Generated ${res.generatedInvoice.details.invoiceNumber}`,
                description: savedLocally.ok
                    ? `Added to Invoice Tracker. Next run: ${res.schedule.nextRunDate}.`
                    : `Generated in cloud (${savedLocally.error ?? "local save pending"}).`,
            });
        } finally {
            setSchedulePending(schedule.id, false);
        }
    };

    const handleDelete = async (schedule: RecurringSchedule) => {
        const capturedUserId = expectedUserIdRef.current ?? schedule.userId;
        setSchedulePending(schedule.id, true);
        try {
            const res = await deleteRecurringScheduleApi(
                schedule.id,
                capturedUserId
            );
            if (!res.ok) {
                toast({
                    variant: "destructive",
                    title: "Could not delete schedule",
                    description: res.error ?? "Please try again.",
                });
                return;
            }
            if (
                expectedUserIdRef.current &&
                capturedUserId !== expectedUserIdRef.current
            ) {
                return;
            }
            mutationDuringRefreshRef.current = true;
            setSchedules((prev) => prev.filter((s) => s.id !== schedule.id));
            toast({
                title: "Recurring schedule removed",
                description: schedule.clientName,
            });
        } finally {
            setSchedulePending(schedule.id, false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-2xl overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Repeat className="h-5 w-5 text-emerald-600" />
                        Recurring Retainer Invoices
                    </DialogTitle>
                    <DialogDescription>
                        Automatically issue GST or Non-GST invoices on a weekly,
                        monthly, quarterly, or yearly schedule and sync them to
                        your tracker.
                    </DialogDescription>
                </DialogHeader>

                {/* New Schedule Form */}
                <form
                    onSubmit={handleCreate}
                    className="space-y-4 rounded-xl border border-border bg-muted/30 p-4"
                >
                    <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                        <Plus className="h-4 w-4 text-emerald-600" />
                        New Retainer Schedule
                    </div>

                    <div className="space-y-1.5">
                        <Label htmlFor="recurring-template">Template Invoice</Label>
                        <Select
                            value={selectedSourceId}
                            onValueChange={setSelectedSourceId}
                            disabled={templateOptions.length === 0}
                        >
                            <SelectTrigger id="recurring-template">
                                <SelectValue
                                    placeholder={
                                        templateOptions.length === 0
                                            ? "Save an invoice first"
                                            : "Choose an invoice template"
                                    }
                                />
                            </SelectTrigger>
                            <SelectContent>
                                {templateOptions.map((opt) => (
                                    <SelectItem key={opt.id} value={opt.id}>
                                        {opt.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                        <div className="space-y-1.5">
                            <Label htmlFor="recurring-frequency">Frequency</Label>
                            <Select
                                value={frequency}
                                onValueChange={(v) =>
                                    setFrequency(v as RecurringFrequency)
                                }
                            >
                                <SelectTrigger id="recurring-frequency">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="weekly">Weekly</SelectItem>
                                    <SelectItem value="monthly">Monthly</SelectItem>
                                    <SelectItem value="quarterly">Quarterly</SelectItem>
                                    <SelectItem value="yearly">Yearly</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="recurring-prefix">Number Prefix</Label>
                            <Input
                                id="recurring-prefix"
                                value={invoicePrefix}
                                onChange={(e) => setInvoicePrefix(e.target.value)}
                                placeholder="RET"
                                maxLength={24}
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="recurring-due-days">
                                Payment Terms (Days)
                            </Label>
                            <Input
                                id="recurring-due-days"
                                type="number"
                                min={0}
                                max={365}
                                value={dueDaysAfterIssue}
                                onChange={(e) => setDueDaysAfterIssue(e.target.value)}
                            />
                        </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <Label htmlFor="recurring-next-run">Next Run Date</Label>
                            <Input
                                id="recurring-next-run"
                                type="date"
                                value={nextRunDate}
                                onChange={(e) => setNextRunDate(e.target.value)}
                                required
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="recurring-end-date">
                                End Date (Optional)
                            </Label>
                            <Input
                                id="recurring-end-date"
                                type="date"
                                value={endDate}
                                onChange={(e) => setEndDate(e.target.value)}
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <label
                            htmlFor="recurring-auto-email"
                            className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"
                        >
                            <Switch
                                id="recurring-auto-email"
                                checked={autoEmail}
                                onCheckedChange={setAutoEmail}
                            />
                            <span>
                                Flag for automatic client email on generation
                            </span>
                        </label>

                        <Button
                            type="submit"
                            variant="brand"
                            size="sm"
                            disabled={creating || templateOptions.length === 0}
                        >
                            {creating ? (
                                <>
                                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                    Creating…
                                </>
                            ) : (
                                <>
                                    <CalendarClock className="mr-1.5 h-4 w-4" />
                                    Create Schedule
                                </>
                            )}
                        </Button>
                    </div>
                </form>

                {/* Active Schedules List */}
                <div className="space-y-3">
                    <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-foreground">
                            Saved Schedules ({schedules.length})
                        </h3>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => void refreshSchedules()}
                            disabled={loading}
                        >
                            {loading ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                                "Refresh"
                            )}
                        </Button>
                    </div>

                    {loadError && (
                        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                            {loadError}
                        </div>
                    )}

                    {loading && schedules.length === 0 ? (
                        <div className="py-6 text-center text-sm text-muted-foreground">
                            Loading recurring schedules…
                        </div>
                    ) : schedules.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
                            No recurring retainer schedules yet. Create one above
                            from any saved invoice.
                        </div>
                    ) : (
                        <div className="space-y-2.5">
                            {schedules.map((sched) => {
                                const isBusy = Boolean(pendingIds[sched.id]);
                                return (
                                    <div
                                        key={sched.id}
                                        className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 sm:flex-row sm:items-center sm:justify-between"
                                    >
                                        <div className="min-w-0 space-y-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="truncate text-sm font-semibold text-foreground">
                                                    {sched.clientName}
                                                </span>
                                                <Badge
                                                    variant={
                                                        sched.status === "active"
                                                            ? "default"
                                                            : "secondary"
                                                    }
                                                    className={
                                                        sched.status === "active"
                                                            ? "bg-emerald-600 text-white"
                                                            : ""
                                                    }
                                                >
                                                    {sched.status}
                                                </Badge>
                                                <span className="text-xs font-medium text-muted-foreground">
                                                    {formatRecurringFrequency(
                                                        sched.frequency
                                                    )}
                                                </span>
                                            </div>
                                            <p className="text-xs text-muted-foreground">
                                                {formatAmount(sched.templateInvoice)} ·
                                                Next run:{" "}
                                                <span className="font-medium text-foreground">
                                                    {sched.nextRunDate}
                                                </span>{" "}
                                                · Issued:{" "}
                                                <span className="tabular-nums">
                                                    {sched.generatedCount}
                                                </span>
                                                {sched.lastGeneratedInvoiceNumber
                                                    ? ` (Last: ${sched.lastGeneratedInvoiceNumber})`
                                                    : ""}
                                            </p>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {sched.status === "active" && (
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="outline"
                                                    disabled={isBusy}
                                                    onClick={() =>
                                                        void handleGenerateNow(
                                                            sched
                                                        )
                                                    }
                                                >
                                                    {isBusy ? (
                                                        <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                                                    ) : (
                                                        <Zap className="mr-1 h-3.5 w-3.5 text-emerald-600" />
                                                    )}
                                                    Generate Now
                                                </Button>
                                            )}

                                            {sched.status !== "completed" && (
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="ghost"
                                                    disabled={isBusy}
                                                    aria-label={
                                                        sched.status === "paused"
                                                            ? `Resume schedule for ${sched.clientName}`
                                                            : `Pause schedule for ${sched.clientName}`
                                                    }
                                                    onClick={() =>
                                                        void handleToggleStatus(
                                                            sched
                                                        )
                                                    }
                                                >
                                                    {sched.status === "paused" ? (
                                                        <>
                                                            <Play className="mr-1 h-3.5 w-3.5" />
                                                            Resume
                                                        </>
                                                    ) : (
                                                        <>
                                                            <Pause className="mr-1 h-3.5 w-3.5" />
                                                            Pause
                                                        </>
                                                    )}
                                                </Button>
                                            )}

                                            <Button
                                                type="button"
                                                size="icon"
                                                variant="ghost"
                                                className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                                disabled={isBusy}
                                                aria-label={`Delete schedule for ${sched.clientName}`}
                                                onClick={() =>
                                                    void handleDelete(sched)
                                                }
                                            >
                                                <Trash2 className="h-4 w-4" />
                                            </Button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
