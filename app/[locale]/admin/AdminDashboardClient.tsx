"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
    Activity,
    AlertTriangle,
    ArrowLeft,
    BellRing,
    Building2,
    CheckCircle2,
    Cloud,
    CreditCard,
    Crown,
    KeyRound,
    Layers,
    LifeBuoy,
    Loader2,
    Lock,
    Repeat,
    RotateCcw,
    Save,
    Settings,
    ShieldCheck,
    Users,
    XCircle,
    Zap,
} from "lucide-react";

import { Link } from "@/i18n/navigation";
import ErrorBoundary from "@/app/components/reusables/ErrorBoundary";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/ui/use-toast";
import { useEntitlement } from "@/hooks/useEntitlement";
import { formatInrFromPaise } from "@/lib/pricing";
import {
    formatPlanLabel,
    formatTierLabel,
    resumeSubscription,
    type CancellationMode,
    type PlanTier,
    type ProPlanId,
} from "@/lib/proStore";
import { buildExpiryBannerCopy, type SubscriptionState } from "@/lib/subscription";

const ProModal = dynamic(
    () => import("@/app/components/modals/pro/ProModal"),
    { ssr: false }
);
const CancelSubscriptionDialog = dynamic(
    () => import("@/app/components/modals/pro/CancelSubscriptionDialog"),
    { ssr: false }
);
const TeamModal = dynamic(
    () => import("@/app/components/modals/agency/TeamModal"),
    { ssr: false }
);
const BrandsModal = dynamic(
    () => import("@/app/components/modals/agency/BrandsModal"),
    { ssr: false }
);
const SupportModal = dynamic(
    () => import("@/app/components/modals/agency/SupportModal"),
    { ssr: false }
);

type WorkspaceSettingsDto = {
    workspaceName: string;
    defaultCurrency: string;
    defaultDocumentType: "tax_invoice" | "bill_of_supply";
    defaultPaymentTerms: string;
    invoicePrefix: string;
    hidePricingFromUsers: boolean;
    allowUserExports: boolean;
    allowUserReminders: boolean;
    expiryBannerEnabled: boolean;
};

type AdminOverviewDto = {
    ok: boolean;
    admin: {
        id: string;
        email: string | null;
        name: string | null;
        portalRole: "admin" | "user";
        workspaceRole: string;
    };
    subscription: {
        plan: ProPlanId;
        tier: PlanTier;
        source?: "env" | "db" | "none";
        licenseKeyMasked: string | null;
        boundEmail: string | null;
        expiresAt: string | null;
        gracePeriodEndsAt: string | null;
        daysRemaining: number | null;
        graceDaysRemaining: number | null;
        isLifetime: boolean;
        subscriptionState: SubscriptionState;
        isReadOnlyGrace: boolean;
        cancelAtPeriodEnd?: boolean;
        cancelledAt?: string | null;
        cancelReason?: string | null;
    };
    settings: WorkspaceSettingsDto;
    settingsPersisted: boolean;
    orders: Array<{
        id: string;
        plan: string;
        billingCycle: string;
        amountPaise: number;
        status: string;
        receipt: string;
        createdAt: string;
    }>;
    auditLogs: Array<{
        id: string;
        actorRole: string;
        action: string;
        resource: string;
        status: string;
        createdAt: string;
    }>;
    auditLogsUnavailable: boolean;
    team: {
        enabled: boolean;
        maxSeats: number;
        activeCount: number;
        invitedCount: number;
        totalCount: number;
    };
};

function formatDateLabel(iso: string | null): string {
    if (!iso) return "—";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "—";
    return dt.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
    });
}

