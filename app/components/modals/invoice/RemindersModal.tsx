"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
    BellRing,
    Check,
    ExternalLink,
    Loader2,
    Mail,
    MessageCircle,
    Play,
    Save,
    X,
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { Link } from "@/i18n/navigation";
import { PRIVACY_NOTICE_VERSION } from "@/lib/legal";
import {
    DEFAULT_REMINDER_SETTINGS,
    fetchRemindersDashboard,
    formatTriggerLabel,
    isSafeWhatsappUrl,
    runRemindersNow,
    saveReminderSettings,
    updateReminderLogStatus,
    type ReminderDashboardSummary,
    type ReminderLogEntry,
    type ReminderSettings,
} from "@/lib/reminders";

type RemindersModalProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    expectedUserId: string;
};

function statusBadgeVariant(status: ReminderLogEntry["status"]): string {
    switch (status) {
        case "sent":
            return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800";
        case "queued_whatsapp":
            return "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800";
        case "failed":
            return "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800";
        case "dismissed":
            return "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";
        default:
            return "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800";
    }
}

function formatStatusLabel(status: ReminderLogEntry["status"]): string {
    switch (status) {
        case "sent":
            return "Sent";
        case "queued_whatsapp":
            return "Queued · WhatsApp";
        case "failed":
            return "Failed";
        case "dismissed":
            return "Dismissed";
        default:
            return "Pending";
    }
}

