"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from "@/components/ui/tooltip";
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
import { cn } from "@/lib/utils";
import { useEntitlement } from "@/hooks/useEntitlement";
import {
    fetchWorkspacePaymentLinks,
    formatRelativeViewTime,
    updatePaymentLinkStatus,
    type PaymentLinkSummary,
} from "@/lib/paymentLink";
import type { InvoiceType } from "@/types";
import {
    AlertTriangle,
    Archive,
    ArrowUpRight,
    BellRing,
    BookmarkPlus,
    Building2,
    CheckCircle2,
    Clock,
    Cloud,
    CloudOff,
    Crown,
    ExternalLink,
    Eye,
    FileText,
    Link2,
    IndianRupee,
    Layers,
    LifeBuoy,
    Loader2,
    MessageCircle,
    PieChart,
    Plus,
    Repeat,
    RotateCcw,
    Search,
    ShieldCheck,
    Trash2,
    User,
    Users,
    X,
} from "lucide-react";

const ProModal = dynamic(
    () => import("@/app/components/modals/pro/ProModal"),
    { ssr: false }
);

const CaPackModal = dynamic(
    () => import("@/app/components/modals/invoice/CaPackModal"),
    { ssr: false }
);

const LiveLinkModal = dynamic(
    () => import("@/app/components/modals/invoice/LiveLinkModal"),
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

function AnimatedMoney({
    value,
    currency,
    className,
}: {
    value: number;
    currency?: string;
    className?: string;
}) {
    const [displayValue, setDisplayValue] = useState(value);
    const prevRef = useRef(value);

    useEffect(() => {
        const from = prevRef.current;
        if (Math.abs(from - value) < 0.005) {
            setDisplayValue(value);
            prevRef.current = value;
            return;
        }
        if (
            typeof window !== "undefined" &&
            window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ) {
            setDisplayValue(value);
            prevRef.current = value;
            return;
        }

        const duration = 320;
        const startTime = performance.now();
        let rafId = 0;

        const tick = (now: number) => {
            const elapsed = now - startTime;
            const progress = Math.min(elapsed / duration, 1);
            const eased = 1 - Math.pow(1 - progress, 3);
            setDisplayValue(from + (value - from) * eased);
            if (progress < 1) {
                rafId = window.requestAnimationFrame(tick);
            } else {
                setDisplayValue(value);
                prevRef.current = value;
            }
        };

        rafId = window.requestAnimationFrame(tick);
        return () => {
            window.cancelAnimationFrame(rafId);
            prevRef.current = value;
        };
    }, [value]);

    return (
        <span className={cn("tabular-nums", className)}>
            {formatMoney(displayValue, currency)}
        </span>
    );
}

const AVATAR_TONES = [
    "bg-emerald-500/12 text-emerald-700 border-emerald-500/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-400/20",
    "bg-sky-500/12 text-sky-700 border-sky-500/20 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-400/20",
    "bg-indigo-500/12 text-indigo-700 border-indigo-500/20 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-400/20",
    "bg-violet-500/12 text-violet-700 border-violet-500/20 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-400/20",
    "bg-amber-500/12 text-amber-700 border-amber-500/20 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-400/20",
    "bg-rose-500/12 text-rose-700 border-rose-500/20 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-400/20",
];

function ClientAvatar({ name }: { name?: string }) {
    const trimmed = name?.trim() ?? "";
    if (!trimmed) {
        return (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border/80 bg-muted/60 text-muted-foreground">
                <User className="h-3.5 w-3.5" />
            </div>
        );
    }

    const parts = trimmed.split(/\s+/).filter(Boolean);
    const initials =
        parts.length >= 2
            ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
            : trimmed.slice(0, 2).toUpperCase();
    let hash = 0;
    for (let i = 0; i < trimmed.length; i++) {
        hash = (hash * 31 + trimmed.charCodeAt(i)) % AVATAR_TONES.length;
    }

    return (
        <div
            aria-hidden="true"
            className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-[11px] font-semibold tracking-tight",
                AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length]
            )}
        >
            {initials}
        </div>
    );
}

const ROW_ACCENT: Record<EffectiveInvoiceStatus, string> = {
    overdue: "border-l-rose-500/80 dark:border-l-rose-500/70",
    unpaid: "border-l-amber-500/70 dark:border-l-amber-400/60",
    partial: "border-l-sky-500/70 dark:border-l-sky-400/60",
    paid: "border-l-emerald-500/40 hover:border-l-emerald-500",
    draft: "border-l-slate-300 dark:border-l-slate-700",
};

