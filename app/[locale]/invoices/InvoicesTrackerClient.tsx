"use client";

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useFormContext } from "react-hook-form";

import { Link, useRouter } from "@/i18n/navigation";
import { useInvoiceContext } from "@/contexts/InvoiceContext";
import { NewInvoiceAlert } from "@/app/components";
import { InvoiceStatusBadge } from "@/app/components/invoice/InvoiceStatusBadge";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/ui/use-toast";
import {
    formatDate,
    formatINR,
    formatNumberWithCommas,
} from "@/lib/helpers";
import {
    buildPaymentReminderUrl,
    computeTrackerSummary,
    getDaysOverdue,
    getDaysUntilDue,
    getEffectiveStatus,
    getInvoiceTotal,
    getLocalDayKey,
    getOutstandingAmount,
    getPaidAmount,
    getStoredPaymentStatus,
    parseInvoiceDate,
    type CurrencyTotals,
    type EffectiveInvoiceStatus,
    type PaymentStatus,
} from "@/lib/invoiceTracker";
import { useEntitlement } from "@/hooks/useEntitlement";
import type { InvoiceType } from "@/types";
import {
    AlertTriangle,
    Archive,
    BellRing,
    BookmarkPlus,
    Building2,
    CheckCircle2,
    Clock,
    Cloud,
    CloudOff,
    Crown,
    ExternalLink,
    FileText,
    IndianRupee,
    Layers,
    LifeBuoy,
    MessageCircle,
    PieChart,
    Plus,
    Repeat,
    RotateCcw,
    Search,
    Trash2,
    Users,
} from "lucide-react";

const ProModal = dynamic(
    () => import("@/app/components/modals/pro/ProModal"),
    { ssr: false }
);

const CaPackModal = dynamic(
    () => import("@/app/components/modals/invoice/CaPackModal"),
    { ssr: false }
);

const RecurringModal = dynamic(
    () => import("@/app/components/modals/invoice/RecurringModal"),
    { ssr: false }
);

const RemindersModal = dynamic(
    () => import("@/app/components/modals/invoice/RemindersModal"),
    { ssr: false }
);

const BrandsModal = dynamic(
    () => import("@/app/components/modals/agency/BrandsModal"),
    { ssr: false }
);

const TeamModal = dynamic(
    () => import("@/app/components/modals/agency/TeamModal"),
    { ssr: false }
);

const AcceptTeamInviteModal = dynamic(
    () => import("@/app/components/modals/agency/AcceptTeamInviteModal"),
    { ssr: false }
);

const BulkCaPackModal = dynamic(
    () => import("@/app/components/modals/agency/BulkCaPackModal"),
    { ssr: false }
);

const SupportModal = dynamic(
    () => import("@/app/components/modals/agency/SupportModal"),
    { ssr: false }
);

type FilterTab = "all" | EffectiveInvoiceStatus;
type SortOption = "updated" | "overdue_first" | "due_soon" | "amount_desc";

function formatMoney(amount: number, currency?: string): string {
    if (!currency || currency.toUpperCase() === "INR") {
        return formatINR(amount);
    }
    return `${currency.toUpperCase()} ${formatNumberWithCommas(amount)}`;
}

function formatOtherCurrencies(
    byCurrency: Record<string, CurrencyTotals>,
    activeCurrency: string,
    field: keyof Omit<CurrencyTotals, "currency">
): string | null {
    const extras = Object.values(byCurrency)
        .filter((b) => b.currency !== activeCurrency && b[field] > 0)
        .map((b) => formatMoney(b[field], b.currency));
    return extras.length > 0 ? `+ ${extras.join(", ")}` : null;
}

function DueHint({ invoice }: { invoice: InvoiceType }) {
    const status = getEffectiveStatus(invoice);
    if (status === "paid") {
        return (
            <span className="text-xs text-emerald-700 dark:text-emerald-400">
                {invoice.details.paidAt
                    ? `Paid ${formatDate(invoice.details.paidAt, "en-IN")}`
                    : "Settled"}
            </span>
        );
    }
    if (status === "draft") {
        return <span className="text-xs text-muted-foreground">Draft</span>;
    }
    const overdueDays = getDaysOverdue(invoice);
    if (overdueDays > 0) {
        return (
            <span className="text-xs font-medium text-rose-600 dark:text-rose-400">
                {overdueDays} {overdueDays === 1 ? "day" : "days"} overdue
            </span>
        );
    }
    const daysLeft = getDaysUntilDue(invoice);
    if (daysLeft === 0) {
        return (
            <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                Due today
            </span>
        );
    }
    if (daysLeft !== null && daysLeft > 0) {
        return (
            <span className="text-xs text-muted-foreground">
                Due in {daysLeft}d
            </span>
        );
    }
    return null;
}