function AdminDashboardInner() {
    const {
        authenticated,
        loading: entLoading,
        portalRole,
        isTeamMember,
        tier: entTier,
        plan: entPlan,
        boundUserId,
        refresh: refreshEntitlement,
    } = useEntitlement();

    const [overview, setOverview] = useState<AdminOverviewDto | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [savingSettings, setSavingSettings] = useState(false);
    const [resuming, setResuming] = useState(false);
    const loadSeqRef = useRef(0);

    const [settingsForm, setSettingsForm] = useState<WorkspaceSettingsDto>({
        workspaceName: "My Workspace",
        defaultCurrency: "INR",
        defaultDocumentType: "tax_invoice",
        defaultPaymentTerms: "Net 15",
        invoicePrefix: "INV",
        hidePricingFromUsers: true,
        allowUserExports: true,
        allowUserReminders: true,
        expiryBannerEnabled: true,
    });

    const [proModalOpen, setProModalOpen] = useState(false);
    const [proModalTab, setProModalTab] = useState<"checkout" | "activate">("checkout");
    const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
    const [cancelInitialMode, setCancelInitialMode] = useState<CancellationMode>("period_end");

    useEffect(() => {
        setCancelDialogOpen(false);
    }, [boundUserId]);
    const [teamModalOpen, setTeamModalOpen] = useState(false);
    const [brandsModalOpen, setBrandsModalOpen] = useState(false);
    const [supportModalOpen, setSupportModalOpen] = useState(false);

    const loadOverview = useCallback(async () => {
        const seq = ++loadSeqRef.current;
        setLoading(true);
        setError(null);
        try {
            const res = await fetch("/api/admin/overview", {
                method: "GET",
                cache: "no-store",
            });
            const data = (await res.json().catch(() => ({}))) as AdminOverviewDto & {
                error?: string;
                code?: string;
            };
            if (seq !== loadSeqRef.current) return;
            if (!res.ok || !data.ok) {
                setOverview(null);
                setError(
                    data.error ??
                        (res.status === 403
                            ? "Admin Console is restricted to your Workspace Admin."
                            : "Could not load Admin Console.")
                );
                return;
            }
            setOverview(data);
            setSettingsForm(data.settings);
        } catch {
            if (seq !== loadSeqRef.current) return;
            setError("Network error while loading Admin Console.");
        } finally {
            if (seq === loadSeqRef.current) setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (entLoading) return;
        // Clear any prior admin's overview immediately whenever account identity changes.
        setOverview(null);
        if (!authenticated || portalRole !== "admin" || isTeamMember) {
            loadSeqRef.current += 1;
            setLoading(false);
            return;
        }
        void loadOverview();
    }, [authenticated, boundUserId, entLoading, portalRole, isTeamMember, loadOverview]);

    const handleResumeSubscription = async (ownerId: string) => {
        if (resuming) return;
        setResuming(true);
        try {
            const res = await resumeSubscription({ expectedUserId: ownerId });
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
                    : "Your cancellation has been reversed and your plan remains active.",
            });
            void loadOverview();
        } finally {
            setResuming(false);
        }
    };

    const handleSaveSettings = async () => {
        setSavingSettings(true);
        try {
            const res = await fetch("/api/workspace/settings", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(settingsForm),
            });
            const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                settings?: WorkspaceSettingsDto;
                error?: string;
            };
            if (!res.ok || !data.ok) {
                toast({
                    variant: "destructive",
                    title: "Could not save settings",
                    description: data.error ?? "Please check your inputs and try again.",
                });
                return;
            }
            if (data.settings) setSettingsForm(data.settings);
            toast({
                title: "Workspace settings saved",
                description: "All team users will inherit these defaults automatically.",
            });
            void loadOverview();
        } catch {
            toast({
                variant: "destructive",
                title: "Network error",
                description: "Could not save settings right now. Your changes are still in the form — please retry.",
            });
        } finally {
            setSavingSettings(false);
        }
    };

    if (entLoading || (authenticated && portalRole === "admin" && !isTeamMember && loading)) {
        return (
            <main className="container flex min-h-[55vh] items-center justify-center py-16">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading Admin Console…
                </div>
            </main>
        );
    }

    if (!authenticated) {
        return (
            <main className="container flex min-h-[60vh] items-center justify-center py-12">
                <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-card">
                    <ShieldCheck className="mx-auto h-10 w-10 text-emerald-600 dark:text-emerald-400" />
                    <h1 className="mt-4 text-xl font-bold text-foreground">
                        Admin Sign-in Required
                    </h1>
                    <p className="mt-2 text-sm text-muted-foreground">
                        Sign in through the Admin portal to manage your plan,
                        billing, workspace settings, and security audit logs.
                    </p>
                    <Button asChild variant="brand" className="mt-6 w-full">
                        <Link href="/login?portal=admin">Go to Admin Login</Link>
                    </Button>
                </div>
            </main>
        );
    }

    // Strict RBAC UI barrier (server API also returns 403)
    if (portalRole === "user" || isTeamMember) {
        return (
            <main className="container flex min-h-[60vh] items-center justify-center py-12">
                <div
                    data-testid="admin-access-denied"
                    className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-card"
                >
                    <Lock className="mx-auto h-10 w-10 text-muted-foreground" />
                    <h1 className="mt-4 text-xl font-bold text-foreground">
                        Workspace Admin Only
                    </h1>
                    <p className="mt-2 text-sm text-muted-foreground">
                        You are signed in as a Team User. Billing, subscription
                        renewals, and product settings are managed exclusively by
                        your Workspace Admin.
                    </p>
                    <Button asChild variant="brand" className="mt-6 w-full">
                        <Link href="/invoices">Back to Workspace</Link>
                    </Button>
                </div>
            </main>
        );
    }

    if (error || !overview) {
        return (
            <main className="container py-12">
                <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-rose-50/70 p-6 text-center dark:border-rose-900 dark:bg-rose-950/40">
                    <AlertTriangle className="mx-auto h-8 w-8 text-rose-600 dark:text-rose-400" />
                    <h1 className="mt-3 text-lg font-semibold text-foreground">
                        Unable to load Admin Console
                    </h1>
                    <p className="mt-1 text-sm text-muted-foreground">{error}</p>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-4"
                        onClick={() => void loadOverview()}
                    >
                        Retry
                    </Button>
                </div>
            </main>
        );
    }

    const { subscription, orders, auditLogs, team } = overview;
    const activeTier = subscription.tier ?? entTier;
    const activePlan = subscription.plan ?? entPlan;
    const isAgency = activeTier === "agency";
    const isPro = activeTier === "pro" || activeTier === "agency";
    const cancelAtPeriodEnd = Boolean(subscription.cancelAtPeriodEnd);
    const ownerUserId = overview.admin.id || boundUserId || "";
    const canCancelDbSubscription = isPro && (subscription.source ?? "db") === "db";

    const expiryCopy = buildExpiryBannerCopy({
        subscriptionState: subscription.subscriptionState,
        tier: activeTier === "free" ? "pro" : activeTier,
        daysRemaining: subscription.daysRemaining,
        graceDaysRemaining: subscription.graceDaysRemaining,
        portalRole: "admin",
        cancelAtPeriodEnd,
        expiresAt: subscription.expiresAt,
    });

    return (
        <main className="min-h-[calc(100dvh-8rem)] bg-background py-8 md:py-10">
            <div className="container max-w-6xl space-y-6">
                {/* Header */}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                        <Link
                            href="/invoices"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" />
                            Back to Invoices
                        </Link>
                        <div className="mt-2 flex flex-wrap items-center gap-2.5">
                            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                                {isAgency
                                    ? "Agency Admin Console"
                                    : isPro
                                      ? "Pro Admin Console"
                                      : "Workspace Admin Console"}
                            </h1>
                            <Badge
                                className={
                                    cancelAtPeriodEnd
                                        ? "bg-amber-600 text-white hover:bg-amber-700"
                                        : "bg-emerald-600 text-white hover:bg-emerald-700"
                                }
                            >
                                <Crown className="mr-1 h-3 w-3" />
                                {cancelAtPeriodEnd
                                    ? `${formatTierLabel(activeTier)} · Cancelling`
                                    : formatTierLabel(activeTier)}
                            </Badge>
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {overview.admin.email} · Strict RBAC Owner (Full billing &amp; settings control)
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                setProModalTab("activate");
                                setProModalOpen(true);
                            }}
                        >
                            <KeyRound className="mr-1.5 h-3.5 w-3.5" />
                            License Key
                        </Button>

                        {cancelAtPeriodEnd && canCancelDbSubscription ? (
                            <Button
                                type="button"
                                variant="brand"
                                size="sm"
                                disabled={resuming}
                                onClick={() => void handleResumeSubscription(ownerUserId)}
                            >
                                {resuming ? (
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                                )}
                                Resume Plan
                            </Button>
                        ) : (
                            <Button
                                type="button"
                                variant={
                                    subscription.subscriptionState === "grace" ||
                                    subscription.subscriptionState === "expired" ||
                                    subscription.subscriptionState === "expiring_soon"
                                        ? "destructive"
                                        : "brand"
                                }
                                size="sm"
                                onClick={() => {
                                    setProModalTab("checkout");
                                    setProModalOpen(true);
                                }}
                            >
                                <Zap className="mr-1.5 h-3.5 w-3.5" />
                                {isPro ? "Renew / Manage Plan" : "Upgrade Plan"}
                            </Button>
                        )}

                        {canCancelDbSubscription && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                data-testid="admin-cancel-subscription"
                                onClick={() => {
                                    setCancelInitialMode(
                                        cancelAtPeriodEnd ||
                                            subscription.isLifetime ||
                                            subscription.isReadOnlyGrace
                                            ? "immediate"
                                            : "period_end"
                                    );
                                    setCancelDialogOpen(true);
                                }}
                                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                            >
                                <XCircle className="mr-1.5 h-3.5 w-3.5" />
                                {cancelAtPeriodEnd ? "End Now" : "Cancel Plan"}
                            </Button>
                        )}
                    </div>
                </div>

                {/* Inline Expiry / Cancellation Notice inside Admin Console */}
                {expiryCopy && (
                    <div
                        className={`rounded-2xl border p-4 text-white ${
                            expiryCopy.severity === "amber"
                                ? "border-amber-500 bg-amber-500 text-slate-950"
                                : "border-[#b81224] bg-[#E23744]"
                        }`}
                    >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <p className="text-sm font-bold">{expiryCopy.headline}</p>
                                <p className="mt-0.5 text-xs opacity-90">{expiryCopy.subtext}</p>
                            </div>
                            {expiryCopy.ctaAction === "resume" ? (
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={resuming}
                                    className="bg-slate-950 text-white hover:bg-slate-800"
                                    onClick={() => void handleResumeSubscription(ownerUserId)}
                                >
                                    {resuming ? (
                                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                                    )}
                                    Resume Plan
                                </Button>
                            ) : (
                                <Button
                                    type="button"
                                    size="sm"
                                    className={
                                        expiryCopy.severity === "amber"
                                            ? "bg-slate-950 text-white hover:bg-slate-800"
                                            : "bg-white text-[#E23744] hover:bg-red-50"
                                    }
                                    onClick={() => {
                                        setProModalTab("checkout");
                                        setProModalOpen(true);
                                    }}
                                >
                                    Recharge Now
                                </Button>
                            )}
                        </div>
                    </div>
                )}

                {/* Subscription Summary Cards */}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-2xl border border-border bg-card p-5">
                        <p className="text-xs font-medium text-muted-foreground">
                            Active Plan
                        </p>
                        <p className="mt-1.5 text-xl font-bold text-foreground">
                            {formatPlanLabel(activePlan)}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                            {subscription.licenseKeyMasked ?? "No license key bound"}
                        </p>
                    </div>

                    <div className="rounded-2xl border border-border bg-card p-5">
                        <p className="text-xs font-medium text-muted-foreground">
                            Subscription Status
                        </p>
                        <p
                            className={`mt-1.5 text-xl font-bold capitalize ${
                                cancelAtPeriodEnd
                                    ? "text-amber-700 dark:text-amber-400"
                                    : "text-foreground"
                            }`}
                        >
                            {cancelAtPeriodEnd
                                ? "Cancelling"
                                : subscription.subscriptionState.replace("_", " ")}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {subscription.isLifetime
                                ? "Lifetime validity"
                                : subscription.expiresAt
                                  ? `${cancelAtPeriodEnd ? "Ends" : "Valid until"} ${formatDateLabel(subscription.expiresAt)}`
                                  : "Free tier — no expiry"}
                        </p>
                    </div>

                    <div className="rounded-2xl border border-border bg-card p-5">
                        <p className="text-xs font-medium text-muted-foreground">
                            {isAgency ? "Team Seats" : "Access Mode"}
                        </p>
                        <p className="mt-1.5 text-xl font-bold text-foreground">
                            {isAgency
                                ? `${team.activeCount + team.invitedCount} / ${team.maxSeats}`
                                : subscription.isReadOnlyGrace
                                  ? "Read-Only Grace"
                                  : "Single Admin"}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {isAgency
                                ? `${team.activeCount} active · ${team.invitedCount} invited`
                                : "Team users inherit read-only settings"}
                        </p>
                    </div>

                    <div className="rounded-2xl border border-border bg-card p-5">
                        <p className="text-xs font-medium text-muted-foreground">
                            Billing Security
                        </p>
                        <p className="mt-1.5 flex items-center gap-1.5 text-xl font-bold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-5 w-5" />
                            RBAC Enforced
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                            Payments locked strictly to Admin
                        </p>
                    </div>
                </div>

                {/* Plan-Isolated Modules (NO noisy Agency clutter on Pro!) */}
                <section className="rounded-2xl border border-border bg-card p-6">
                    <h2 className="text-base font-semibold text-foreground">
                        {isAgency
                            ? "Agency Modules & Controls"
                            : isPro
                              ? "Pro Features Included in Your Plan"
                              : "Free Plan Modules"}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        Showing only the features enabled for your {formatTierLabel(activeTier)} workspace.
                    </p>

                    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-3.5">
                            <Cloud className="mt-0.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            <div>
                                <p className="text-sm font-medium text-foreground">Cloud Sync</p>
                                <p className="text-[11px] text-muted-foreground">
                                    {isPro ? "Enabled across devices" : "Upgrade to Pro"}
                                </p>
                            </div>
                        </div>
                        <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-3.5">
                            <BellRing className="mt-0.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            <div>
                                <p className="text-sm font-medium text-foreground">Auto Reminders</p>
                                <p className="text-[11px] text-muted-foreground">
                                    {isPro ? "WhatsApp & email active" : "Upgrade to Pro"}
                                </p>
                            </div>
                        </div>
                        <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-3.5">
                            <Repeat className="mt-0.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            <div>
                                <p className="text-sm font-medium text-foreground">Recurring Invoices</p>
                                <p className="text-[11px] text-muted-foreground">
                                    {isPro ? "Retainer automation active" : "Upgrade to Pro"}
                                </p>
                            </div>
                        </div>
                        <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-3.5">
                            <ShieldCheck className="mt-0.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            <div>
                                <p className="text-sm font-medium text-foreground">Clean PDFs</p>
                                <p className="text-[11px] text-muted-foreground">
                                    {isPro ? "Watermark removed" : "BillMint Free badge"}
                                </p>
                            </div>
                        </div>

                        {/* Agency-ONLY controls — hidden from Pro Admins for clean separation */}
                        {isAgency && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => setBrandsModalOpen(true)}
                                    className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 text-left transition-colors hover:bg-emerald-500/10"
                                >
                                    <Building2 className="mt-0.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                    <div>
                                        <p className="text-sm font-medium text-foreground">
                                            Multi-Brand Profiles
                                        </p>
                                        <p className="text-[11px] text-muted-foreground">
                                            Manage logos &amp; GSTINs →
                                        </p>
                                    </div>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setTeamModalOpen(true)}
                                    className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 text-left transition-colors hover:bg-emerald-500/10"
                                >
                                    <Users className="mt-0.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                    <div>
                                        <p className="text-sm font-medium text-foreground">
                                            Team Seats &amp; RBAC
                                        </p>
                                        <p className="text-[11px] text-muted-foreground">
                                            Invite &amp; manage roles →
                                        </p>
                                    </div>
                                </button>
                                <Link
                                    href="/invoices"
                                    className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 text-left transition-colors hover:bg-emerald-500/10"
                                >
                                    <Layers className="mt-0.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                    <div>
                                        <p className="text-sm font-medium text-foreground">
                                            Bulk CA Pack
                                        </p>
                                        <p className="text-[11px] text-muted-foreground">
                                            Export across all brands →
                                        </p>
                                    </div>
                                </Link>
                                <button
                                    type="button"
                                    onClick={() => setSupportModalOpen(true)}
                                    className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 text-left transition-colors hover:bg-emerald-500/10"
                                >
                                    <LifeBuoy className="mt-0.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                    <div>
                                        <p className="text-sm font-medium text-foreground">
                                            Priority Support
                                        </p>
                                        <p className="text-[11px] text-muted-foreground">
                                            SLA tickets &amp; priority queue →
                                        </p>
                                    </div>
                                </button>
                            </>
                        )}
                    </div>
                </section>

                {/* Workspace Settings (Admin configures -> Team Users inherit read-only) */}
                <div className="grid gap-6 lg:grid-cols-2">
                    <section className="rounded-2xl border border-border bg-card p-6">
                        <div className="flex items-center gap-2">
                            <Settings className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            <h2 className="text-base font-semibold text-foreground">
                                Workspace Settings
                            </h2>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            Defaults you set here apply automatically to all invited Users.
                        </p>

                        <div className="mt-4 space-y-4">
                            <div className="grid gap-3 sm:grid-cols-2">
                                <div className="space-y-1.5">
                                    <Label htmlFor="ws-name">Workspace Name</Label>
                                    <Input
                                        id="ws-name"
                                        disabled={savingSettings}
                                        value={settingsForm.workspaceName}
                                        onChange={(e) =>
                                            setSettingsForm((prev) => ({
                                                ...prev,
                                                workspaceName: e.target.value,
                                            }))
                                        }
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="ws-prefix">Invoice Prefix</Label>
                                    <Input
                                        id="ws-prefix"
                                        disabled={savingSettings}
                                        value={settingsForm.invoicePrefix}
                                        onChange={(e) =>
                                            setSettingsForm((prev) => ({
                                                ...prev,
                                                invoicePrefix: e.target.value.toUpperCase(),
                                            }))
                                        }
                                    />
                                </div>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-2">
                                <div className="space-y-1.5">
                                    <Label htmlFor="ws-currency">Default Currency</Label>
                                    <Input
                                        id="ws-currency"
                                        disabled={savingSettings}
                                        maxLength={8}
                                        value={settingsForm.defaultCurrency}
                                        onChange={(e) =>
                                            setSettingsForm((prev) => ({
                                                ...prev,
                                                defaultCurrency: e.target.value.toUpperCase(),
                                            }))
                                        }
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="ws-doc-type">Default Document</Label>
                                    <Select
                                        disabled={savingSettings}
                                        value={settingsForm.defaultDocumentType}
                                        onValueChange={(val) =>
                                            setSettingsForm((prev) => ({
                                                ...prev,
                                                defaultDocumentType:
                                                    val === "bill_of_supply"
                                                        ? "bill_of_supply"
                                                        : "tax_invoice",
                                            }))
                                        }
                                    >
                                        <SelectTrigger id="ws-doc-type">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="tax_invoice">
                                                GST Tax Invoice
                                            </SelectItem>
                                            <SelectItem value="bill_of_supply">
                                                Bill of Supply
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="ws-terms">Default Payment Terms</Label>
                                <Input
                                    id="ws-terms"
                                    disabled={savingSettings}
                                    value={settingsForm.defaultPaymentTerms}
                                    onChange={(e) =>
                                        setSettingsForm((prev) => ({
                                            ...prev,
                                            defaultPaymentTerms: e.target.value,
                                        }))
                                    }
                                />
                            </div>

                            <div className="space-y-2.5 border-t border-border pt-3">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <p className="text-xs font-medium text-foreground">
                                            Hide pricing from Team Users
                                        </p>
                                        <p className="text-[11px] text-muted-foreground">
                                            Users never see plan prices or upgrade prompts
                                        </p>
                                    </div>
                                    <Switch
                                        aria-label="Hide pricing from Team Users"
                                        disabled={savingSettings}
                                        checked={settingsForm.hidePricingFromUsers}
                                        onCheckedChange={(checked) =>
                                            setSettingsForm((prev) => ({
                                                ...prev,
                                                hidePricingFromUsers: checked,
                                            }))
                                        }
                                    />
                                </div>

                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <p className="text-xs font-medium text-foreground">
                                            Allow User Exports (CA Pack)
                                        </p>
                                        <p className="text-[11px] text-muted-foreground">
                                            Team members can download PDFs &amp; GST zips
                                        </p>
                                    </div>
                                    <Switch
                                        aria-label="Allow User Exports (CA Pack)"
                                        disabled={savingSettings}
                                        checked={settingsForm.allowUserExports}
                                        onCheckedChange={(checked) =>
                                            setSettingsForm((prev) => ({
                                                ...prev,
                                                allowUserExports: checked,
                                            }))
                                        }
                                    />
                                </div>
                            </div>

                            <Button
                                type="button"
                                variant="brand"
                                size="sm"
                                disabled={savingSettings}
                                onClick={() => void handleSaveSettings()}
                                className="w-full sm:w-auto"
                            >
                                {savingSettings ? (
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <Save className="mr-1.5 h-3.5 w-3.5" />
                                )}
                                Save Workspace Settings
                            </Button>
                        </div>
                    </section>

                    {/* Billing History & Security Audit Logs */}
                    <div className="space-y-6">
                        <section className="rounded-2xl border border-border bg-card p-6">
                            <div className="flex items-center gap-2">
                                <CreditCard className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                <h2 className="text-base font-semibold text-foreground">
                                    Recent Billing Orders
                                </h2>
                            </div>
                            {orders.length === 0 ? (
                                <p className="mt-3 text-xs text-muted-foreground">
                                    No Razorpay payment orders recorded yet.
                                </p>
                            ) : (
                                <div className="mt-3 divide-y divide-border text-xs">
                                    {orders.slice(0, 5).map((ord) => (
                                        <div
                                            key={ord.id}
                                            className="flex items-center justify-between gap-2 py-2.5"
                                        >
                                            <div>
                                                <p className="font-medium text-foreground">
                                                    {formatPlanLabel(ord.plan)}
                                                </p>
                                                <p className="text-[11px] text-muted-foreground">
                                                    {ord.receipt} · {formatDateLabel(ord.createdAt)}
                                                </p>
                                            </div>
                                            <div className="text-right">
                                                <p className="font-semibold tabular-nums text-foreground">
                                                    {formatInrFromPaise(ord.amountPaise)}
                                                </p>
                                                <span className="capitalize text-[11px] text-muted-foreground">
                                                    {ord.status}
                                                </span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </section>

                        <section className="rounded-2xl border border-border bg-card p-6">
                            <div className="flex items-center gap-2">
                                <Activity className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                <h2 className="text-base font-semibold text-foreground">
                                    Security &amp; RBAC Audit Log
                                </h2>
                            </div>
                            {auditLogs.length === 0 ? (
                                <p className="mt-3 text-xs text-muted-foreground">
                                    No audit events recorded yet. Events populate after
                                    migration <code>0011_saas_rbac_audit_and_grace.sql</code> is applied.
                                </p>
                            ) : (
                                <div className="mt-3 max-h-56 space-y-2 overflow-y-auto pr-1 text-xs">
                                    {auditLogs.slice(0, 12).map((log) => (
                                        <div
                                            key={log.id}
                                            className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2"
                                        >
                                            <div className="min-w-0">
                                                <p className="truncate font-mono text-[11px] font-medium text-foreground">
                                                    {log.action}
                                                </p>
                                                <p className="text-[10px] text-muted-foreground">
                                                    role: {log.actorRole} · {formatDateLabel(log.createdAt)}
                                                </p>
                                            </div>
                                            <span
                                                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                                    log.status === "denied"
                                                        ? "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                                                        : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                                                }`}
                                            >
                                                {log.status}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </section>
                    </div>
                </div>
            </div>

            <ProModal
                open={proModalOpen}
                onOpenChange={(open) => {
                    setProModalOpen(open);
                    if (!open) {
                        void refreshEntitlement().then(() => loadOverview());
                    }
                }}
                defaultPlan={
                    activePlan === "agency"
                        ? "agency"
                        : activePlan === "pro_monthly"
                          ? "pro_monthly"
                          : "pro_yearly"
                }
                defaultTab={proModalTab}
            />

            {canCancelDbSubscription && (
                <CancelSubscriptionDialog
                    key={ownerUserId ?? "none"}
                    open={cancelDialogOpen}
                    onOpenChange={setCancelDialogOpen}
                    plan={activePlan}
                    tier={activeTier}
                    expiresAt={subscription.expiresAt}
                    isLifetime={subscription.isLifetime}
                    isReadOnlyGrace={subscription.isReadOnlyGrace}
                    cancelAtPeriodEnd={cancelAtPeriodEnd}
                    expectedUserId={ownerUserId}
                    initialMode={cancelInitialMode}
                    onCompleted={() => {
                        void loadOverview();
                    }}
                />
            )}

            {isAgency && ownerUserId && (
                <>
                    <TeamModal
                        open={teamModalOpen}
                        onOpenChange={setTeamModalOpen}
                        expectedUserId={ownerUserId}
                    />
                    <BrandsModal
                        open={brandsModalOpen}
                        onOpenChange={setBrandsModalOpen}
                        expectedUserId={ownerUserId}
                    />
                    <SupportModal
                        open={supportModalOpen}
                        onOpenChange={setSupportModalOpen}
                        expectedUserId={ownerUserId}
                    />
                </>
            )}
        </main>
    );
}

export default function AdminDashboardClient() {
    return (
        <ErrorBoundary
            title="Admin Console hit an unexpected error"
            description="Your workspace data, invoices, and subscription are safe. Retry or reload the page."
        >
            <AdminDashboardInner />
        </ErrorBoundary>
    );
}