export default function RemindersModal({
    open,
    onOpenChange,
    expectedUserId,
}: RemindersModalProps) {
    const { toast } = useToast();
    const [tab, setTab] = useState<"rules" | "queue">("rules");
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [running, setRunning] = useState(false);
    const [busyLogId, setBusyLogId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const [settings, setSettings] = useState<ReminderSettings>({
        ...DEFAULT_REMINDER_SETTINGS,
    });
    const [logs, setLogs] = useState<ReminderLogEntry[]>([]);
    const [reminderConsent, setReminderConsent] = useState(false);
    const [wasEnabledOnLoad, setWasEnabledOnLoad] = useState(false);
    const [summary, setSummary] = useState<ReminderDashboardSummary>({
        queuedWhatsappCount: 0,
        sentTodayCount: 0,
        failedCount: 0,
        eligibleInvoicesCount: 0,
    });

    const loadDashboard = useCallback(async () => {
        setLoading(true);
        setError(null);
        const res = await fetchRemindersDashboard(expectedUserId);
        if (!res.ok) {
            setError(res.error ?? "Could not load payment reminders.");
            setLoading(false);
            return;
        }
        if (res.userId && res.userId !== expectedUserId) {
            setError("Signed-in account changed. Close and reopen Reminders.");
            setLoading(false);
            return;
        }
        if (res.settings) {
            setSettings(res.settings);
            setWasEnabledOnLoad(res.settings.enabled);
            setReminderConsent(res.settings.enabled);
        }
        setLogs(res.logs ?? []);
        if (res.summary) setSummary(res.summary);
        setLoading(false);
    }, [expectedUserId]);

    useEffect(() => {
        if (!open) return;
        void loadDashboard();
    }, [open, loadDashboard]);

    const queuedWhatsapp = useMemo(
        () => logs.filter((l) => l.status === "queued_whatsapp"),
        [logs]
    );
    const historyLogs = useMemo(
        () => logs.filter((l) => l.status !== "queued_whatsapp"),
        [logs]
    );

    const handleSave = async () => {
        if (settings.enabled && !wasEnabledOnLoad && !reminderConsent) {
            setError(
                "Please confirm recipient consent before enabling automated payment reminders."
            );
            return;
        }
        setSaving(true);
        setError(null);
        const res = await saveReminderSettings(
            {
                enabled: settings.enabled,
                emailEnabled: settings.emailEnabled,
                whatsappEnabled: settings.whatsappEnabled,
                remindBeforeDays: Math.min(
                    30,
                    Math.max(0, Math.trunc(settings.remindBeforeDays))
                ),
                remindOnDueDate: settings.remindOnDueDate,
                overdueIntervalDays: Math.min(
                    30,
                    Math.max(1, Math.trunc(settings.overdueIntervalDays))
                ),
                maxRemindersPerInvoice: Math.min(
                    20,
                    Math.max(1, Math.trunc(settings.maxRemindersPerInvoice))
                ),
                customNote: settings.customNote.slice(0, 400),
            },
            expectedUserId
        );
        setSaving(false);
        if (!res.ok) {
            setError(res.error ?? "Could not save reminder rules.");
            return;
        }
        if (res.settings) {
            setSettings(res.settings);
            setWasEnabledOnLoad(res.settings.enabled);
        }
        void fetch("/api/consent", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                purpose: "payment_reminders",
                accepted: settings.enabled,
                action: settings.enabled ? "granted" : "withdrawn",
                noticeVersion: PRIVACY_NOTICE_VERSION,
                source: "reminders_modal",
            }),
        }).catch(() => undefined);
        toast({
            title: "Reminder rules saved",
            description: settings.enabled
                ? "Daily automatic reminders are enabled for overdue and upcoming invoices."
                : "Rules saved. Automatic daily reminders are currently paused.",
        });
    };

    const handleRunNow = async () => {
        setRunning(true);
        setError(null);
        const res = await runRemindersNow({}, expectedUserId);
        setRunning(false);
        if (!res.ok) {
            setError(res.error ?? "Could not run payment reminders.");
            return;
        }
        toast({
            title: "Reminders processed",
            description: `${res.emailsSent ?? 0} email sent · ${res.whatsappQueued ?? 0} WhatsApp queued · ${res.skippedCount ?? 0} skipped`,
        });
        await loadDashboard();
        if ((res.whatsappQueued ?? 0) > 0) {
            setTab("queue");
        }
    };

    const handleUpdateLogStatus = async (
        id: string,
        status: "sent" | "dismissed"
    ) => {
        setBusyLogId(id);
        setError(null);
        const res = await updateReminderLogStatus(id, status, expectedUserId);
        setBusyLogId(null);
        if (!res.ok || !res.log) {
            setError(res.error ?? "Could not update reminder status.");
            return;
        }
        setLogs((prev) => prev.map((entry) => (entry.id === id ? res.log! : entry)));
        setSummary((prev) => ({
            ...prev,
            queuedWhatsappCount: Math.max(0, prev.queuedWhatsappCount - 1),
            sentTodayCount:
                status === "sent" ? prev.sentTodayCount + 1 : prev.sentTodayCount,
        }));
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[calc(100vw-1.5rem)] max-w-2xl max-h-[90vh] overflow-y-auto overflow-x-hidden p-4 sm:p-6">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-lg">
                        <BellRing className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>Auto Payment Reminders</span>
                    </DialogTitle>
                    <DialogDescription>
                        Schedule automatic email nudges and daily WhatsApp follow-up
                        queues for due and overdue synced invoices.
                    </DialogDescription>
                </DialogHeader>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 my-2">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/60 dark:bg-slate-900/40">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Eligible Now
                        </p>
                        <p className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                            {summary.eligibleInvoicesCount}
                        </p>
                    </div>
                    <div className="rounded-lg border border-amber-200 dark:border-amber-900 p-2.5 bg-amber-50/60 dark:bg-amber-950/30">
                        <p className="text-[11px] text-amber-700 dark:text-amber-300">
                            WhatsApp Queue
                        </p>
                        <p className="text-lg font-semibold text-amber-900 dark:text-amber-100">
                            {summary.queuedWhatsappCount}
                        </p>
                    </div>
                    <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 p-2.5 bg-emerald-50/60 dark:bg-emerald-950/30">
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                            Sent Today
                        </p>
                        <p className="text-lg font-semibold text-emerald-900 dark:text-emerald-100">
                            {summary.sentTodayCount}
                        </p>
                    </div>
                    <div className="rounded-lg border border-rose-200 dark:border-rose-900 p-2.5 bg-rose-50/60 dark:bg-rose-950/30">
                        <p className="text-[11px] text-rose-700 dark:text-rose-300">
                            Failed
                        </p>
                        <p className="text-lg font-semibold text-rose-900 dark:text-rose-100">
                            {summary.failedCount}
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                    <Button
                        type="button"
                        size="sm"
                        variant={tab === "rules" ? "default" : "outline"}
                        onClick={() => setTab("rules")}
                    >
                        Rules
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant={tab === "queue" ? "default" : "outline"}
                        onClick={() => setTab("queue")}
                    >
                        Queue &amp; History
                        {queuedWhatsapp.length > 0 && (
                            <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white leading-none">
                                {queuedWhatsapp.length}
                            </span>
                        )}
                    </Button>
                    <div className="ml-auto">
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={running || loading}
                            onClick={handleRunNow}
                        >
                            {running ? (
                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <Play className="mr-1.5 h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            )}
                            Run Now
                        </Button>
                    </div>
                </div>

                {error && (
                    <div className="rounded-md border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                        {error}
                    </div>
                )}

                {loading ? (
                    <div className="flex items-center justify-center py-10 text-sm text-slate-500">
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Loading reminders...
                    </div>
                ) : tab === "rules" ? (
                    <div className="space-y-4 pt-1">
                        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                            <div>
                                <Label htmlFor="rem-enabled" className="text-sm font-medium">
                                    Enable Daily Auto Reminders
                                </Label>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Runs daily at 08:30 IST against your synced Cloud invoices.
                                </p>
                            </div>
                            <Switch
                                id="rem-enabled"
                                checked={settings.enabled}
                                onCheckedChange={(checked) => {
                                    setSettings((prev) => ({ ...prev, enabled: checked }));
                                    if (!checked) setReminderConsent(false);
                                }}
                            />
                        </div>

                        {settings.enabled && !wasEnabledOnLoad && (
                            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-xs leading-relaxed text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100">
                                <input
                                    type="checkbox"
                                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-emerald-400 accent-emerald-600"
                                    checked={reminderConsent}
                                    onChange={(e) => setReminderConsent(e.target.checked)}
                                    data-testid="reminders-consent-checkbox"
                                />
                                <span>
                                    I confirm I have lawful authority and client consent to
                                    send automated payment reminders to recipients&apos;
                                    email addresses or phone numbers.{" "}
                                    <Link
                                        href="/privacy"
                                        className="font-medium underline underline-offset-2"
                                    >
                                        Privacy Notice
                                    </Link>
                                </span>
                            </label>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                                <div className="flex items-center gap-2">
                                    <Mail className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />
                                    <div>
                                        <Label htmlFor="rem-email" className="text-sm">
                                            Email Nudges
                                        </Label>
                                        <p className="text-[11px] text-slate-500">
                                            Auto-sent to client email
                                        </p>
                                    </div>
                                </div>
                                <Switch
                                    id="rem-email"
                                    checked={settings.emailEnabled}
                                    onCheckedChange={(checked) =>
                                        setSettings((prev) => ({
                                            ...prev,
                                            emailEnabled: checked,
                                        }))
                                    }
                                />
                            </div>

                            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                                <div className="flex items-center gap-2">
                                    <MessageCircle className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    <div>
                                        <Label htmlFor="rem-wa" className="text-sm">
                                            WhatsApp Queue
                                        </Label>
                                        <p className="text-[11px] text-slate-500">
                                            1-click ready wa.me follow-ups
                                        </p>
                                    </div>
                                </div>
                                <Switch
                                    id="rem-wa"
                                    checked={settings.whatsappEnabled}
                                    onCheckedChange={(checked) =>
                                        setSettings((prev) => ({
                                            ...prev,
                                            whatsappEnabled: checked,
                                        }))
                                    }
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="space-y-1.5">
                                <Label htmlFor="rem-before" className="text-xs">
                                    Days Before Due
                                </Label>
                                <Input
                                    id="rem-before"
                                    type="number"
                                    min={0}
                                    max={30}
                                    value={settings.remindBeforeDays}
                                    onChange={(e) =>
                                        setSettings((prev) => ({
                                            ...prev,
                                            remindBeforeDays: Number(e.target.value) || 0,
                                        }))
                                    }
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="rem-interval" className="text-xs">
                                    Overdue Repeat (Days)
                                </Label>
                                <Input
                                    id="rem-interval"
                                    type="number"
                                    min={1}
                                    max={30}
                                    value={settings.overdueIntervalDays}
                                    onChange={(e) =>
                                        setSettings((prev) => ({
                                            ...prev,
                                            overdueIntervalDays: Math.max(
                                                1,
                                                Number(e.target.value) || 1
                                            ),
                                        }))
                                    }
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="rem-max" className="text-xs">
                                    Max per Invoice
                                </Label>
                                <Input
                                    id="rem-max"
                                    type="number"
                                    min={1}
                                    max={20}
                                    value={settings.maxRemindersPerInvoice}
                                    onChange={(e) =>
                                        setSettings((prev) => ({
                                            ...prev,
                                            maxRemindersPerInvoice: Math.max(
                                                1,
                                                Number(e.target.value) || 1
                                            ),
                                        }))
                                    }
                                />
                            </div>
                        </div>

                        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2.5">
                            <Label htmlFor="rem-due-today" className="text-sm font-normal">
                                Send a reminder on the exact due date
                            </Label>
                            <Switch
                                id="rem-due-today"
                                checked={settings.remindOnDueDate}
                                onCheckedChange={(checked) =>
                                    setSettings((prev) => ({
                                        ...prev,
                                        remindOnDueDate: checked,
                                    }))
                                }
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="rem-note" className="text-xs">
                                Optional Note Appended to Reminders
                            </Label>
                            <Textarea
                                id="rem-note"
                                rows={2}
                                maxLength={400}
                                placeholder="e.g. Please share the UTR/transaction ID once paid."
                                value={settings.customNote}
                                onChange={(e) =>
                                    setSettings((prev) => ({
                                        ...prev,
                                        customNote: e.target.value,
                                    }))
                                }
                            />
                        </div>

                        <div className="flex flex-wrap justify-end gap-2 pt-1">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => onOpenChange(false)}
                            >
                                Close
                            </Button>
                            <Button
                                type="button"
                                disabled={saving}
                                onClick={handleSave}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                            >
                                {saving ? (
                                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                ) : (
                                    <Save className="mr-1.5 h-4 w-4" />
                                )}
                                Save Rules
                            </Button>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4 pt-1">
                        {queuedWhatsapp.length > 0 && (
                            <div className="space-y-2">
                                <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                                    WhatsApp Follow-ups Waiting
                                </h3>
                                {queuedWhatsapp.map((log) => (
                                    <div
                                        key={log.id}
                                        className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/40 dark:bg-amber-950/20 p-3 space-y-2"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                                    #{log.invoiceNumber} · {log.clientName}
                                                </p>
                                                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                                    {formatTriggerLabel(log.triggerKind)} · {log.currency}{" "}
                                                    {log.amountDue.toLocaleString("en-IN")} · {log.sentDateIst}
                                                </p>
                                            </div>
                                            <Badge
                                                variant="outline"
                                                className={statusBadgeVariant(log.status)}
                                            >
                                                {formatStatusLabel(log.status)}
                                            </Badge>
                                        </div>
                                        <p className="text-xs text-slate-700 dark:text-slate-300 break-words">
                                            {log.messageText}
                                        </p>
                                        <div className="flex flex-wrap items-center gap-2">
                                            {isSafeWhatsappUrl(log.whatsappUrl) && (
                                                <Button
                                                    asChild
                                                    size="sm"
                                                    className="bg-emerald-600 hover:bg-emerald-700 text-white"
                                                >
                                                    <a
                                                        href={log.whatsappUrl!}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                    >
                                                        <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
                                                        Open WhatsApp
                                                        <ExternalLink className="ml-1 h-3 w-3" />
                                                    </a>
                                                </Button>
                                            )}
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                disabled={busyLogId === log.id}
                                                onClick={() =>
                                                    handleUpdateLogStatus(log.id, "sent")
                                                }
                                            >
                                                <Check className="mr-1 h-3.5 w-3.5 text-emerald-600" />
                                                Mark Sent
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                disabled={busyLogId === log.id}
                                                onClick={() =>
                                                    handleUpdateLogStatus(log.id, "dismissed")
                                                }
                                            >
                                                <X className="mr-1 h-3.5 w-3.5" />
                                                Dismiss
                                            </Button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}

                        <div className="space-y-2">
                            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                Recent Reminder History
                            </h3>
                            {historyLogs.length === 0 ? (
                                <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-4 py-6 text-center text-xs text-slate-500">
                                    No reminder history yet. Enable rules or click Run Now to
                                    process due invoices.
                                </p>
                            ) : (
                                <div className="space-y-2">
                                    {historyLogs.map((log) => (
                                        <div
                                            key={log.id}
                                            className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2.5"
                                        >
                                            <div className="min-w-0 space-y-0.5">
                                                <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                                    #{log.invoiceNumber} · {log.clientName}
                                                </p>
                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                                                    {log.channel === "email" ? "Email" : log.channel === "telegram" ? "Telegram" : "WhatsApp"} ·{" "}
                                                    {formatTriggerLabel(log.triggerKind)} · {log.sentDateIst}
                                                    {log.recipientEmail ? ` · ${log.recipientEmail}` : ""}
                                                </p>
                                                {log.errorMessage && (
                                                    <p className="text-[11px] text-rose-600 dark:text-rose-400 break-words">
                                                        {log.errorMessage}
                                                    </p>
                                                )}
                                            </div>
                                            <Badge
                                                variant="outline"
                                                className={statusBadgeVariant(log.status)}
                                            >
                                                {formatStatusLabel(log.status)}
                                            </Badge>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