function PartialPaymentPopover({
    invoice,
    onSave,
}: {
    invoice: InvoiceType;
    onSave: (amount: number) => Promise<boolean>;
}) {
    const total = getInvoiceTotal(invoice);
    const currentPaid = getPaidAmount(invoice);
    const [open, setOpen] = useState(false);
    const [value, setValue] = useState(
        currentPaid > 0 ? String(currentPaid) : ""
    );

    const handleOpenChange = (nextOpen: boolean) => {
        if (nextOpen) {
            setValue(currentPaid > 0 ? String(currentPaid) : "");
        }
        setOpen(nextOpen);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (value.trim() === "") {
            toast({
                variant: "destructive",
                title: "Amount required",
                description: "Enter a payment amount (0 or greater).",
            });
            return;
        }
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 0) {
            toast({
                variant: "destructive",
                title: "Invalid amount",
                description: "Enter a valid non-negative payment amount.",
            });
            return;
        }
        const ok = await onSave(parsed);
        if (ok) {
            setOpen(false);
        }
    };

    return (
        <Popover open={open} onOpenChange={handleOpenChange}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-xs"
                >
                    <PieChart className="mr-1 h-3.5 w-3.5" />
                    Partial
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 p-3" align="end">
                <form onSubmit={handleSubmit} className="space-y-2.5">
                    <div>
                        <p className="text-xs font-semibold text-foreground">
                            Record partial payment
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                            Invoice total: {formatMoney(total, invoice.details.currency)}
                        </p>
                    </div>
                    <Input
                        type="number"
                        min={0}
                        max={total}
                        step="0.01"
                        placeholder="Amount received"
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                        className="h-8 text-sm"
                    />
                    <div className="flex justify-end gap-1.5">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => setOpen(false)}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="brand"
                            size="sm"
                            className="h-7 text-xs"
                        >
                            Save
                        </Button>
                    </div>
                </form>
            </PopoverContent>
        </Popover>
    );
}