function ToolDockButton({
    icon: Icon,
    label,
    badge,
    prefix,
    iconTone = "text-emerald-600 dark:text-emerald-400",
    disabled,
    onClick,
}: {
    icon: typeof BellRing;
    label: string;
    badge?: "Pro" | "Agency";
    prefix?: "Sign in";
    iconTone?: string;
    disabled?: boolean;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            disabled={disabled}
            onClick={onClick}
            className={cn(
                "group inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border/70 bg-background px-2.5 text-xs font-medium text-foreground",
                "hover:border-emerald-500/35 hover:bg-accent/70 hover:text-foreground hover:shadow-sm",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
                "disabled:pointer-events-none disabled:opacity-45"
            )}
        >
            <Icon
                className={cn(
                    "h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-hover:scale-110",
                    iconTone
                )}
            />
            {prefix ? (
                <>
                    <span className="text-muted-foreground">{prefix}</span>
                    <span className="text-muted-foreground/60">·</span>
                    <span className="whitespace-nowrap">{label}</span>
                </>
            ) : (
                <span className="whitespace-nowrap">{label}</span>
            )}
            {badge && (
                <>
                    <span className="sr-only"> · </span>
                    <span
                        className={cn(
                            "ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide",
                            badge === "Agency"
                                ? "bg-amber-500/12 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                                : "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                        )}
                    >
                        {badge}
                    </span>
                </>
            )}
        </button>
    );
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
            <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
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

    const quickSplits = total > 0 ? [0.25, 0.5, 0.75] : [];

    return (
        <Popover open={open} onOpenChange={handleOpenChange}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 border-border/80 bg-background px-2.5 text-xs hover:border-sky-500/40 hover:bg-sky-50 hover:text-sky-700 dark:hover:bg-sky-950/40 dark:hover:text-sky-300"
                >
                    <PieChart className="mr-1 h-3.5 w-3.5" />
                    Partial
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 p-3.5" align="end">
                <form onSubmit={handleSubmit} className="space-y-3">
                    <div>
                        <p className="text-xs font-semibold text-foreground">
                            Record partial payment
                        </p>
                        <p className="text-[11px] text-muted-foreground tabular-nums">
                            Invoice total:{" "}
                            {formatMoney(total, invoice.details.currency)}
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
                        className="h-8.5 text-sm tabular-nums"
                    />
                    {quickSplits.length > 0 && (
                        <div className="flex items-center gap-1.5">
                            {quickSplits.map((ratio) => (
                                <button
                                    key={ratio}
                                    type="button"
                                    onClick={() =>
                                        setValue(
                                            String(
                                                Math.round(total * ratio * 100) /
                                                    100
                                            )
                                        )
                                    }
                                    className="flex-1 rounded-md border border-border/80 bg-muted/40 py-1 text-[10px] font-medium text-muted-foreground hover:border-emerald-500/40 hover:bg-accent hover:text-foreground"
                                >
                                    {Math.round(ratio * 100)}%
                                </button>
                            ))}
                        </div>
                    )}
                    <div className="flex justify-end gap-1.5 pt-0.5">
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
    const {
        isPro: proActive,
        isAgency,
        capabilities,
        authenticated,
        boundUserId,
        workspaceOwnerId,
        portalRole,
        isTeamMember,
    } = useEntitlement();
    const isInvitedUser = isTeamMember || portalRole === "user";
    // Strict plan separation: Pro subscribers see ONLY Pro features (no Agency upsell clutter).
    // Team Users see ONLY features unlocked by their Admin. Free owners keep upgrade previews.
    const showAgencySection = isAgency || (!proActive && !isInvitedUser);
    const showProUpgradeButtons = !proActive && !isInvitedUser;
    const [proModalOpen, setProModalOpen] = useState(false);
    const [caPackOpen, setCaPackOpen] = useState(false);
    const [liveLinksByNo, setLiveLinksByNo] = useState<
        Record<string, PaymentLinkSummary>
    >({});
    const liveLinksRef = useRef<Record<string, PaymentLinkSummary>>({});
    liveLinksRef.current = liveLinksByNo;
    const [activeLiveLink, setActiveLiveLink] = useState<{
        ownerId: string | null;
        invoiceNumber: string;
        invoice: InvoiceType;
    } | null>(null);
    const savedInvoicesRef = useRef<InvoiceType[]>(savedInvoices);
    savedInvoicesRef.current = savedInvoices;
    const accountEpochRef = useRef(0);
    const mutatedLinkInvoicesRef = useRef<
        Record<number, Map<string, { status?: PaymentStatus; paidAmount?: number }>>
    >({});
    const revokedLinkSlugsRef = useRef<Set<string>>(new Set());
    const markLinkMutated = (
        epoch: number,
        invoiceNumber: string,
        committed?: { status: PaymentStatus; paidAmount?: number }
    ) => {
        if (!invoiceNumber) return;
        let bucket = mutatedLinkInvoicesRef.current[epoch];
        if (!bucket) {
            bucket = new Map();
            mutatedLinkInvoicesRef.current[epoch] = bucket;
        }
        if (committed) {
            bucket.set(invoiceNumber, committed);
        } else if (!bucket.has(invoiceNumber)) {
            bucket.set(invoiceNumber, {});
        }
    };
    const linkSyncSeqRef = useRef<Record<string, number>>({});
    const linkSyncChainRef = useRef<Record<string, Promise<void>>>({});
    const [recurringOpen, setRecurringOpen] = useState(false);
    const [remindersOpen, setRemindersOpen] = useState(false);
    const [brandsOpen, setBrandsOpen] = useState(false);
    const [teamOpen, setTeamOpen] = useState(false);
    const [acceptInviteOpen, setAcceptInviteOpen] = useState(false);
    const [bulkCaPackOpen, setBulkCaPackOpen] = useState(false);
    const [supportOpen, setSupportOpen] = useState(false);
    const [pendingDeleteInvoice, setPendingDeleteInvoice] = useState<
        string | null
    >(null);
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

    useEffect(() => {
        // Bump monotonic account epoch and clear all link state on EVERY account switch
        // (including direct switches between two entitled accounts).
        const epoch = ++accountEpochRef.current;
        setActiveLiveLink(null);
        setLiveLinksByNo({});
        linkSyncChainRef.current = {};
        mutatedLinkInvoicesRef.current = { [epoch]: new Map() };
        revokedLinkSlugsRef.current = new Set();
        liveLinksRef.current = {};
        if (!authenticated || !boundUserId) {
            return;
        }
        let active = true;
        void fetchWorkspacePaymentLinks({ expectedUserId: boundUserId }).then(
            (res) => {
                if (!active || epoch !== accountEpochRef.current || !res.ok) {
                    return;
                }
                const mutated = mutatedLinkInvoicesRef.current[epoch];
                const discovered: PaymentLinkSummary[] = [];
                const toReconcile: PaymentLinkSummary[] = [];
                for (const link of res.links) {
                    if (revokedLinkSlugsRef.current.has(link.slug)) {
                        continue;
                    }
                    discovered.push(link);
                    if (mutated?.has(link.invoiceNumber)) {
                        toReconcile.push(link);
                    }
                }
                // Keep setLiveLinksByNo pure: retain discovered links immediately so
                // subsequent status changes join the same per-invoice sync queue.
                const nextRefMap: Record<string, PaymentLinkSummary> = {
                    ...liveLinksRef.current,
                };
                for (const link of discovered) {
                    if (revokedLinkSlugsRef.current.has(link.slug)) continue;
                    if (nextRefMap[link.invoiceNumber]) continue;
                    nextRefMap[link.invoiceNumber] = link;
                }
                liveLinksRef.current = nextRefMap;
                setLiveLinksByNo((prev) => {
                    const next: Record<string, PaymentLinkSummary> = { ...prev };
                    for (const link of discovered) {
                        if (revokedLinkSlugsRef.current.has(link.slug)) continue;
                        if (next[link.invoiceNumber]) continue;
                        next[link.invoiceNumber] = link;
                    }
                    return next;
                });
                // If the user changed status while the initial list fetch was in flight,
                // push the current local status now that we know the link slug.
                if (capabilities.live_payment_links) for (const link of toReconcile) {
                    const syncKeyCheck = `${epoch}:${link.invoiceNumber}`;
                    if ((linkSyncSeqRef.current[syncKeyCheck] ?? 0) > 0) {
                        continue;
                    }
                    const record = mutated?.get(link.invoiceNumber);
                    const localInv = savedInvoicesRef.current.find(
                        (item) => item.details.invoiceNumber === link.invoiceNumber
                    );
                    const localStatus =
                        record?.status ??
                        (localInv ? getStoredPaymentStatus(localInv) : undefined);
                    if (!localStatus) continue;
                    const localPaid =
                        localStatus === "paid"
                            ? link.totalAmount
                            : localStatus === "partial"
                              ? record?.paidAmount ?? (localInv ? getPaidAmount(localInv) : 0)
                              : 0;
                    const syncKey = `${epoch}:${link.invoiceNumber}`;
                    const nextSeq = (linkSyncSeqRef.current[syncKey] ?? 0) + 1;
                    linkSyncSeqRef.current[syncKey] = nextSeq;
                    const syncUserId = boundUserId;
                    const prevChain = linkSyncChainRef.current[syncKey] ?? Promise.resolve();
                    const nextChain = prevChain
                        .catch(() => undefined)
                        .then(async () => {
                            if (epoch !== accountEpochRef.current) return;
                            const syncRes = await updatePaymentLinkStatus({
                                slug: link.slug,
                                paymentStatus: localStatus,
                                paidAmount: localPaid,
                                expectedUserId: syncUserId,
                            });
                            if (
                                epoch !== accountEpochRef.current ||
                                linkSyncSeqRef.current[syncKey] !== nextSeq
                            ) {
                                return;
                            }
                            if (syncRes.ok) {
                                liveLinksRef.current = {
                                    ...liveLinksRef.current,
                                    [link.invoiceNumber]: syncRes.link,
                                };
                                setLiveLinksByNo((prev) => ({
                                    ...prev,
                                    [link.invoiceNumber]: syncRes.link,
                                }));
                            } else {
                                toast({
                                    variant: "destructive",
                                    title: "Live link not synced",
                                    description: `${link.invoiceNumber} status saved locally, but the live payment link failed to update (${syncRes.error}). Open the link and click Sync Latest Edits to retry.`,
                                });
                            }
                        });
                    linkSyncChainRef.current[syncKey] = nextChain;
                }
            }
        );
        return () => {
            active = false;
        };
    }, [authenticated, capabilities.live_payment_links, boundUserId, workspaceOwnerId]);

    const summary = useMemo(() => {
        void dayKey;
        return computeTrackerSummary(savedInvoices);
    }, [savedInvoices, dayKey]);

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

    const indexed = useMemo(() => {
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
    }, [savedInvoices, dayKey]);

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

    const filterTabs: {
        id: FilterTab;
        label: string;
        count: number;
        dot?: string;
    }[] = [
        { id: "all", label: "All", count: summary.totalCount },
        {
            id: "overdue",
            label: "Overdue",
            count: summary.overdueCount,
            dot: summary.overdueCount > 0 ? "bg-rose-500" : undefined,
        },
        {
            id: "unpaid",
            label: "Unpaid",
            count: summary.unpaidCount,
            dot: summary.unpaidCount > 0 ? "bg-amber-500" : undefined,
        },
        {
            id: "partial",
            label: "Partial",
            count: summary.partialCount,
            dot: summary.partialCount > 0 ? "bg-sky-500" : undefined,
        },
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
                description:
                    res.error ?? "Please check browser storage permissions.",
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
        const startEpoch = accountEpochRef.current;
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
        if (startEpoch !== accountEpochRef.current) {
            return true;
        }
        if (authenticated && capabilities.live_payment_links) {
            markLinkMutated(accountEpochRef.current, invoiceNumber, {
                status: effectiveResultStatus,
                paidAmount: partialAmount,
            });
        }
        const existingLink = liveLinksRef.current[invoiceNumber];
        if (existingLink && authenticated && capabilities.live_payment_links) {
            const syncEpoch = accountEpochRef.current;
            const syncKey = `${syncEpoch}:${invoiceNumber}`;
            const nextSeq = (linkSyncSeqRef.current[syncKey] ?? 0) + 1;
            linkSyncSeqRef.current[syncKey] = nextSeq;
            markLinkMutated(syncEpoch, invoiceNumber, {
                status: effectiveResultStatus,
                paidAmount: partialAmount,
            });
            const syncUserId = boundUserId;
            const nextPaidAmount =
                effectiveResultStatus === "paid"
                    ? existingLink.totalAmount
                    : effectiveResultStatus === "partial"
                      ? partialAmount ?? existingLink.paidAmount
                      : 0;
            // Serialize per-(account, invoice) writes so rapid Paid -> Unpaid updates
            // arrive at the server strictly in order.
            const prevChain = linkSyncChainRef.current[syncKey] ?? Promise.resolve();
            const nextChain = prevChain
                .catch(() => undefined)
                .then(async () => {
                    if (syncEpoch !== accountEpochRef.current) return;
                    const syncRes = await updatePaymentLinkStatus({
                        slug: existingLink.slug,
                        paymentStatus: effectiveResultStatus,
                        paidAmount: nextPaidAmount,
                        expectedUserId: syncUserId,
                    });
                    if (
                        syncEpoch !== accountEpochRef.current ||
                        linkSyncSeqRef.current[syncKey] !== nextSeq
                    ) {
                        return;
                    }
                    if (syncRes.ok) {
                        markLinkMutated(syncEpoch, invoiceNumber);
                        liveLinksRef.current = {
                            ...liveLinksRef.current,
                            [invoiceNumber]: syncRes.link,
                        };
                        setLiveLinksByNo((prev) => ({
                            ...prev,
                            [invoiceNumber]: syncRes.link,
                        }));
                    } else {
                        toast({
                            variant: "destructive",
                            title: "Live link not synced",
                            description: `${invoiceNumber} status saved locally, but the live payment link failed to update (${syncRes.error}). Open the link and click Sync Latest Edits to retry.`,
                        });
                    }
                });
            linkSyncChainRef.current[syncKey] = nextChain;
        }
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
                description:
                    "Reminders are only available for invoices with an outstanding balance.",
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

    const billedBase = Math.max(activeTotals.totalBilled, 0);
    const collectedPct =
        billedBase > 0
            ? Math.min(100, Math.round((activeTotals.totalCollected / billedBase) * 100))
            : summary.totalCount > 0 && summary.paidCount === summary.totalCount
              ? 100
              : 0;
    const overduePct =
        billedBase > 0
            ? Math.min(100, Math.round((activeTotals.totalOverdue / billedBase) * 100))
            : 0;
    const outstandingPct =
        billedBase > 0
            ? Math.min(100, Math.round((activeTotals.totalOutstanding / billedBase) * 100))
            : 0;
    const pendingNotOverduePct = Math.max(0, outstandingPct - overduePct);

    const hasActiveFilter = filter !== "all" || search.trim().length > 0;

    return (
        <TooltipProvider delayDuration={180}>
            <main className="relative min-h-[calc(100dvh-8rem)] overflow-x-clip bg-background py-7 pb-24 md:py-10">
<div className="container space-y-5">
                    {/* Hero Header + Primary Actions */}
                    <div
                        className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"
                    >
                        <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2.5">
                                <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                                    Invoice Tracker
                                </h1>
                                {proActive ? (
                                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 shadow-sm dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                        <Crown className="h-3 w-3" />
                                        {isAgency ? "Agency Active" : "Pro Active"}
                                    </span>
                                ) : !isInvitedUser ? (
                                    <button
                                        type="button"
                                        onClick={() => setProModalOpen(true)}
                                        className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-accent px-2.5 py-0.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-950"
                                    >
                                        <Crown className="h-3 w-3" />
                                        Pro Preview · Activate
                                    </button>
                                ) : (
                                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                                        Team Workspace
                                    </span>
                                )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                                <span>
                                    Manage Paid, Unpaid, Partial &amp; Overdue invoices in one place.
                                </span>
                                <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-card/70 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                    <ShieldCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                    AES-256 local encryption
                                </span>
                            </div>
                        </div>

                        {/* Primary Controls Row */}
                        <div className="flex flex-wrap items-center gap-2">
                            {summary.currencies.length > 1 && (
                                <Select
                                    value={activeCurrency}
                                    onValueChange={setSelectedCurrency}
                                >
                                    <SelectTrigger className="h-9 w-24 rounded-lg border-border/80 bg-card">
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
                                    className="h-9 border-border/80 bg-card hover:border-emerald-500/40"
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
                                    ) : cloudSyncStatus === "syncing" ? (
                                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin text-emerald-600 dark:text-emerald-400" />
                                    ) : (
                                        <Cloud className="mr-1.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                    )}
                                    {cloudSyncStatus === "syncing"
                                        ? "Syncing…"
                                        : cloudSyncStatus === "synced"
                                          ? "Synced"
                                          : "Sync Now"}
                                </Button>
                            ) : showProUpgradeButtons || (proActive && !authenticated) ? (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-9 border-border/80 bg-card"
                                    onClick={() => setProModalOpen(true)}
                                >
                                    <Cloud className="mr-1.5 h-4 w-4 text-muted-foreground" />
                                    {proActive
                                        ? "Sign in to Sync"
                                        : "Cloud Sync · Pro"}
                                </Button>
                            ) : null}

                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-9 border-border/80 bg-card hover:border-emerald-500/40"
                                onClick={() => void handleSaveActiveForm()}
                            >
                                <BookmarkPlus className="mr-1.5 h-4 w-4" />
                                Save Current Draft
                            </Button>

                            <NewInvoiceAlert onConfirm={handleCreateNew}>
                                <Button
                                    type="button"
                                    variant="brand"
                                    size="sm"
                                    className="h-9 px-4 font-semibold "
                                >
                                    <Plus className="mr-1.5 h-4 w-4" />
                                    New Invoice
                                </Button>
                            </NewInvoiceAlert>
                        </div>
                    </div>

                    {/* Organized Workspace & Tools Dock */}
                    <div
                        className="rounded-lg border border-border/80 bg-card px-3.5 py-2.5 shadow-card"
                    >
                        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
                                {/* Automation Group */}
                                {(proActive || showProUpgradeButtons) && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/75">
                                        Automation
                                    </span>
                                    <ToolDockButton
                                        icon={BellRing}
                                        label="Reminders"
                                        prefix={
                                            proActive && !authenticated
                                                ? "Sign in"
                                                : undefined
                                        }
                                        badge={!proActive ? "Pro" : undefined}
                                        onClick={() => {
                                            if (proActive && authenticated) {
                                                setRemindersOpen(true);
                                            } else {
                                                setProModalOpen(true);
                                            }
                                        }}
                                    />
                                    <ToolDockButton
                                        icon={Repeat}
                                        label="Recurring"
                                        prefix={
                                            proActive && !authenticated
                                                ? "Sign in"
                                                : undefined
                                        }
                                        badge={!proActive ? "Pro" : undefined}
                                        onClick={() => {
                                            if (proActive && authenticated) {
                                                setRecurringOpen(true);
                                            } else {
                                                setProModalOpen(true);
                                            }
                                        }}
                                    />
                                </div>
                                )}

                                {(proActive || showProUpgradeButtons) && (
                                <div
                                    aria-hidden="true"
                                    className="hidden h-5 w-px bg-border/80 sm:block"
                                />
                                )}

                                {/* Exports Group */}
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/75">
                                        Exports
                                    </span>
                                    <ToolDockButton
                                        icon={Archive}
                                        label="CA Zip Pack"
                                        badge={!proActive ? "Pro" : undefined}
                                        iconTone="text-sky-600 dark:text-sky-400"
                                        disabled={savedInvoices.length === 0}
                                        onClick={() => setCaPackOpen(true)}
                                    />
                                    {showAgencySection && (
                                    <ToolDockButton
                                        icon={Layers}
                                        label={
                                            isAgency && authenticated
                                                ? "Bulk CA Pack"
                                                : "Bulk Pack"
                                        }
                                        prefix={
                                            isAgency && !authenticated
                                                ? "Sign in"
                                                : undefined
                                        }
                                        badge={!isAgency ? "Agency" : undefined}
                                        iconTone="text-amber-600 dark:text-amber-400"
                                        onClick={() => {
                                            if (isAgency && authenticated) {
                                                setBulkCaPackOpen(true);
                                            } else {
                                                setProModalOpen(true);
                                            }
                                        }}
                                    />
                                    )}
                                </div>

                                {showAgencySection && (
                                <>
                                <div
                                    aria-hidden="true"
                                    className="hidden h-5 w-px bg-border/80 sm:block"
                                />

                                {/* Workspace Group (Agency-only or Free preview) */}
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/75">
                                        Workspace
                                    </span>
                                    <ToolDockButton
                                        icon={Building2}
                                        label="Brands"
                                        prefix={
                                            isAgency && !authenticated
                                                ? "Sign in"
                                                : undefined
                                        }
                                        badge={!isAgency ? "Agency" : undefined}
                                        onClick={() => {
                                            if (isAgency && authenticated) {
                                                setBrandsOpen(true);
                                            } else {
                                                setProModalOpen(true);
                                            }
                                        }}
                                    />
                                    <ToolDockButton
                                        icon={Users}
                                        label="Team"
                                        prefix={
                                            isAgency && !authenticated
                                                ? "Sign in"
                                                : undefined
                                        }
                                        badge={!isAgency ? "Agency" : undefined}
                                        onClick={() => {
                                            if (isAgency && authenticated) {
                                                setTeamOpen(true);
                                            } else {
                                                setProModalOpen(true);
                                            }
                                        }}
                                    />
                                    <ToolDockButton
                                        icon={LifeBuoy}
                                        label={
                                            isAgency && authenticated
                                                ? "Priority Support"
                                                : "Support"
                                        }
                                        prefix={
                                            isAgency && !authenticated
                                                ? "Sign in"
                                                : undefined
                                        }
                                        badge={!isAgency ? "Agency" : undefined}
                                        iconTone="text-indigo-600 dark:text-indigo-400"
                                        onClick={() => {
                                            if (isAgency && authenticated) {
                                                setSupportOpen(true);
                                            } else {
                                                setProModalOpen(true);
                                            }
                                        }}
                                    />
                                </div>
                                </>
                                )}
                                {authenticated && !isAgency && !isInvitedUser && boundUserId && (
                                    <ToolDockButton
                                        icon={Users}
                                        label="Join Team"
                                        onClick={() =>
                                            setAcceptInviteOpen(true)
                                        }
                                    />
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Interactive KPI Summary Cards */}
                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                        {/* Outstanding */}
                        <button
                            type="button"
                            onClick={() =>
                                setFilter((prev) =>
                                    prev === "unpaid" ? "all" : "unpaid"
                                )
                            }
                            className={cn(
                                "group relative flex flex-col justify-between overflow-hidden rounded-lg border bg-card p-5 text-left shadow-card",
                                "hover:border-amber-500/40 hover:shadow-card-hover",
                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
                                filter === "unpaid"
                                    ? "border-amber-500/60 ring-1 ring-amber-500/30"
                                    : "border-border/80"
                            )}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                    Outstanding
                                </span>
                                <span className="flex h-8 w-8 items-center justify-center rounded-md bg-muted text-amber-600 dark:text-amber-400">
                                    <Clock className="h-4 w-4" />
                                </span>
                            </div>
                            <div className="mt-3">
                                <p className="text-2xl font-bold tracking-tight text-foreground">
                                    <AnimatedMoney
                                        value={activeTotals.totalOutstanding}
                                        currency={activeCurrency}
                                    />
                                </p>
                                <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                    <span>
                                        {summary.unpaidCount +
                                            summary.partialCount +
                                            summary.overdueCount}{" "}
                                        awaiting payment
                                        {extraOutstanding
                                            ? ` · ${extraOutstanding}`
                                            : ""}
                                    </span>
                                    <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-all duration-150 group-hover:translate-x-0.5 group-group-hover:opacity-70" />
                                </div>
                            </div>
                            <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                                <div
                                    className="h-full rounded-full bg-amber-500 transition-all duration-500 ease-out"
                                    style={{ width: `${outstandingPct}%` }}
                                />
                            </div>
                        </button>

                        {/* Overdue */}
                        <button
                            type="button"
                            onClick={() =>
                                setFilter((prev) =>
                                    prev === "overdue" ? "all" : "overdue"
                                )
                            }
                            className={cn(
                                "group relative flex flex-col justify-between overflow-hidden rounded-lg border bg-card p-5 text-left shadow-card",
                                "hover:border-rose-500/45 hover:shadow-card-hover",
                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500",
                                filter === "overdue"
                                    ? "border-rose-500/60 ring-1 ring-rose-500/30"
                                    : summary.overdueCount > 0
                                      ? "border-rose-500/35"
                                      : "border-border/80"
                            )}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                    Overdue
                                    {summary.overdueCount > 0 && (
                                        <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                                    )}
                                </span>
                                <span
                                    className={cn(
                                        "flex h-8 w-8 items-center justify-center rounded-md transition-transform duration-200 group-hover:scale-105",
                                        summary.overdueCount > 0
                                            ? "bg-muted text-rose-600 dark:text-rose-400"
                                            : "bg-muted/70 text-muted-foreground"
                                    )}
                                >
                                    <AlertTriangle className="h-4 w-4" />
                                </span>
                            </div>
                            <div className="mt-3">
                                <p
                                    className={cn(
                                        "text-2xl font-bold tracking-tight",
                                        summary.overdueCount > 0
                                            ? "text-rose-600 dark:text-rose-400"
                                            : "text-foreground"
                                    )}
                                >
                                    <AnimatedMoney
                                        value={activeTotals.totalOverdue}
                                        currency={activeCurrency}
                                    />
                                </p>
                                <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                    <span>
                                        {summary.overdueCount}{" "}
                                        {summary.overdueCount === 1
                                            ? "invoice"
                                            : "invoices"}{" "}
                                        past due
                                        {extraOverdue
                                            ? ` · ${extraOverdue}`
                                            : ""}
                                    </span>
                                    <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-all duration-150 group-hover:translate-x-0.5 group-group-hover:opacity-70" />
                                </div>
                            </div>
                            <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                                <div
                                    className="h-full rounded-full bg-rose-500 transition-all duration-500 ease-out"
                                    style={{ width: `${overduePct}%` }}
                                />
                            </div>
                        </button>

                        {/* Collected */}
                        <button
                            type="button"
                            onClick={() =>
                                setFilter((prev) =>
                                    prev === "paid" ? "all" : "paid"
                                )
                            }
                            className={cn(
                                "group relative flex flex-col justify-between overflow-hidden rounded-lg border bg-card p-5 text-left shadow-card",
                                "hover:border-emerald-500/45 hover:shadow-card-hover",
                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500",
                                filter === "paid"
                                    ? "border-emerald-500/60 ring-1 ring-emerald-500/30"
                                    : "border-border/80"
                            )}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                    Collected
                                </span>
                                <span className="flex h-8 w-8 items-center justify-center rounded-md bg-muted text-emerald-600 dark:text-emerald-400">
                                    <CheckCircle2 className="h-4 w-4" />
                                </span>
                            </div>
                            <div className="mt-3">
                                <div className="flex items-baseline gap-2">
                                    <p className="text-2xl font-bold tracking-tight text-emerald-700 dark:text-emerald-400">
                                        <AnimatedMoney
                                            value={activeTotals.totalCollected}
                                            currency={activeCurrency}
                                        />
                                    </p>
                                    {summary.totalCount > 0 && (
                                        <span className="rounded-md bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                                            {collectedPct}%
                                        </span>
                                    )}
                                </div>
                                <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                    <span>
                                        {summary.paidCount} paid ·{" "}
                                        {summary.partialCount} partial
                                        {extraCollected
                                            ? ` · ${extraCollected}`
                                            : ""}
                                    </span>
                                    <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-all duration-150 group-hover:translate-x-0.5 group-group-hover:opacity-70" />
                                </div>
                            </div>
                            <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                                <div
                                    className="h-full rounded-full bg-emerald-500 transition-all duration-500 ease-out"
                                    style={{ width: `${collectedPct}%` }}
                                />
                            </div>
                        </button>

                        {/* Total Billed */}
                        <button
                            type="button"
                            onClick={() => setFilter("all")}
                            className={cn(
                                "group relative flex flex-col justify-between overflow-hidden rounded-lg border bg-card p-5 text-left shadow-card",
                                "hover:border-slate-400/50 hover:shadow-card-hover dark:hover:border-slate-600/80",
                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                filter === "all" && hasActiveFilter
                                    ? "border-border/80"
                                    : "border-border/80"
                            )}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                    Total Billed
                                </span>
                                <span className="flex h-8 w-8 items-center justify-center rounded-md bg-muted text-muted-foreground group-hover:scale-105">
                                    <IndianRupee className="h-4 w-4" />
                                </span>
                            </div>
                            <div className="mt-3">
                                <p className="text-2xl font-bold tracking-tight text-foreground">
                                    <AnimatedMoney
                                        value={activeTotals.totalBilled}
                                        currency={activeCurrency}
                                    />
                                </p>
                                <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                    <span>
                                        {summary.totalCount} saved{" "}
                                        {summary.totalCount === 1
                                            ? "invoice"
                                            : "invoices"}
                                        {extraBilled ? ` · ${extraBilled}` : ""}
                                    </span>
                                    <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-all duration-150 group-hover:translate-x-0.5 group-group-hover:opacity-70" />
                                </div>
                            </div>
                            {/* Multi-segment breakdown bar */}
                            <div className="mt-4 flex h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                                <div
                                    className="h-full bg-emerald-500 transition-all duration-500 ease-out"
                                    style={{ width: `${collectedPct}%` }}
                                />
                                <div
                                    className="h-full bg-amber-500 transition-all duration-500 ease-out"
                                    style={{
                                        width: `${pendingNotOverduePct}%`,
                                    }}
                                />
                                <div
                                    className="h-full bg-rose-500 transition-all duration-500 ease-out"
                                    style={{ width: `${overduePct}%` }}
                                />
                            </div>
                        </button>
                    </div>

                    {/* Ledger Container */}
                    <div
                        className="overflow-hidden rounded-lg border border-border/80 bg-card shadow-card"
                    >
                        {/* Toolbar */}
                        <div className="flex flex-col gap-3 border-b border-border/70 p-4 md:flex-row md:items-center md:justify-between">
                            <div className="flex flex-wrap items-center gap-1.5">
                                {filterTabs.map((tab) => {
                                    const active = filter === tab.id;
                                    return (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            onClick={() => setFilter(tab.id)}
                                            className={cn(
                                                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium",
                                                active
                                                    ? "border-emerald-600 bg-emerald-600 text-white "
                                                    : "border-border/80 bg-background text-muted-foreground hover:border-border hover:bg-muted/60 hover:text-foreground"
                                            )}
                                        >
                                            {!active && tab.dot && (
                                                <span
                                                    aria-hidden="true"
                                                    className={cn(
                                                        "h-1.5 w-1.5 rounded-full",
                                                        tab.dot
                                                    )}
                                                />
                                            )}
                                            <span>{tab.label}</span>
                                            <span
                                                className={cn(
                                                    "rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums",
                                                    active
                                                        ? "bg-white/20 text-white"
                                                        : "bg-muted text-foreground/85"
                                                )}
                                            >
                                                {tab.count}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>

                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                <div className="relative w-full sm:w-64">
                                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                                    <Input
                                        value={search}
                                        onChange={(e) =>
                                            setSearch(e.target.value)
                                        }
                                        aria-label="Search invoices"
                                        placeholder="Search #invoice, client, GSTIN…"
                                        className="h-9 rounded-lg border-border/80 bg-background pl-8 pr-8 text-sm transition-colors focus-visible:border-emerald-500/60"
                                    />
                                    {search && (
                                        <button
                                            type="button"
                                            onClick={() => setSearch("")}
                                            aria-label="Clear search"
                                            className="absolute right-2 top-2 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                </div>

                                <Select
                                    value={sortBy}
                                    onValueChange={(v) =>
                                        setSortBy(v as SortOption)
                                    }
                                >
                                    <SelectTrigger className="h-9 w-full rounded-lg border-border/80 bg-background sm:w-44">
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

                        {/* Active filter status bar */}
                        {hasActiveFilter && savedInvoicesLoaded && savedInvoices.length > 0 && (
                            <div className="flex items-center justify-between border-b border-border/60 bg-muted/20 px-4 py-2 text-xs text-muted-foreground">
                                <span>
                                    Showing{" "}
                                    <strong className="font-semibold text-foreground tabular-nums">
                                        {filteredAndSorted.length}
                                    </strong>{" "}
                                    of{" "}
                                    <span className="tabular-nums">
                                        {savedInvoices.length}
                                    </span>{" "}
                                    {savedInvoices.length === 1
                                        ? "invoice"
                                        : "invoices"}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setFilter("all");
                                        setSearch("");
                                    }}
                                    className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                                >
                                    Reset filters
                                </button>
                            </div>
                        )}

                        {/* Loading / Empty State */}
                        {!savedInvoicesLoaded ? (
                            <div
                                className="space-y-2.5 p-4"
                                aria-busy="true"
                            >
                                <Skeleton className="h-14 w-full rounded-md" />
                                <Skeleton className="h-14 w-full rounded-md" />
                                <Skeleton className="h-14 w-full rounded-md" />
                            </div>
                        ) : savedInvoices.length === 0 ? (
                            <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
                                <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                                    <FileText className="h-7 w-7" />
                                </div>
                                <h2 className="mt-4 text-base font-semibold text-foreground">
                                    No saved invoices yet
                                </h2>
                                <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
                                    Save your active invoice from the builder or
                                    click &ldquo;Save Current Draft&rdquo; above
                                    to track Paid, Unpaid, and Overdue balances.
                                </p>
                                <div className="mt-5 flex flex-wrap justify-center gap-2">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className=""
                                        onClick={() =>
                                            void handleSaveActiveForm()
                                        }
                                    >
                                        <BookmarkPlus className="mr-1.5 h-4 w-4" />
                                        Save Current Draft
                                    </Button>
                                    <Button
                                        asChild
                                        variant="brand"
                                        size="sm"
                                        className=""
                                    >
                                        <Link href="/">
                                            Go to Invoice Builder
                                        </Link>
                                    </Button>
                                </div>
                            </div>
                        ) : filteredAndSorted.length === 0 ? (
                            <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
                                <div className="flex h-11 w-11 items-center justify-center rounded-md border border-border/80 bg-muted/60 text-muted-foreground">
                                    <Search className="h-5 w-5" />
                                </div>
                                <p className="mt-3 text-sm font-medium text-foreground">
                                    No matching invoices found
                                </p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    Try clearing your search or switching status
                                    tabs.
                                </p>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="mt-4 h-8 text-xs"
                                    onClick={() => {
                                        setFilter("all");
                                        setSearch("");
                                    }}
                                >
                                    Clear filters
                                </Button>
                            </div>
                        ) : (
                            <>
                                {/* Desktop Table */}
                                <div className="hidden overflow-x-auto md:block">
                                    <table className="w-full text-left text-sm">
                                        <thead>
                                            <tr className="border-b border-border/70 bg-muted/30 text-[11px] uppercase tracking-wider text-muted-foreground">
                                                <th className="py-3 pl-5 pr-4 font-semibold">
                                                    Invoice
                                                </th>
                                                <th className="py-3 pr-4 font-semibold">
                                                    Client
                                                </th>
                                                <th className="py-3 pr-4 font-semibold">
                                                    Due Date
                                                </th>
                                                <th className="py-3 pr-4 text-right font-semibold">
                                                    Amount
                                                </th>
                                                <th className="py-3 pl-4 pr-4 font-semibold">
                                                    Status
                                                </th>
                                                <th className="py-3 pl-2 pr-5 text-right font-semibold">
                                                    Actions
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-border/60">
                                            {filteredAndSorted.map(
                                                (
                                                    {
                                                        invoice,
                                                        index,
                                                        effective,
                                                        overdueDays,
                                                        total,
                                                        paid,
                                                        outstanding,
                                                    }) => {
                                                    const paidPct =
                                                        total > 0
                                                            ? Math.min(
                                                                  100,
                                                                  Math.round(
                                                                      (paid /
                                                                          total) *
                                                                          100
                                                                  )
                                                              )
                                                            : 0;
                                                    return (
                                                        <tr
                                                            key={`${invoice.details.invoiceNumber}-${index}`}
                                                            className={cn(
                                                                "group border-l-2 transition-colors duration-150 hover:bg-muted/35",
                                                                ROW_ACCENT[
                                                                    effective
                                                                ]
                                                            )}
                                                        >
                                                            <td className="py-3.5 pl-4 pr-4 align-middle">
                                                                <p className="font-mono text-[13px] font-semibold text-foreground">
                                                                    #
                                                                    {
                                                                        invoice
                                                                            .details
                                                                            .invoiceNumber
                                                                    }
                                                                </p>
                                                                <p className="mt-0.5 text-xs text-muted-foreground">
                                                                    {invoice
                                                                        .details
                                                                        .documentType ===
                                                                    "bill_of_supply"
                                                                        ? "Bill of Supply"
                                                                        : "Tax Invoice"}{" "}
                                                                    ·{" "}
                                                                    {formatDate(
                                                                        invoice
                                                                            .details
                                                                            .invoiceDate,
                                                                        "en-IN"
                                                                    )}
                                                                </p>
                                                            </td>

                                                            <td className="py-3.5 pr-4 align-middle">
                                                                <div className="flex items-center gap-2.5">
                                                                    <ClientAvatar
                                                                        name={
                                                                            invoice
                                                                                .receiver
                                                                                .name
                                                                        }
                                                                    />
                                                                    <div className="min-w-0">
                                                                        <p className="truncate font-medium text-foreground">
                                                                            {invoice
                                                                                .receiver
                                                                                .name ||
                                                                                "Unnamed Client"}
                                                                        </p>
                                                                        {invoice
                                                                            .receiver
                                                                            .gstin && (
                                                                            <p className="font-mono text-[11px] text-muted-foreground">
                                                                                {
                                                                                    invoice
                                                                                        .receiver
                                                                                        .gstin
                                                                                }
                                                                            </p>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </td>

                                                            <td className="py-3.5 pr-4 align-middle">
                                                                <p className="text-[13px] text-foreground">
                                                                    {formatDate(
                                                                        invoice
                                                                            .details
                                                                            .dueDate,
                                                                        "en-IN"
                                                                    )}
                                                                </p>
                                                                <DueHint
                                                                    invoice={
                                                                        invoice
                                                                    }
                                                                />
                                                            </td>

                                                            <td className="py-3.5 pr-4 text-right align-middle tabular-nums">
                                                                <p className="font-semibold text-foreground">
                                                                    {formatMoney(
                                                                        total,
                                                                        invoice
                                                                            .details
                                                                            .currency
                                                                    )}
                                                                </p>
                                                                {effective ===
                                                                    "partial" && (
                                                                    <div className="ml-auto mt-1 w-28 space-y-1">
                                                                        <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                                                                            <div
                                                                                className="h-full rounded-full bg-sky-500 transition-all duration-300"
                                                                                style={{
                                                                                    width: `${paidPct}%`,
                                                                                }}
                                                                            />
                                                                        </div>
                                                                        <p className="text-[11px] text-muted-foreground">
                                                                            Bal{" "}
                                                                            {formatMoney(
                                                                                outstanding,
                                                                                invoice
                                                                                    .details
                                                                                    .currency
                                                                            )}
                                                                        </p>
                                                                    </div>
                                                                )}
                                                            </td>

                                                            <td className="py-3.5 pl-4 pr-4 align-middle">
                                                                <InvoiceStatusBadge
                                                                    status={
                                                                        effective
                                                                    }
                                                                    daysOverdue={
                                                                        overdueDays
                                                                    }
                                                                />
                                                                {(() => {
                                                                    const live = liveLinksByNo[invoice.details.invoiceNumber];
                                                                    if (!live) return null;
                                                                    if (live.upiClickCount > 0) {
                                                                        return (
                                                                            <p className="mt-1 flex items-center gap-1 text-[10.5px] font-medium text-indigo-700 dark:text-indigo-400">
                                                                                <Eye className="h-3 w-3 shrink-0" />
                                                                                UPI tapped {live.lastUpiClickAt ? formatRelativeViewTime(live.lastUpiClickAt) : ""}
                                                                            </p>
                                                                        );
                                                                    }
                                                                    if (live.lastViewedAt) {
                                                                        return (
                                                                            <p className="mt-1 flex items-center gap-1 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400">
                                                                                <Eye className="h-3 w-3 shrink-0" />
                                                                                Viewed {formatRelativeViewTime(live.lastViewedAt)}
                                                                            </p>
                                                                        );
                                                                    }
                                                                    return (
                                                                        <p className="mt-1 flex items-center gap-1 text-[10.5px] text-muted-foreground">
                                                                            <Link2 className="h-3 w-3 shrink-0" />
                                                                            Link shared
                                                                        </p>
                                                                    );
                                                                })()}
                                                            </td>

                                                            <td className="py-3.5 pl-2 pr-5 text-right align-middle">
                                                                <div className="flex flex-nowrap items-center justify-end gap-1.5">
                                                                    {effective ===
                                                                    "paid" ? (
                                                                        <Button
                                                                            type="button"
                                                                            variant="outline"
                                                                            size="sm"
                                                                            className="h-8 border-border/80 bg-background px-2.5 text-xs"
                                                                            onClick={() =>
                                                                                void handleStatusChange(
                                                                                    invoice
                                                                                        .details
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
                                                                            className="h-8 border-emerald-600/35 bg-emerald-500/[0.06] px-2.5 text-xs text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
                                                                            onClick={() =>
                                                                                void handleStatusChange(
                                                                                    invoice
                                                                                        .details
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
                                                                        invoice={
                                                                            invoice
                                                                        }
                                                                        onSave={(
                                                                            amount
                                                                        ) =>
                                                                            handleStatusChange(
                                                                                invoice
                                                                                    .details
                                                                                    .invoiceNumber,
                                                                                amount >=
                                                                                    total
                                                                                    ? "paid"
                                                                                    : amount <=
                                                                                        0
                                                                                      ? "unpaid"
                                                                                      : "partial",
                                                                                amount
                                                                            )
                                                                        }
                                                                    />

                                                                    <Tooltip>
                                                                        <TooltipTrigger asChild>
                                                                            <Button
                                                                                type="button"
                                                                                variant="ghost"
                                                                                size="icon"
                                                                                className="h-8 w-8 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-400"
                                                                                aria-label={`Live payment link for ${invoice.details.invoiceNumber}`}
                                                                                onClick={() =>
                                                                                    setActiveLiveLink({ ownerId: boundUserId ?? null, invoiceNumber: invoice.details.invoiceNumber, invoice })
                                                                                }
                                                                            >
                                                                                <Link2 className="h-4 w-4" />
                                                                            </Button>
                                                                        </TooltipTrigger>
                                                                        <TooltipContent>
                                                                            {liveLinksByNo[invoice.details.invoiceNumber]
                                                                                ? "View Live Payment Link & Stats"
                                                                                : "Create 1-Click Live Payment Link"}
                                                                        </TooltipContent>
                                                                    </Tooltip>

                                                                    {effective !==
                                                                        "paid" &&
                                                                        effective !==
                                                                            "draft" && (
                                                                            <Tooltip>
                                                                                <TooltipTrigger
                                                                                    asChild
                                                                                >
                                                                                    <Button
                                                                                        type="button"
                                                                                        variant="ghost"
                                                                                        size="icon"
                                                                                        className="h-8 w-8 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-400"
                                                                                        aria-label={`Send WhatsApp reminder for ${invoice.details.invoiceNumber}`}
                                                                                        onClick={() =>
                                                                                            handleWhatsAppReminder(
                                                                                                invoice
                                                                                            )
                                                                                        }
                                                                                    >
                                                                                        <MessageCircle className="h-4 w-4" />
                                                                                    </Button>
                                                                                </TooltipTrigger>
                                                                                <TooltipContent>
                                                                                    Send WhatsApp Reminder
                                                                                </TooltipContent>
                                                                            </Tooltip>
                                                                        )}

                                                                    <Tooltip>
                                                                        <TooltipTrigger
                                                                            asChild
                                                                        >
                                                                            <Button
                                                                                type="button"
                                                                                variant="ghost"
                                                                                size="icon"
                                                                                className="h-8 w-8 text-muted-foreground hover:bg-accent hover:text-foreground"
                                                                                aria-label={`Open invoice ${invoice.details.invoiceNumber} in builder`}
                                                                                onClick={() =>
                                                                                    handleEditInBuilder(
                                                                                        invoice
                                                                                    )
                                                                                }
                                                                            >
                                                                                <ExternalLink className="h-4 w-4" />
                                                                            </Button>
                                                                        </TooltipTrigger>
                                                                        <TooltipContent>
                                                                            Open in Builder
                                                                        </TooltipContent>
                                                                    </Tooltip>

                                                                    <Tooltip>
                                                                        <TooltipTrigger
                                                                            asChild
                                                                        >
                                                                            <Button
                                                                                type="button"
                                                                                variant="ghost"
                                                                                size="icon"
                                                                                className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                                                                aria-label={`Delete invoice ${invoice.details.invoiceNumber}`}
                                                                                onClick={() =>
                                                                                    setPendingDeleteInvoice(
                                                                                        invoice
                                                                                            .details
                                                                                            .invoiceNumber
                                                                                    )
                                                                                }
                                                                            >
                                                                                <Trash2 className="h-4 w-4" />
                                                                            </Button>
                                                                        </TooltipTrigger>
                                                                        <TooltipContent>
                                                                            Delete Invoice
                                                                        </TooltipContent>
                                                                    </Tooltip>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    );
                                                }
                                            )}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Mobile Cards */}
                                <div className="space-y-3 p-3.5 md:hidden">
                                    {filteredAndSorted.map(
                                        (
                                            {
                                                invoice,
                                                index,
                                                effective,
                                                overdueDays,
                                                total,
                                                paid,
                                                outstanding,
                                            }) => {
                                            const paidPct =
                                                total > 0
                                                    ? Math.min(
                                                          100,
                                                          Math.round(
                                                              (paid / total) *
                                                                  100
                                                          )
                                                      )
                                                    : 0;
                                            return (
                                                <div
                                                    key={`${invoice.details.invoiceNumber}-${index}`}
                                                    className={cn(
                                                        "space-y-3 rounded-md border border-border/80 border-l-2 bg-background p-3.5 shadow-sm",
                                                        ROW_ACCENT[effective]
                                                    )}
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="flex min-w-0 items-center gap-2.5">
                                                            <ClientAvatar
                                                                name={
                                                                    invoice
                                                                        .receiver
                                                                        .name
                                                                }
                                                            />
                                                            <div className="min-w-0">
                                                                <p className="font-mono text-xs font-semibold text-foreground">
                                                                    #
                                                                    {
                                                                        invoice
                                                                            .details
                                                                            .invoiceNumber
                                                                    }
                                                                </p>
                                                                <p className="truncate text-sm font-medium text-foreground">
                                                                    {invoice
                                                                        .receiver
                                                                        .name ||
                                                                        "Unnamed Client"}
                                                                </p>
                                                            </div>
                                                        </div>
                                                        <InvoiceStatusBadge
                                                            status={effective}
                                                            daysOverdue={
                                                                overdueDays
                                                            }
                                                        />
                                                    </div>

                                                    <div className="flex items-center justify-between text-sm">
                                                        <div>
                                                            <p className="text-xs text-muted-foreground">
                                                                Due{" "}
                                                                {formatDate(
                                                                    invoice
                                                                        .details
                                                                        .dueDate,
                                                                    "en-IN"
                                                                )}
                                                            </p>
                                                            <DueHint
                                                                invoice={
                                                                    invoice
                                                                }
                                                            />
                                                        </div>
                                                        <div className="text-right tabular-nums">
                                                            <p className="font-semibold text-foreground">
                                                                {formatMoney(
                                                                    total,
                                                                    invoice
                                                                        .details
                                                                        .currency
                                                                )}
                                                            </p>
                                                            {effective ===
                                                                "partial" && (
                                                                <p className="text-xs text-muted-foreground">
                                                                    Paid{" "}
                                                                    {formatMoney(
                                                                        paid,
                                                                        invoice
                                                                            .details
                                                                            .currency
                                                                    )}{" "}
                                                                    · Bal{" "}
                                                                    {formatMoney(
                                                                        outstanding,
                                                                        invoice
                                                                            .details
                                                                            .currency
                                                                    )}
                                                                </p>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {effective === "partial" && (
                                                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                                            <div
                                                                className="h-full rounded-full bg-sky-500 transition-all duration-300"
                                                                style={{
                                                                    width: `${paidPct}%`,
                                                                }}
                                                            />
                                                        </div>
                                                    )}

                                                    <div className="flex flex-wrap gap-1.5 border-t border-border/70 pt-2.5">
                                                        {effective ===
                                                        "paid" ? (
                                                            <Button
                                                                type="button"
                                                                variant="outline"
                                                                size="sm"
                                                                className="h-8 px-2.5 text-xs"
                                                                onClick={() =>
                                                                    void handleStatusChange(
                                                                        invoice
                                                                            .details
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
                                                                className="h-8 border-emerald-600/35 bg-emerald-500/[0.06] px-2.5 text-xs text-emerald-700 dark:text-emerald-300"
                                                                onClick={() =>
                                                                    void handleStatusChange(
                                                                        invoice
                                                                            .details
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
                                                                    invoice
                                                                        .details
                                                                        .invoiceNumber,
                                                                    amount >=
                                                                        total
                                                                        ? "paid"
                                                                        : amount <=
                                                                            0
                                                                          ? "unpaid"
                                                                          : "partial",
                                                                    amount
                                                                )
                                                            }
                                                        />

                                                        <Button
                                                            type="button"
                                                            variant="outline"
                                                            size="sm"
                                                            className="h-8 px-2.5 text-xs"
                                                            onClick={() =>
                                                                setActiveLiveLink({ ownerId: boundUserId ?? null, invoiceNumber: invoice.details.invoiceNumber, invoice })
                                                            }
                                                        >
                                                            <Link2 className="mr-1 h-3.5 w-3.5 text-emerald-600" />
                                                            Link
                                                        </Button>

                                                        {effective !== "paid" &&
                                                            effective !==
                                                                "draft" && (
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
                                                                handleEditInBuilder(
                                                                    invoice
                                                                )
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
                                                                    invoice
                                                                        .details
                                                                        .invoiceNumber
                                                                )
                                                            }
                                                        >
                                                            Delete
                                                        </Button>
                                                    </div>
                                                </div>
                                            );
                                        }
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
                                Delete invoice{" "}
                                {pendingDeleteInvoice
                                    ? `#${pendingDeleteInvoice}`
                                    : ""}
                                ?
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                This permanently removes the saved invoice from
                                encrypted browser storage and cannot be undone.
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

                {activeLiveLink &&
                    activeLiveLink.ownerId === (boundUserId ?? null) && (() => {
                        const resolvedInvoice =
                            savedInvoices.find(
                                (item) =>
                                    item.details.invoiceNumber ===
                                    activeLiveLink.invoiceNumber
                            ) ?? activeLiveLink.invoice;
                        return (
                            <LiveLinkModal
                                key={`${workspaceOwnerId ?? boundUserId ?? "anon"}:${boundUserId ?? "anon"}:${activeLiveLink.invoiceNumber}`}
                                open={true}
                                onOpenProModal={() => setProModalOpen(true)}
                                onOpenChange={(open) => {
                                    if (!open) setActiveLiveLink(null);
                                }}
                                invoice={resolvedInvoice}
                                paymentStatus={getStoredPaymentStatus(resolvedInvoice)}
                                paidAmount={getPaidAmount(resolvedInvoice)}
                                existingLink={
                                    liveLinksByNo[activeLiveLink.invoiceNumber] ?? null
                                }
                                onLinkUpdated={(() => {
                                    const capturedEpoch = accountEpochRef.current;
                                    return (updated: PaymentLinkSummary) => {
                                        if (capturedEpoch !== accountEpochRef.current) return;
                                        markLinkMutated(capturedEpoch, updated.invoiceNumber);
                                        liveLinksRef.current = {
                                            ...liveLinksRef.current,
                                            [updated.invoiceNumber]: updated,
                                        };
                                        setLiveLinksByNo((prev) => ({
                                            ...prev,
                                            [updated.invoiceNumber]: updated,
                                        }));
                                    };
                                })()}
                                onLinkRevoked={(() => {
                                    const capturedEpoch = accountEpochRef.current;
                                    return (revokedSlug: string, invNo: string) => {
                                        if (capturedEpoch !== accountEpochRef.current) return;
                                        revokedLinkSlugsRef.current.add(revokedSlug);
                                        const syncKey = `${capturedEpoch}:${invNo}`;
                                        linkSyncSeqRef.current[syncKey] =
                                            (linkSyncSeqRef.current[syncKey] ?? 0) + 1;
                                        markLinkMutated(capturedEpoch, invNo);
                                        const nextRef = { ...liveLinksRef.current };
                                        delete nextRef[invNo];
                                        liveLinksRef.current = nextRef;
                                        setLiveLinksByNo((prev) => {
                                            const next = { ...prev };
                                            delete next[invNo];
                                            return next;
                                        });
                                    };
                                })()}
                            />
                        );
                    })()}

                {proModalOpen && (
                    <ProModal
                        open={proModalOpen}
                        onOpenChange={setProModalOpen}
                        defaultPlan="pro_yearly"
                        defaultTab="activate"
                    />
                )}
            </main>
        </TooltipProvider>
    );
}