export default function InvoicesTrackerClient() {
    const router = useRouter();
    const {
        savedInvoices,
        savedInvoicesLoaded,
        saveInvoice,
        deleteInvoice,
        updateInvoiceStatus,
        upsertSavedInvoiceFromServer,
        loadInvoiceIntoForm,
        newInvoice,
        cloudSyncStatus,
        lastSyncedAt,
        cloudSyncError,
        syncNow,
    } = useInvoiceContext();

    const { getValues } = useFormContext<InvoiceType>();

    const [filter, setFilter] = useState<FilterTab>("all");
    const [search, setSearch] = useState("");
    const [sortBy, setSortBy] = useState<SortOption>("overdue_first");
    const [selectedCurrency, setSelectedCurrency] = useState<string>("INR");
    const { isPro: proActive, isAgency, authenticated, boundUserId } = useEntitlement();
    const [proModalOpen, setProModalOpen] = useState(false);
    const [caPackOpen, setCaPackOpen] = useState(false);
    const [recurringOpen, setRecurringOpen] = useState(false);
    const [remindersOpen, setRemindersOpen] = useState(false);
    const [brandsOpen, setBrandsOpen] = useState(false);
    const [teamOpen, setTeamOpen] = useState(false);
    const [acceptInviteOpen, setAcceptInviteOpen] = useState(false);
    const [bulkCaPackOpen, setBulkCaPackOpen] = useState(false);
    const [supportOpen, setSupportOpen] = useState(false);
    const [pendingDeleteInvoice, setPendingDeleteInvoice] = useState<string | null>(null);
    const [dayKey, setDayKey] = useState(() => getLocalDayKey());

    useEffect(() => {
        const syncDay = () => {
            const next = getLocalDayKey();
            setDayKey((prev) => (prev === next ? prev : next));
        };
        const timer = window.setInterval(syncDay, 60_000);
        window.addEventListener("focus", syncDay);
        document.addEventListener("visibilitychange", syncDay);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener("focus", syncDay);
            document.removeEventListener("visibilitychange", syncDay);
        };
    }, []);



    const summary = useMemo(
        () => {
            void dayKey;
            return computeTrackerSummary(savedInvoices);
        },
        [savedInvoices, dayKey]
    );

    const activeCurrency = summary.byCurrency[selectedCurrency]
        ? selectedCurrency
        : summary.currencies[0] || "INR";

    const activeTotals: CurrencyTotals = summary.byCurrency[activeCurrency] ?? {
        currency: activeCurrency,
        totalBilled: 0,
        totalCollected: 0,
        totalOutstanding: 0,
        totalOverdue: 0,
    };

    const indexed = useMemo(
        () => {
            void dayKey;
            return savedInvoices.map((invoice, index) => ({
                invoice,
                index,
                effective: getEffectiveStatus(invoice),
                stored: getStoredPaymentStatus(invoice),
                overdueDays: getDaysOverdue(invoice),
                total: getInvoiceTotal(invoice),
                paid: getPaidAmount(invoice),
                outstanding: getOutstandingAmount(invoice),
                savedAtMs: invoice.details.savedAtMs ?? index,
                dueMs:
                    parseInvoiceDate(invoice.details.dueDate)?.getTime() ??
                    Number.MAX_SAFE_INTEGER,
            }));
        },
        [savedInvoices, dayKey]
    );

    const filteredAndSorted = useMemo(() => {
        const q = search.trim().toLowerCase();
        const filtered = indexed.filter((row) => {
            if (filter !== "all" && row.effective !== filter) return false;
            if (!q) return true;
            const hay = [
                row.invoice.details.invoiceNumber,
                row.invoice.receiver.name,
                row.invoice.receiver.gstin,
                row.invoice.receiver.phone,
            ]
                .filter(Boolean)
                .join(" ")
                .toLowerCase();
            return hay.includes(q);
        });

        const sorted = [...filtered];
        sorted.sort((a, b) => {
            switch (sortBy) {
                case "overdue_first": {
                    const rank = (s: EffectiveInvoiceStatus) =>
                        s === "overdue"
                            ? 0
                            : s === "unpaid"
                              ? 1
                              : s === "partial"
                                ? 2
                                : s === "draft"
                                  ? 3
                                  : 4;
                    const diff = rank(a.effective) - rank(b.effective);
                    if (diff !== 0) return diff;
                    return b.overdueDays - a.overdueDays || a.dueMs - b.dueMs;
                }
                case "due_soon":
                    return a.dueMs - b.dueMs;
                case "amount_desc":
                    return b.total - a.total;
                case "updated":
                default:
                    return b.savedAtMs - a.savedAtMs;
            }
        });
        return sorted;
    }, [indexed, filter, search, sortBy]);

    const filterTabs: { id: FilterTab; label: string; count: number }[] = [
        { id: "all", label: "All", count: summary.totalCount },
        { id: "overdue", label: "Overdue", count: summary.overdueCount },
        { id: "unpaid", label: "Unpaid", count: summary.unpaidCount },
        { id: "partial", label: "Partial", count: summary.partialCount },
        { id: "paid", label: "Paid", count: summary.paidCount },
        { id: "draft", label: "Draft", count: summary.draftCount },
    ];

    const handleSaveActiveForm = async () => {
        const current = getValues();
        if (!current?.details?.invoiceNumber?.trim()) {
            toast({
                variant: "destructive",
                title: "Missing invoice number",
                description: "Add an invoice number in the builder first.",
            });
            return;
        }
        const res = await saveInvoice();
        if (!res.ok) {
            toast({
                variant: "destructive",
                title: "Could not save invoice",
                description: res.error ?? "Please check browser storage permissions.",
            });
        }
    };

    const handleEditInBuilder = (invoice: InvoiceType) => {
        loadInvoiceIntoForm(invoice);
        router.push("/");
    };

    const handleCreateNew = () => {
        newInvoice();
        router.push("/");
    };

    const handleStatusChange = async (
        invoiceNumber: string,
        status: PaymentStatus,
        partialAmount?: number
    ): Promise<boolean> => {
        const res = await updateInvoiceStatus(
            invoiceNumber,
            status,
            partialAmount
        );
        if (!res.ok) {
            toast({
                variant: "destructive",
                title: "Could not update status",
                description: res.error ?? "Please try again.",
            });
            return false;
        }
        const effectiveResultStatus = res.status ?? status;
        const label =
            effectiveResultStatus === "paid"
                ? "Marked as Paid"
                : effectiveResultStatus === "partial"
                  ? "Recorded Partial Payment"
                  : effectiveResultStatus === "draft"
                    ? "Moved to Draft"
                    : "Marked as Unpaid";
        toast({ title: label });
        return true;
    };

    const handleDelete = async (invoiceNumber: string) => {
        const res = await deleteInvoice(invoiceNumber);
        if (!res.ok) {
            toast({
                variant: "destructive",
                title: "Could not delete invoice",
                description: res.error ?? "Please try again.",
            });
        }
    };

    const handleWhatsAppReminder = (invoice: InvoiceType) => {
        const url = buildPaymentReminderUrl(invoice);
        if (!url) {
            toast({
                title: "No payment due",
                description: "Reminders are only available for invoices with an outstanding balance.",
            });
            return;
        }
        window.open(url, "_blank", "noopener,noreferrer");
        toast({
            title: "WhatsApp reminder opened",
            description: "Send the pre-filled payment follow-up message.",
        });
    };

    const extraOutstanding = formatOtherCurrencies(
        summary.byCurrency,
        activeCurrency,
        "totalOutstanding"
    );
    const extraOverdue = formatOtherCurrencies(
        summary.byCurrency,
        activeCurrency,
        "totalOverdue"
    );
    const extraCollected = formatOtherCurrencies(
        summary.byCurrency,
        activeCurrency,
        "totalCollected"
    );
    const extraBilled = formatOtherCurrencies(
        summary.byCurrency,
        activeCurrency,
        "totalBilled"
    );

    return (
        <main className="min-h-[calc(100dvh-8rem)] bg-background py-8 pb-24 md:py-10">
            <div className="container max-w-6xl space-y-6">
                {/* Header */}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                                Invoice Tracker
                            </h1>
                            {proActive ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                    <Crown className="h-3 w-3" />
                                    {isAgency ? "Agency Active" : "Pro Active"}
                                </span>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => setProModalOpen(true)}
                                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-accent px-2.5 py-0.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-900 dark:text-emerald-300 dark:hover:bg-emerald-950"
                                >
                                    <Crown className="h-3 w-3" />
                                    Pro Preview · Activate
                                </button>
                            )}
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">
                            Track Paid, Unpaid, Partial, and Overdue invoices stored
                            privately with AES-256 local encryption.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {summary.currencies.length > 1 && (
                            <Select
                                value={activeCurrency}
                                onValueChange={setSelectedCurrency}
                            >
                                <SelectTrigger className="h-9 w-24">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {summary.currencies.map((cur) => (
                                        <SelectItem key={cur} value={cur}>
                                            {cur}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                        {proActive && authenticated ? (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={cloudSyncStatus === "syncing"}
                                onClick={() => {
                                    void syncNow().then((res) => {
                                        if (res.ok) {
                                            toast({
                                                title: "Cloud Sync complete",
                                                description: `${res.invoices.length} invoice${res.invoices.length === 1 ? "" : "s"} synced across devices.`,
                                            });
                                        } else {
                                            toast({
                                                variant: "destructive",
                                                title: "Cloud Sync failed",
                                                description: res.error,
                                            });
                                        }
                                    });
                                }}
                                title={
                                    cloudSyncError
                                        ? cloudSyncError
                                        : lastSyncedAt
                                          ? `Last synced at ${new Date(lastSyncedAt).toLocaleTimeString()}`
                                          : "Sync invoices across laptop & phone"
                                }
                            >
                                {cloudSyncStatus === "error" ? (
                                    <CloudOff className="mr-1.5 h-4 w-4 text-destructive" />
                                ) : (
                                    <Cloud
                                        className={`mr-1.5 h-4 w-4 ${
                                            cloudSyncStatus === "syncing"
                                                ? "animate-pulse text-emerald-600"
                                                : "text-emerald-600 dark:text-emerald-400"
                                        }`}
                                    />
                                )}
                                {cloudSyncStatus === "syncing"
                                    ? "Syncing…"
                                    : cloudSyncStatus === "synced"
                                      ? "Synced"
                                      : "Sync Now"}
                            </Button>
                        ) : (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setProModalOpen(true)}
                            >
                                <Cloud className="mr-1.5 h-4 w-4 text-muted-foreground" />
                                {proActive ? "Sign in to Sync" : "Cloud Sync · Pro"}
                            </Button>
                        )}
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                if (isAgency && authenticated) {
                                    setSupportOpen(true);
                                } else {
                                    setProModalOpen(true);
                                }
                            }}
                        >
                            <LifeBuoy className="mr-1.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            {isAgency && authenticated
                                ? "Priority Support"
                                : isAgency
                                  ? "Sign in · Support"
                                  : "Support · Agency"}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                if (isAgency && authenticated) {
                                    setTeamOpen(true);
                                } else {
                                    setProModalOpen(true);
                                }
                            }}
                        >
                            <Users className="mr-1.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            {isAgency && authenticated
                                ? "Team"
                                : isAgency
                                  ? "Sign in · Team"
                                  : "Team · Agency"}
                        </Button>
                        {authenticated && !isAgency && boundUserId && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setAcceptInviteOpen(true)}
                            >
                                <Users className="mr-1.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                Join Team
                            </Button>
                        )}
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                if (isAgency && authenticated) {
                                    setBrandsOpen(true);
                                } else {
                                    setProModalOpen(true);
                                }
                            }}
                        >
                            <Building2 className="mr-1.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            {isAgency && authenticated
                                ? "Brands"
                                : isAgency
                                  ? "Sign in · Brands"
                                  : "Brands · Agency"}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                if (proActive && authenticated) {
                                    setRemindersOpen(true);
                                } else {
                                    setProModalOpen(true);
                                }
                            }}
                        >
                            <BellRing className="mr-1.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            {proActive && authenticated
                                ? "Reminders"
                                : proActive
                                  ? "Sign in · Reminders"
                                  : "Reminders · Pro"}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                if (proActive && authenticated) {
                                    setRecurringOpen(true);
                                } else {
                                    setProModalOpen(true);
                                }
                            }}
                        >
                            <Repeat className="mr-1.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            {proActive && authenticated
                                ? "Recurring"
                                : proActive
                                  ? "Sign in · Recurring"
                                  : "Recurring · Pro"}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                if (isAgency && authenticated) {
                                    setBulkCaPackOpen(true);
                                } else {
                                    setProModalOpen(true);
                                }
                            }}
                        >
                            <Layers className="mr-1.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            {isAgency && authenticated
                                ? "Bulk CA Pack"
                                : isAgency
                                  ? "Sign in · Bulk Pack"
                                  : "Bulk Pack · Agency"}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={savedInvoices.length === 0}
                            onClick={() => setCaPackOpen(true)}
                        >
                            <Archive className="mr-1.5 h-4 w-4" />
                            CA Zip Pack
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void handleSaveActiveForm()}
                        >
                            <BookmarkPlus className="mr-1.5 h-4 w-4" />
                            Save Current Draft
                        </Button>
                        <NewInvoiceAlert onConfirm={handleCreateNew}>
                            <Button type="button" variant="brand" size="sm">
                                <Plus className="mr-1.5 h-4 w-4" />
                                New Invoice
                            </Button>
                        </NewInvoiceAlert>
                    </div>
                </div>

                {/* KPI Summary Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                Outstanding
                            </CardTitle>
                            <Clock className="h-4 w-4 text-amber-600" />
                        </CardHeader>
                        <CardContent>
                            <p className="text-2xl font-bold tabular-nums text-foreground">
                                {formatMoney(
                                    activeTotals.totalOutstanding,
                                    activeCurrency
                                )}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                                {summary.unpaidCount +
                                    summary.partialCount +
                                    summary.overdueCount}{" "}
                                awaiting payment
                                {extraOutstanding ? ` · ${extraOutstanding}` : ""}
                            </p>
                        </CardContent>
                    </Card>

                    <Card
                        className={
                            summary.overdueCount > 0
                                ? "border-rose-200 dark:border-rose-900/70"
                                : undefined
                        }
                    >
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                Overdue
                            </CardTitle>
                            <AlertTriangle
                                className={`h-4 w-4 ${
                                    summary.overdueCount > 0
                                        ? "text-rose-600"
                                        : "text-muted-foreground"
                                }`}
                            />
                        </CardHeader>
                        <CardContent>
                            <p
                                className={`text-2xl font-bold tabular-nums ${
                                    summary.overdueCount > 0
                                        ? "text-rose-600 dark:text-rose-400"
                                        : "text-foreground"
                                }`}
                            >
                                {formatMoney(
                                    activeTotals.totalOverdue,
                                    activeCurrency
                                )}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                                {summary.overdueCount}{" "}
                                {summary.overdueCount === 1 ? "invoice" : "invoices"} past due
                                {extraOverdue ? ` · ${extraOverdue}` : ""}
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                Collected
                            </CardTitle>
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        </CardHeader>
                        <CardContent>
                            <p className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                                {formatMoney(
                                    activeTotals.totalCollected,
                                    activeCurrency
                                )}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                                {summary.paidCount} paid · {summary.partialCount} partial
                                {extraCollected ? ` · ${extraCollected}` : ""}
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                Total Billed
                            </CardTitle>
                            <IndianRupee className="h-4 w-4 text-muted-foreground" />
                        </CardHeader>
                        <CardContent>
                            <p className="text-2xl font-bold tabular-nums text-foreground">
                                {formatMoney(
                                    activeTotals.totalBilled,
                                    activeCurrency
                                )}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                                {summary.totalCount} saved{" "}
                                {summary.totalCount === 1 ? "invoice" : "invoices"}
                                {extraBilled ? ` · ${extraBilled}` : ""}
                            </p>
                        </CardContent>
                    </Card>
                </div>

                {/* Filters + Search */}
                <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="flex flex-wrap gap-1.5">
                            {filterTabs.map((tab) => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setFilter(tab.id)}
                                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                                        filter === tab.id
                                            ? "border-emerald-600 bg-emerald-600 text-white"
                                            : "border-border bg-background text-muted-foreground hover:text-foreground"
                                    }`}
                                >
                                    <span>{tab.label}</span>
                                    <span
                                        className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                                            filter === tab.id
                                                ? "bg-white/20 text-white"
                                                : "bg-muted text-foreground"
                                        }`}
                                    >
                                        {tab.count}
                                    </span>
                                </button>
                            ))}
                        </div>

                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                            <div className="relative w-full sm:w-64">
                                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                                <Input
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Search #invoice, client, GSTIN…"
                                    className="h-9 pl-8 text-sm"
                                />
                            </div>

                            <Select
                                value={sortBy}
                                onValueChange={(v) => setSortBy(v as SortOption)}
                            >
                                <SelectTrigger className="h-9 w-full sm:w-44">
                                    <SelectValue placeholder="Sort by" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="overdue_first">
                                        Overdue First
                                    </SelectItem>
                                    <SelectItem value="due_soon">
                                        Due Date (Soonest)
                                    </SelectItem>
                                    <SelectItem value="amount_desc">
                                        Amount (High → Low)
                                    </SelectItem>
                                    <SelectItem value="updated">
                                        Recently Saved
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    {/* Loading / Empty State */}
                    {!savedInvoicesLoaded ? (
                        <div className="space-y-3 py-4" aria-busy="true">
                            <Skeleton className="h-14 w-full rounded-lg" />
                            <Skeleton className="h-14 w-full rounded-lg" />
                            <Skeleton className="h-14 w-full rounded-lg" />
                        </div>
                    ) : savedInvoices.length === 0 ? (
                        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border px-4 py-14 text-center">
                            <FileText className="h-10 w-10 text-muted-foreground" />
                            <h2 className="mt-3 text-base font-semibold text-foreground">
                                No saved invoices yet
                            </h2>
                            <p className="mt-1 max-w-md text-sm text-muted-foreground">
                                Save your active invoice from the builder (or click &ldquo;Save
                                Current Draft&rdquo; above) to track Paid, Unpaid, and Overdue
                                balances.
                            </p>
                            <div className="mt-5 flex flex-wrap justify-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void handleSaveActiveForm()}
                                >
                                    <BookmarkPlus className="mr-1.5 h-4 w-4" />
                                    Save Current Draft
                                </Button>
                                <Button asChild variant="brand" size="sm">
                                    <Link href="/">Go to Invoice Builder</Link>
                                </Button>
                            </div>
                        </div>
                    ) : filteredAndSorted.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
                            No invoices match your current filter or search.
                        </div>
                    ) : (
                        <>
                            {/* Desktop Table */}
                            <div className="hidden overflow-x-auto md:block">
                                <table className="w-full text-left text-sm">
                                    <thead>
                                        <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                                            <th className="py-2.5 pr-4 font-medium">
                                                Invoice
                                            </th>
                                            <th className="py-2.5 pr-4 font-medium">
                                                Client
                                            </th>
                                            <th className="py-2.5 pr-4 font-medium">
                                                Due Date
                                            </th>
                                            <th className="py-2.5 pr-4 font-medium">
                                                Amount
                                            </th>
                                            <th className="py-2.5 pr-4 font-medium">
                                                Status
                                            </th>
                                            <th className="py-2.5 text-right font-medium">
                                                Actions
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {filteredAndSorted.map(
                                            ({
                                                invoice,
                                                index,
                                                effective,
                                                overdueDays,
                                                total,
                                                paid,
                                                outstanding,
                                            }) => (
                                                <tr
                                                    key={`${invoice.details.invoiceNumber}-${index}`}
                                                    className="group hover:bg-muted/40"
                                                >
                                                    <td className="py-3 pr-4 align-top">
                                                        <p className="font-semibold text-foreground">
                                                            #{invoice.details.invoiceNumber}
                                                        </p>
                                                        <p className="text-xs text-muted-foreground">
                                                            {invoice.details.documentType ===
                                                            "bill_of_supply"
                                                                ? "Bill of Supply"
                                                                : "Tax Invoice"}{" "}
                                                            ·{" "}
                                                            {formatDate(
                                                                invoice.details.invoiceDate,
                                                                "en-IN"
                                                            )}
                                                        </p>
                                                    </td>

                                                    <td className="py-3 pr-4 align-top">
                                                        <p className="font-medium text-foreground">
                                                            {invoice.receiver.name ||
                                                                "Unnamed Client"}
                                                        </p>
                                                        {invoice.receiver.gstin && (
                                                            <p className="font-mono text-xs text-muted-foreground">
                                                                {invoice.receiver.gstin}
                                                            </p>
                                                        )}
                                                    </td>

                                                    <td className="py-3 pr-4 align-top">
                                                        <p className="text-foreground">
                                                            {formatDate(
                                                                invoice.details.dueDate,
                                                                "en-IN"
                                                            )}
                                                        </p>
                                                        <DueHint invoice={invoice} />
                                                    </td>

                                                    <td className="py-3 pr-4 align-top tabular-nums">
                                                        <p className="font-semibold text-foreground">
                                                            {formatMoney(
                                                                total,
                                                                invoice.details.currency
                                                            )}
                                                        </p>
                                                        {effective === "partial" && (
                                                            <p className="text-xs text-muted-foreground">
                                                                Paid{" "}
                                                                {formatMoney(
                                                                    paid,
                                                                    invoice.details.currency
                                                                )}{" "}
                                                                · Bal{" "}
                                                                {formatMoney(
                                                                    outstanding,
                                                                    invoice.details.currency
                                                                )}
                                                            </p>
                                                        )}
                                                    </td>

                                                    <td className="py-3 pr-4 align-top">
                                                        <InvoiceStatusBadge
                                                            status={effective}
                                                            daysOverdue={overdueDays}
                                                        />
                                                    </td>

                                                    <td className="py-3 text-right align-top">
                                                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                                                            {effective === "paid" ? (
                                                                <Button
                                                                    type="button"
                                                                    variant="outline"
                                                                    size="sm"
                                                                    className="h-8 px-2.5 text-xs"
                                                                    onClick={() =>
                                                                        void handleStatusChange(
                                                                            invoice.details
                                                                                .invoiceNumber,
                                                                            "unpaid"
                                                                        )
                                                                    }
                                                                >
                                                                    <RotateCcw className="mr-1 h-3.5 w-3.5" />
                                                                    Unpaid
                                                                </Button>
                                                            ) : (
                                                                <Button
                                                                    type="button"
                                                                    variant="outline"
                                                                    size="sm"
                                                                    className="h-8 border-emerald-600/30 px-2.5 text-xs text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                                                                    onClick={() =>
                                                                        void handleStatusChange(
                                                                            invoice.details
                                                                                .invoiceNumber,
                                                                            "paid"
                                                                        )
                                                                    }
                                                                >
                                                                    <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                                                                    Mark Paid
                                                                </Button>
                                                            )}

                                                            <PartialPaymentPopover
                                                                invoice={invoice}
                                                                onSave={(amount) =>
                                                                    handleStatusChange(
                                                                        invoice.details
                                                                            .invoiceNumber,
                                                                        amount >= total
                                                                            ? "paid"
                                                                            : amount <= 0
                                                                              ? "unpaid"
                                                                              : "partial",
                                                                        amount
                                                                    )
                                                                }
                                                            />

                                                            {effective !== "paid" &&
                                                                effective !== "draft" && (
                                                                    <Button
                                                                        type="button"
                                                                        variant="ghost"
                                                                        size="icon"
                                                                        className="h-8 w-8 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                                                                        title="Send WhatsApp Reminder"
                                                                        onClick={() =>
                                                                            handleWhatsAppReminder(
                                                                                invoice
                                                                            )
                                                                        }
                                                                    >
                                                                        <MessageCircle className="h-4 w-4" />
                                                                    </Button>
                                                                )}

                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-8 w-8"
                                                                title="Open in Builder"
                                                                onClick={() =>
                                                                    handleEditInBuilder(
                                                                        invoice
                                                                    )
                                                                }
                                                            >
                                                                <ExternalLink className="h-4 w-4" />
                                                            </Button>

                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                                                title="Delete Invoice"
                                                                aria-label={`Delete invoice ${invoice.details.invoiceNumber}`}
                                                                onClick={() =>
                                                                    setPendingDeleteInvoice(
                                                                        invoice.details
                                                                            .invoiceNumber
                                                                    )
                                                                }
                                                            >
                                                                <Trash2 className="h-4 w-4" />
                                                            </Button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )
                                        )}
                                    </tbody>
                                </table>
                            </div>

                            {/* Mobile Cards */}
                            <div className="space-y-3 md:hidden">
                                {filteredAndSorted.map(
                                    ({
                                        invoice,
                                        index,
                                        effective,
                                        overdueDays,
                                        total,
                                        paid,
                                        outstanding,
                                    }) => (
                                        <div
                                            key={`${invoice.details.invoiceNumber}-${index}`}
                                            className="space-y-3 rounded-lg border border-border p-3.5"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <p className="font-semibold text-foreground">
                                                        #{invoice.details.invoiceNumber}
                                                    </p>
                                                    <p className="text-sm text-muted-foreground">
                                                        {invoice.receiver.name ||
                                                            "Unnamed Client"}
                                                    </p>
                                                </div>
                                                <InvoiceStatusBadge
                                                    status={effective}
                                                    daysOverdue={overdueDays}
                                                />
                                            </div>

                                            <div className="flex items-center justify-between text-sm">
                                                <div>
                                                    <p className="text-xs text-muted-foreground">
                                                        Due{" "}
                                                        {formatDate(
                                                            invoice.details.dueDate,
                                                            "en-IN"
                                                        )}
                                                    </p>
                                                    <DueHint invoice={invoice} />
                                                </div>
                                                <div className="text-right tabular-nums">
                                                    <p className="font-semibold text-foreground">
                                                        {formatMoney(
                                                            total,
                                                            invoice.details.currency
                                                        )}
                                                    </p>
                                                    {effective === "partial" && (
                                                        <p className="text-xs text-muted-foreground">
                                                            Paid{" "}
                                                            {formatMoney(
                                                                paid,
                                                                invoice.details.currency
                                                            )}{" "}
                                                            · Bal{" "}
                                                            {formatMoney(
                                                                outstanding,
                                                                invoice.details.currency
                                                            )}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="flex flex-wrap gap-1.5 border-t border-border pt-2.5">
                                                {effective === "paid" ? (
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        className="h-8 px-2.5 text-xs"
                                                        onClick={() =>
                                                            void handleStatusChange(
                                                                invoice.details
                                                                    .invoiceNumber,
                                                                "unpaid"
                                                            )
                                                        }
                                                    >
                                                        Mark Unpaid
                                                    </Button>
                                                ) : (
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        className="h-8 border-emerald-600/30 px-2.5 text-xs text-emerald-700 dark:text-emerald-400"
                                                        onClick={() =>
                                                            void handleStatusChange(
                                                                invoice.details
                                                                    .invoiceNumber,
                                                                "paid"
                                                            )
                                                        }
                                                    >
                                                        Mark Paid
                                                    </Button>
                                                )}

                                                <PartialPaymentPopover
                                                    invoice={invoice}
                                                    onSave={(amount) =>
                                                        handleStatusChange(
                                                            invoice.details
                                                                .invoiceNumber,
                                                            amount >= total
                                                                ? "paid"
                                                                : amount <= 0
                                                                  ? "unpaid"
                                                                  : "partial",
                                                            amount
                                                        )
                                                    }
                                                />

                                                {effective !== "paid" &&
                                                    effective !== "draft" && (
                                                        <Button
                                                            type="button"
                                                            variant="outline"
                                                            size="sm"
                                                            className="h-8 px-2.5 text-xs"
                                                            onClick={() =>
                                                                handleWhatsAppReminder(
                                                                    invoice
                                                                )
                                                            }
                                                        >
                                                            <MessageCircle className="mr-1 h-3.5 w-3.5" />
                                                            Remind
                                                        </Button>
                                                    )}

                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-8 px-2.5 text-xs"
                                                    onClick={() =>
                                                        handleEditInBuilder(invoice)
                                                    }
                                                >
                                                    Edit
                                                </Button>

                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-8 px-2.5 text-xs text-destructive"
                                                    aria-label={`Delete invoice ${invoice.details.invoiceNumber}`}
                                                    onClick={() =>
                                                        setPendingDeleteInvoice(
                                                            invoice.details
                                                                .invoiceNumber
                                                        )
                                                    }
                                                >
                                                    Delete
                                                </Button>
                                            </div>
                                        </div>
                                    )
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>

            <AlertDialog
                open={pendingDeleteInvoice !== null}
                onOpenChange={(open) => {
                    if (!open) setPendingDeleteInvoice(null);
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            Delete invoice {pendingDeleteInvoice ? `#${pendingDeleteInvoice}` : ""}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            This permanently removes the saved invoice from encrypted browser
                            storage and cannot be undone.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            onClick={() => {
                                if (pendingDeleteInvoice) {
                                    void handleDelete(pendingDeleteInvoice);
                                    setPendingDeleteInvoice(null);
                                }
                            }}
                        >
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {supportOpen && isAgency && authenticated && boundUserId && (
                <SupportModal
                    key={`support-${boundUserId}`}
                    open={supportOpen}
                    onOpenChange={setSupportOpen}
                    expectedUserId={boundUserId}
                />
            )}

            {bulkCaPackOpen && isAgency && authenticated && boundUserId && (
                <BulkCaPackModal
                    key={`bulk-ca-${boundUserId}`}
                    open={bulkCaPackOpen}
                    onOpenChange={setBulkCaPackOpen}
                    invoices={savedInvoices}
                    expectedUserId={boundUserId}
                />
            )}

            {acceptInviteOpen && authenticated && boundUserId && (
                <AcceptTeamInviteModal
                    key={`join-team-${boundUserId}`}
                    open={acceptInviteOpen}
                    onOpenChange={setAcceptInviteOpen}
                    expectedUserId={boundUserId}
                />
            )}

            {teamOpen && isAgency && authenticated && boundUserId && (
                <TeamModal
                    key={`team-${boundUserId}`}
                    open={teamOpen}
                    onOpenChange={setTeamOpen}
                    expectedUserId={boundUserId}
                />
            )}

            {brandsOpen && isAgency && authenticated && boundUserId && (
                <BrandsModal
                    key={`brands-${boundUserId}`}
                    open={brandsOpen}
                    onOpenChange={setBrandsOpen}
                    expectedUserId={boundUserId}
                />
            )}

            {remindersOpen && proActive && authenticated && boundUserId && (
                <RemindersModal
                    key={`rem-${boundUserId}`}
                    open={remindersOpen}
                    onOpenChange={setRemindersOpen}
                    expectedUserId={boundUserId}
                />
            )}

            {recurringOpen && proActive && authenticated && boundUserId && (
                <RecurringModal
                    key={boundUserId}
                    open={recurringOpen}
                    onOpenChange={setRecurringOpen}
                    invoices={savedInvoices}
                    currentDraft={getValues()}
                    expectedUserId={boundUserId}
                    onInvoiceGenerated={upsertSavedInvoiceFromServer}
                />
            )}

            {caPackOpen && (
                <CaPackModal
                    open={caPackOpen}
                    onOpenChange={setCaPackOpen}
                    invoices={savedInvoices}
                    proActive={proActive}
                    onOpenProModal={() => setProModalOpen(true)}
                />
            )}

            {proModalOpen && (
                <ProModal
                    open={proModalOpen}
                    onOpenChange={setProModalOpen}
                    defaultPlan="pro_yearly"
                    defaultTab="activate"
                />
            )}
        </main>
    );
}
