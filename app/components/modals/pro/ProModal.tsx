"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
    AlertCircle,
    CheckCircle2,
    CreditCard,
    KeyRound,
    Loader2,
    LogOut,
    RefreshCw,
    ShieldCheck,
    XCircle,
} from "lucide-react";

// Auth
import { signIn, signOut, useSession } from "@/lib/auth-client";

// Pricing & Razorpay
import {
    formatInrFromPaise,
    resolvePlanOffer,
    type BillingCycle,
    type CheckoutPlanId,
} from "@/lib/pricing";
import {
    clearOrderIdempotencyKey,
    getOrCreateOrderIdempotencyKey,
    loadRazorpayCheckout,
    rotateOrderIdempotencyKey,
} from "@/lib/razorpayClient";

// ShadCn
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/ui/use-toast";

// Store
import {
    ProPlanId,
    PlanTier,
    activateLicenseKey,
    clearProLicense,
    formatPlanLabel,
    formatTierLabel,
    hasTierAccess,
    isProActive,
    readProState,
    resolvePlanTier,
    saveWaitlistEntry,
    syncEntitlementFromServer,
} from "@/lib/proStore";

const FEATURE_OPTIONS = [
    "Auto WhatsApp Reminders",
    "Cloud Sync",
    "Monthly CA Zip Pack",
    "Remove PDF Watermark",
    "Agency Multi-Brand",
] as const;

function GoogleMark() {
    return (
        <svg
            aria-hidden="true"
            className="h-4 w-4 shrink-0"
            viewBox="0 0 24 24"
        >
            <path
                fill="#4285F4"
                d="M23.49 12.27c0-.82-.07-1.6-.21-2.36H12v4.47h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.72Z"
            />
            <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
            />
            <path
                fill="#FBBC05"
                d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1Z"
            />
            <path
                fill="#EA4335"
                d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1c.95-2.84 3.6-4.95 6.72-4.95Z"
            />
        </svg>
    );
}

type ProModalTab = "checkout" | "waitlist" | "activate";

type CheckoutPhase =
    | "idle"
    | "creating_order"
    | "awaiting_checkout"
    | "verifying"
    | "paid"
    | "cancelled"
    | "failed";

type OrderSummary = {
    id: string;
    razorpayOrderId: string | null;
    razorpayPaymentId: string | null;
    plan: CheckoutPlanId;
    billingCycle: BillingCycle;
    amountPaise: number;
    currency: "INR";
    status: "creating" | "created" | "paid" | "failed" | "refunded";
    licenseKeyMasked: string | null;
    createdAt: string;
};

type CreateOrderApiResponse = {
    ok?: boolean;
    replayed?: boolean;
    error?: string;
    order?: OrderSummary;
    checkout?: {
        keyId: string;
        mode: "test" | "live";
        amountPaise: number;
        currency: "INR";
        razorpayOrderId: string;
        planLabel: string;
        description: string;
        prefill?: {
            name?: string;
            email?: string;
        };
    };
};

type VerifyPaymentApiResponse = {
    ok?: boolean;
    alreadyFulfilled?: boolean;
    status?: string;
    plan?: ProPlanId;
    tier?: PlanTier;
    licenseKeyMasked?: string | null;
    expiresAt?: string | null;
    boundEmail?: string | null;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    error?: string;
};

export type ProModalProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    defaultPlan?: ProPlanId;
    defaultBillingCycle?: BillingCycle;
    defaultFeature?: string;
    defaultTab?: ProModalTab;
};

function toCheckoutPlan(plan: ProPlanId): CheckoutPlanId {
    return plan === "free" ? "pro_yearly" : plan;
}

export default function ProModal({
    open,
    onOpenChange,
    defaultPlan = "pro_yearly",
    defaultBillingCycle,
    defaultFeature = FEATURE_OPTIONS[0],
    defaultTab = "waitlist",
}: ProModalProps) {
    const { data: session } = useSession();
    const [googleLoading, setGoogleLoading] = useState(false);

    const [tab, setTab] = useState<ProModalTab>(defaultTab);
    const [email, setEmail] = useState("");
    const [feature, setFeature] = useState(defaultFeature);
    const [submitting, setSubmitting] = useState(false);
    const [waitlistDone, setWaitlistDone] = useState(false);

    const [licenseKey, setLicenseKey] = useState("");
    const [activating, setActivating] = useState(false);
    const [proActive, setProActive] = useState(false);
    const [activePlan, setActivePlan] = useState<ProPlanId>("free");
    const [activeTier, setActiveTier] = useState<PlanTier>("free");
    const [activeKey, setActiveKey] = useState<string | undefined>(undefined);
    const [boundEmail, setBoundEmail] = useState<string | null>(null);
    const [keyError, setKeyError] = useState<string | null>(null);

    // Checkout state machine
    const [checkoutPhase, setCheckoutPhase] = useState<CheckoutPhase>("idle");
    const [checkoutError, setCheckoutError] = useState<string | null>(null);
    const [checkoutMode, setCheckoutMode] = useState<"test" | "live" | null>(null);
    const [paidSummary, setPaidSummary] = useState<{
        plan: ProPlanId;
        tier: PlanTier;
        licenseKeyMasked: string | null;
        razorpayPaymentId: string | null;
        expiresAt: string | null;
    } | null>(null);
    const [recentOrders, setRecentOrders] = useState<OrderSummary[]>([]);
    const [loadingOrders, setLoadingOrders] = useState(false);
    const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
    const [reconcilingStatus, setReconcilingStatus] = useState(false);
    const inFlightPayRef = useRef(false);
    const reconcilingRef = useRef(false);
    const activeUserIdRef = useRef<string | null>(null);

    const checkoutPlan = toCheckoutPlan(defaultPlan);
    const offer = resolvePlanOffer(checkoutPlan, defaultBillingCycle ?? null);
    const currentUserId = session?.user?.id ?? null;

    useEffect(() => {
        if (activeUserIdRef.current !== currentUserId) {
            activeUserIdRef.current = currentUserId;
            setRecentOrders([]);
            setPaidSummary(null);
            setActiveOrderId(null);
            setCheckoutPhase("idle");
            setCheckoutError(null);
        }
    }, [currentUserId]);

    useEffect(() => {
        setEmail(session?.user?.email ?? "");
    }, [session?.user?.email]);

    const loadRecentOrders = useCallback(async () => {
        if (!currentUserId) return;
        const capturedUserId = currentUserId;
        setLoadingOrders(true);
        try {
            const res = await fetch("/api/payments/orders", {
                method: "GET",
                cache: "no-store",
            });
            if (!res.ok || activeUserIdRef.current !== capturedUserId) return;
            const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                orders?: OrderSummary[];
            };
            if (activeUserIdRef.current === capturedUserId && data.ok && Array.isArray(data.orders)) {
                setRecentOrders(data.orders.slice(0, 3));
            }
        } catch {
            // non-fatal
        } finally {
            setLoadingOrders(false);
        }
    }, [currentUserId]);

    const handleGoogleSignIn = async () => {
        setGoogleLoading(true);
        try {
            const callback = new URL(window.location.href);
            const intent =
                defaultTab === "activate"
                    ? "activate"
                    : defaultTab === "checkout"
                      ? `checkout:${checkoutPlan}:${offer.billingCycle}`
                      : defaultPlan;
            callback.searchParams.set("billmintPro", intent);
            const { error } = await signIn.social({
                provider: "google",
                callbackURL: callback.href,
            });
            if (error) throw error;
        } catch {
            toast({
                variant: "destructive",
                title: "Could not start Google sign-in",
                description: "Please try again in a moment.",
            });
            setGoogleLoading(false);
        }
    };

    const handleSignOut = async () => {
        await signOut();
        setEmail("");
        setRecentOrders([]);
        const synced = await syncEntitlementFromServer().catch(() => ({
            plan: "free" as ProPlanId,
            tier: "free" as PlanTier,
        }));
        const nextTier = synced.tier ?? resolvePlanTier(synced.plan);
        setProActive(hasTierAccess(nextTier, "pro"));
        setActivePlan(synced.plan);
        setActiveTier(nextTier);
        setActiveKey("licenseKey" in synced ? synced.licenseKey : undefined);
        setBoundEmail("boundEmail" in synced ? synced.boundEmail ?? null : null);
        toast({
            title: "Signed out",
        });
    };

    useEffect(() => {
        if (!open) return;
        setGoogleLoading(false);
        setTab(defaultTab);
        setFeature(defaultFeature);
        setKeyError(null);
        setWaitlistDone(false);
        setCheckoutPhase("idle");
        setCheckoutError(null);
        setPaidSummary(null);

        let cancelled = false;
        (async () => {
            const [active, localState] = await Promise.all([
                isProActive().catch(() => false),
                readProState().catch(() => ({ plan: "free" as ProPlanId, tier: "free" as PlanTier })),
            ]);
            if (cancelled) return;
            const localTier = ("tier" in localState && localState.tier) ? localState.tier : resolvePlanTier(localState.plan);
            setProActive(active);
            setActivePlan(localState.plan);
            setActiveTier(localTier);
            setActiveKey("licenseKey" in localState ? localState.licenseKey : undefined);
            setBoundEmail("boundEmail" in localState ? localState.boundEmail ?? null : null);
            if ("waitlistEmail" in localState && localState.waitlistEmail) {
                const savedEmail = localState.waitlistEmail;
                setEmail((prev) => prev || savedEmail);
            }

            const synced = await syncEntitlementFromServer().catch(() => localState);
            if (cancelled) return;
            const syncedTier = ("tier" in synced && synced.tier) ? synced.tier : resolvePlanTier(synced.plan);
            setProActive(hasTierAccess(syncedTier, "pro"));
            setActivePlan(synced.plan);
            setActiveTier(syncedTier);
            setActiveKey(
                "licenseKey" in synced
                    ? synced.licenseKey ?? ("licenseKeyMasked" in synced ? synced.licenseKeyMasked ?? undefined : undefined)
                    : undefined
            );
            setBoundEmail("boundEmail" in synced ? synced.boundEmail ?? null : null);
        })();

        return () => {
            cancelled = true;
        };
    }, [open, defaultTab, defaultFeature]);

    useEffect(() => {
        if (open && tab === "checkout" && currentUserId) {
            void loadRecentOrders();
        }
    }, [open, tab, currentUserId, loadRecentOrders]);

    const applyPaidEntitlement = async (data: VerifyPaymentApiResponse, expectedUserId?: string) => {
        if (expectedUserId && activeUserIdRef.current !== expectedUserId) return;
        const synced = await syncEntitlementFromServer().catch(() => null);
        if (expectedUserId && activeUserIdRef.current !== expectedUserId) return;
        const nextPlan = data.plan ?? synced?.plan ?? checkoutPlan;
        const nextTier = data.tier ?? synced?.tier ?? resolvePlanTier(nextPlan);
        const masked = data.licenseKeyMasked ?? synced?.licenseKeyMasked ?? null;
        setProActive(hasTierAccess(nextTier, "pro"));
        setActivePlan(nextPlan);
        setActiveTier(nextTier);
        setActiveKey(masked ?? undefined);
        setBoundEmail(data.boundEmail ?? synced?.boundEmail ?? session?.user?.email ?? null);
        setPaidSummary({
            plan: nextPlan,
            tier: nextTier,
            licenseKeyMasked: masked,
            razorpayPaymentId: data.razorpayPaymentId ?? null,
            expiresAt: data.expiresAt ?? null,
        });
        setCheckoutPhase("paid");
        if (currentUserId) {
            clearOrderIdempotencyKey(currentUserId, checkoutPlan, offer.billingCycle);
        }
        void loadRecentOrders();
        toast({
            title: `BillMint ${formatTierLabel(nextTier)} activated!`,
            description: `Your ${formatPlanLabel(nextPlan)} plan is now active across devices.`,
        });
    };

    const reconcileAfterDismiss = async (orderId: string, expectedUserId?: string) => {
        try {
            const res = await fetch(
                `/api/payments/orders/${encodeURIComponent(orderId)}?reconcile=1`,
                { method: "GET", cache: "no-store" }
            );
            if (!res.ok || (expectedUserId && activeUserIdRef.current !== expectedUserId)) return false;
            const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                order?: OrderSummary;
            };
            if (expectedUserId && activeUserIdRef.current !== expectedUserId) return false;
            if (data.ok && data.order?.status === "paid") {
                await applyPaidEntitlement(
                    {
                        ok: true,
                        status: "paid",
                        plan: data.order.plan,
                        tier: resolvePlanTier(data.order.plan),
                        licenseKeyMasked: data.order.licenseKeyMasked,
                        razorpayOrderId: data.order.razorpayOrderId ?? undefined,
                        razorpayPaymentId: data.order.razorpayPaymentId ?? undefined,
                    },
                    expectedUserId
                );
                return true;
            }
        } catch {
            // silent fallback to cancelled state
        }
        return false;
    };

    const handleStartCheckout = async (forceFreshKey = false) => {
        if (!currentUserId || inFlightPayRef.current || reconcilingRef.current) return;
        inFlightPayRef.current = true;
        setCheckoutError(null);
        setCheckoutPhase("creating_order");

        const idempotencyKey = forceFreshKey
            ? rotateOrderIdempotencyKey(currentUserId, checkoutPlan, offer.billingCycle)
            : getOrCreateOrderIdempotencyKey(currentUserId, checkoutPlan, offer.billingCycle);

        try {
            const [orderRes, RazorpayCtor] = await Promise.all([
                fetch("/api/payments/create-order", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Idempotency-Key": idempotencyKey,
                        "x-billmint-user-id": currentUserId,
                    },
                    body: JSON.stringify({
                        plan: checkoutPlan,
                        billingCycle: offer.billingCycle,
                    }),
                }),
                loadRazorpayCheckout(),
            ]);

            const orderJson = (await orderRes.json().catch(() => ({}))) as CreateOrderApiResponse;
            if (!orderRes.ok || !orderJson.ok || !orderJson.checkout || !orderJson.order) {
                if (activeUserIdRef.current !== currentUserId) return;
                if (orderRes.status === 409 && /already been paid/i.test(orderJson.error ?? "")) {
                    await syncEntitlementFromServer();
                    void loadRecentOrders();
                }
                if (orderRes.status === 409 && /previous attempt.*failed/i.test(orderJson.error ?? "")) {
                    rotateOrderIdempotencyKey(currentUserId, checkoutPlan, offer.billingCycle);
                }
                setCheckoutError(
                    orderJson.error ?? "Could not start payment checkout right now."
                );
                setCheckoutPhase("failed");
                return;
            }

            if (activeUserIdRef.current !== currentUserId) return;
            const { checkout, order } = orderJson;
            setActiveOrderId(order.id);
            setCheckoutMode(checkout.mode);
            setCheckoutPhase("awaiting_checkout");

            let handlerSettled = false;

            const rzp = new RazorpayCtor({
                key: checkout.keyId,
                amount: checkout.amountPaise,
                currency: checkout.currency,
                name: "BillMint",
                description: checkout.planLabel,
                order_id: checkout.razorpayOrderId,
                prefill: {
                    name: checkout.prefill?.name ?? session?.user?.name ?? "",
                    email: checkout.prefill?.email ?? session?.user?.email ?? "",
                },
                notes: {
                    plan: checkoutPlan,
                    billingCycle: offer.billingCycle,
                    billmintOrderId: order.id,
                },
                theme: {
                    color: "#047857",
                },
                modal: {
                    confirm_close: true,
                    ondismiss: () => {
                        if (handlerSettled) return;
                        void (async () => {
                            const paid = await reconcileAfterDismiss(order.id, currentUserId);
                            if (!paid && activeUserIdRef.current === currentUserId) {
                                setCheckoutPhase("cancelled");
                                setCheckoutError(null);
                            }
                        })();
                    },
                },
                handler: (paymentResp) => {
                    handlerSettled = true;
                    if (activeUserIdRef.current !== currentUserId) return;
                    setCheckoutPhase("verifying");
                    void (async () => {
                        try {
                            const verifyRes = await fetch("/api/payments/verify", {
                                method: "POST",
                                headers: {
                                    "Content-Type": "application/json",
                                    "Idempotency-Key": `verify:${paymentResp.razorpay_order_id}:${paymentResp.razorpay_payment_id}`,
                                    "x-billmint-user-id": currentUserId,
                                },
                                body: JSON.stringify(paymentResp),
                            });
                            const verifyJson = (await verifyRes
                                .json()
                                .catch(() => ({}))) as VerifyPaymentApiResponse;

                            if (!verifyRes.ok || !verifyJson.ok) {
                                if (activeUserIdRef.current !== currentUserId) return;
                                setCheckoutError(
                                    verifyJson.error ??
                                        "Payment was received but verification is pending. Please click Retry Status."
                                );
                                setCheckoutPhase("failed");
                                return;
                            }

                            await applyPaidEntitlement(verifyJson, currentUserId);
                        } catch {
                            if (activeUserIdRef.current !== currentUserId) return;
                            setCheckoutError(
                                "Network error while verifying payment. Please reopen to confirm status before paying again."
                            );
                            setCheckoutPhase("failed");
                        }
                    })();
                },
            });

            rzp.on("payment.failed", (failure) => {
                handlerSettled = true;
                rotateOrderIdempotencyKey(currentUserId, checkoutPlan, offer.billingCycle);
                if (activeUserIdRef.current !== currentUserId) return;
                const msg =
                    failure.error?.description ??
                    "Payment failed at your bank or UPI app. No amount was captured.";
                setCheckoutError(msg);
                setCheckoutPhase("failed");
                void loadRecentOrders();
            });

            rzp.open();
        } catch (err) {
            if (activeUserIdRef.current !== currentUserId) return;
            setCheckoutError(
                err instanceof Error
                    ? err.message
                    : "Unable to launch Razorpay Checkout right now."
            );
            setCheckoutPhase("failed");
        } finally {
            inFlightPayRef.current = false;
        }
    };

    const handleWaitlistSubmit = async (e: FormEvent) => {
        e.preventDefault();
        const trimmed = email.trim();
        if (!trimmed || !trimmed.includes("@")) {
            toast({
                variant: "destructive",
                title: "Enter a valid email",
                description: "Please provide your email address to join early access.",
            });
            return;
        }

        setSubmitting(true);
        try {
            await saveWaitlistEntry(trimmed, defaultPlan, feature);
            const res = await fetch("/api/waitlist", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    email: trimmed,
                    plan: defaultPlan,
                    feature,
                }),
            });

            if (res.status === 429) {
                const json = (await res.json().catch(() => ({}))) as { error?: string };
                throw new Error(json.error ?? "Too many submissions. Please try again later.");
            }
            if (!res.ok) {
                throw new Error("Waitlist request failed");
            }

            setWaitlistDone(true);
            toast({
                title: "You're on the BillMint Pro waitlist",
                description: `We'll email ${trimmed} when early access opens.`,
            });
        } catch (err) {
            toast({
                variant: "destructive",
                title: "Could not join waitlist right now",
                description:
                    err instanceof Error && err.message !== "Waitlist request failed"
                        ? err.message
                        : "Your interest was saved locally. Please try again shortly.",
            });
        } finally {
            setSubmitting(false);
        }
    };

    const handleActivate = async (e: FormEvent) => {
        e.preventDefault();
        setKeyError(null);
        setActivating(true);
        try {
            const result = await activateLicenseKey(licenseKey);
            if (!result.ok) {
                setKeyError(
                    result.error ??
                        "Invalid key format. Use BM-PRO-XXXX-XXXX or BM-AGY-XXXX-XXXX."
                );
                return;
            }
            const nextPlan = result.state?.plan ?? "founding_lifetime";
            const nextTier = result.state?.tier ?? resolvePlanTier(nextPlan);
            setProActive(true);
            setActivePlan(nextPlan);
            setActiveTier(nextTier);
            setActiveKey(result.state?.licenseKey);
            setBoundEmail(result.state?.boundEmail ?? session?.user?.email ?? null);
            setLicenseKey("");
            toast({
                title: `BillMint ${formatTierLabel(nextTier)} activated`,
                description:
                    nextTier === "agency"
                        ? "Agency tier unlocked and linked to your BillMint account."
                        : "Pro tier unlocked — PDF watermark removed in live preview and downloads.",
            });
        } finally {
            setActivating(false);
        }
    };

    const handleDeactivate = async () => {
        await clearProLicense();
        setProActive(false);
        setActivePlan("free");
        setActiveTier("free");
        setActiveKey(undefined);
        setBoundEmail(null);
        toast({
            title: "License cleared on this device",
            description: "Switched back to the Free local-first plan.",
        });
    };

    const modalTitle =
        tab === "checkout"
            ? `Upgrade to ${offer.label.replace(/^BillMint /, "")}`
            : tab === "waitlist"
              ? "Join Early Access Waitlist"
              : "Activate Pro or Agency Key";

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[460px] border-border bg-card text-foreground">
                {!session?.user ? (
                    <div className="py-2">
                        <DialogHeader className="text-center sm:text-center">
                            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                                BillMint Pro
                            </p>
                            <DialogTitle className="text-xl font-semibold tracking-tight">
                                Sign in to continue
                            </DialogTitle>
                        </DialogHeader>

                        <link rel="preconnect" href="https://accounts.google.com" />
                        <div className="mt-6">
                            <Button
                                type="button"
                                variant="outline"
                                disabled={googleLoading}
                                onClick={handleGoogleSignIn}
                                className="h-11 w-full gap-2.5 border-border bg-background text-sm font-medium text-foreground hover:bg-muted"
                            >
                                {googleLoading ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <GoogleMark />
                                )}
                                {googleLoading ? "Opening Google…" : "Continue with Google"}
                            </Button>
                        </div>
                    </div>
                ) : (
                    <>
                        <DialogHeader>
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                                    BillMint Pro
                                </p>
                                <button
                                    type="button"
                                    onClick={handleSignOut}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                                >
                                    <LogOut className="h-3.5 w-3.5" />
                                    Sign out
                                </button>
                            </div>
                            <DialogTitle className="text-xl font-semibold tracking-tight">
                                {modalTitle}
                            </DialogTitle>
                            <DialogDescription className="text-sm text-muted-foreground">
                                Signed in as{" "}
                                <span className="font-medium text-foreground">
                                    {session.user.email}
                                </span>
                            </DialogDescription>
                        </DialogHeader>

                        {/* Tab switcher */}
                        <div className="grid grid-cols-3 rounded-xl bg-muted p-1 text-xs font-medium sm:text-sm">
                            <button
                                type="button"
                                onClick={() => setTab("checkout")}
                                className={`rounded-lg px-2 py-2 transition-colors ${
                                    tab === "checkout"
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                Pay Online
                            </button>
                            <button
                                type="button"
                                onClick={() => setTab("waitlist")}
                                className={`rounded-lg px-2 py-2 transition-colors ${
                                    tab === "waitlist"
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                Early Access
                            </button>
                            <button
                                type="button"
                                onClick={() => setTab("activate")}
                                className={`rounded-lg px-2 py-2 transition-colors ${
                                    tab === "activate"
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                License Key
                            </button>
                        </div>

                        {tab === "checkout" ? (
                            <div className="space-y-4">
                                {checkoutPhase === "paid" && paidSummary ? (
                                    <div className="rounded-xl border border-emerald-200 bg-accent p-5 text-center dark:border-emerald-900">
                                        <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-700 dark:text-emerald-400" />
                                        <p className="mt-2 text-base font-semibold text-foreground">
                                            Payment verified — {formatTierLabel(paidSummary.tier)} Active
                                        </p>
                                        <p className="mt-1 text-xs text-muted-foreground">
                                            {formatPlanLabel(paidSummary.plan)}
                                            {paidSummary.licenseKeyMasked
                                                ? ` • Key ${paidSummary.licenseKeyMasked}`
                                                : ""}
                                        </p>
                                        {paidSummary.razorpayPaymentId && (
                                            <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                                                Ref: {paidSummary.razorpayPaymentId}
                                            </p>
                                        )}
                                        {paidSummary.expiresAt && (
                                            <p className="mt-1 text-xs text-muted-foreground">
                                                Valid until{" "}
                                                {new Date(paidSummary.expiresAt).toLocaleDateString("en-IN", {
                                                    day: "numeric",
                                                    month: "short",
                                                    year: "numeric",
                                                })}
                                            </p>
                                        )}
                                        <Button
                                            type="button"
                                            variant="brand"
                                            className="mt-4 w-full"
                                            onClick={() => onOpenChange(false)}
                                        >
                                            Start Using {formatTierLabel(paidSummary.tier)}
                                        </Button>
                                    </div>
                                ) : (
                                    <>
                                        <div className="rounded-xl border border-border bg-muted/40 p-4">
                                            <div className="flex items-start justify-between gap-3">
                                                <div>
                                                    <p className="text-sm font-semibold text-foreground">
                                                        {offer.label}
                                                    </p>
                                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                                        {offer.description}
                                                    </p>
                                                </div>
                                                <div className="shrink-0 text-right">
                                                    <p className="text-lg font-bold tabular-nums text-foreground">
                                                        {offer.displayPrice}
                                                    </p>
                                                    <p className="text-[11px] text-muted-foreground">
                                                        {offer.displaySuffix.trim()}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-[11px] text-muted-foreground">
                                                <span className="inline-flex items-center gap-1">
                                                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                                    Secured by Razorpay • UPI, Cards, Netbanking
                                                </span>
                                                {checkoutMode === "test" && (
                                                    <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                                        Test Mode
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        {checkoutPhase === "cancelled" && (
                                            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                                                Checkout closed before completion. You can safely retry without creating a duplicate order.
                                            </div>
                                        )}

                                        {checkoutPhase === "failed" && checkoutError && (
                                            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                                                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                                                <span>{checkoutError}</span>
                                            </div>
                                        )}

                                        <div className="flex flex-col gap-2">
                                            <Button
                                                type="button"
                                                variant="brand"
                                                disabled={
                                                    reconcilingStatus ||
                                                    checkoutPhase === "creating_order" ||
                                                    checkoutPhase === "awaiting_checkout" ||
                                                    checkoutPhase === "verifying"
                                                }
                                                onClick={() => void handleStartCheckout(false)}
                                                className="w-full"
                                            >
                                                {checkoutPhase === "creating_order" ? (
                                                    <>
                                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                                        Preparing secure order…
                                                    </>
                                                ) : checkoutPhase === "awaiting_checkout" ? (
                                                    <>
                                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                                        Waiting for Razorpay…
                                                    </>
                                                ) : checkoutPhase === "verifying" ? (
                                                    <>
                                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                                        Verifying payment…
                                                    </>
                                                ) : (
                                                    <>
                                                        <CreditCard className="mr-2 h-4 w-4" />
                                                        Pay {offer.displayPrice} Securely
                                                    </>
                                                )}
                                            </Button>

                                            {checkoutPhase === "failed" && activeOrderId && (
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={reconcilingStatus}
                                                    onClick={() => {
                                                        if (reconcilingRef.current || inFlightPayRef.current) return;
                                                        const reqUserId = currentUserId;
                                                        reconcilingRef.current = true;
                                                        setReconcilingStatus(true);
                                                        void reconcileAfterDismiss(
                                                            activeOrderId,
                                                            reqUserId ?? undefined
                                                        )
                                                            .then((paid) => {
                                                                if (!paid && activeUserIdRef.current === reqUserId) {
                                                                    setCheckoutError(
                                                                        "Payment is not confirmed as paid yet. You can retry checkout or start fresh."
                                                                    );
                                                                }
                                                            })
                                                            .finally(() => {
                                                                reconcilingRef.current = false;
                                                                setReconcilingStatus(false);
                                                            });
                                                    }}
                                                    className="w-full"
                                                >
                                                    <RefreshCw
                                                        className={`mr-1.5 h-3.5 w-3.5 ${reconcilingStatus ? "animate-spin" : ""}`}
                                                    />
                                                    Retry Status
                                                </Button>
                                            )}

                                            {checkoutPhase === "failed" && (
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={reconcilingStatus}
                                                    onClick={() => void handleStartCheckout(true)}
                                                    className="w-full"
                                                >
                                                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                                    Start Fresh Payment Attempt
                                                </Button>
                                            )}
                                        </div>

                                        {!loadingOrders && recentOrders.length > 0 && (
                                            <div className="border-t border-border pt-3">
                                                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                                    Recent Orders
                                                </p>
                                                <div className="space-y-1.5">
                                                    {recentOrders.map((ord) => (
                                                        <div
                                                            key={ord.id}
                                                            className="flex items-center justify-between rounded-lg border border-border px-2.5 py-1.5 text-xs"
                                                        >
                                                            <div className="min-w-0 truncate">
                                                                <span className="font-medium text-foreground">
                                                                    {formatPlanLabel(ord.plan)}
                                                                </span>
                                                                <span className="ml-1.5 text-muted-foreground">
                                                                    {formatInrFromPaise(ord.amountPaise)}
                                                                </span>
                                                            </div>
                                                            <span
                                                                className={`ml-2 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                                                    ord.status === "paid"
                                                                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                                                        : ord.status === "refunded"
                                                                          ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                                                          : ord.status === "failed"
                                                                            ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                                                                            : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                                                }`}
                                                            >
                                                                {ord.status}
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        ) : tab === "waitlist" ? (
                            waitlistDone ? (
                                <div className="rounded-xl border border-emerald-200 bg-accent p-5 text-center dark:border-emerald-900">
                                    <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-700 dark:text-emerald-400" />
                                    <p className="mt-2 font-semibold text-foreground">
                                        You&apos;re on the list
                                    </p>
                                    <p className="mt-1 text-sm text-muted-foreground">
                                        Selected plan:{" "}
                                        <span className="font-medium text-foreground">
                                            {defaultPlan.replaceAll("_", " ")}
                                        </span>
                                        {feature ? ` • Interested in ${feature}` : ""}
                                    </p>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="mt-4"
                                        onClick={() => onOpenChange(false)}
                                    >
                                        Done
                                    </Button>
                                </div>
                            ) : (
                                <form onSubmit={handleWaitlistSubmit} className="space-y-4">
                                    <div className="space-y-1.5">
                                        <label
                                            htmlFor="billmint-waitlist-email"
                                            className="text-sm font-medium text-foreground"
                                        >
                                            Work email
                                        </label>
                                        <Input
                                            id="billmint-waitlist-email"
                                            type="email"
                                            required
                                            placeholder="you@studio.in"
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                        />
                                    </div>

                                    <div className="space-y-1.5">
                                        <label
                                            htmlFor="billmint-waitlist-feature"
                                            className="text-sm font-medium text-foreground"
                                        >
                                            Most wanted Pro feature{" "}
                                            <span className="text-muted-foreground font-normal">
                                                (optional)
                                            </span>
                                        </label>
                                        <Select
                                            value={feature}
                                            onValueChange={(value) =>
                                                setFeature(
                                                    value as (typeof FEATURE_OPTIONS)[number]
                                                )
                                            }
                                        >
                                            <SelectTrigger
                                                id="billmint-waitlist-feature"
                                                className="h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background transition-colors hover:border-slate-400 focus:ring-2 focus:ring-emerald-500/40 dark:hover:border-slate-600"
                                            >
                                                <SelectValue placeholder="Select a feature" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {FEATURE_OPTIONS.map((opt) => (
                                                    <SelectItem key={opt} value={opt}>
                                                        {opt}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>

                                    <Button
                                        type="submit"
                                        variant="brand"
                                        disabled={submitting}
                                        className="w-full"
                                    >
                                        {submitting ? (
                                            <>
                                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                                Saving…
                                            </>
                                        ) : (
                                            "Request Early Access"
                                        )}
                                    </Button>
                                </form>
                            )
                        ) : (
                            <div className="space-y-4">
                                {proActive && (
                                    <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-accent p-3.5 dark:border-emerald-900">
                                        <div className="flex items-center gap-2.5">
                                            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                                            <div className="text-sm">
                                                <p className="font-semibold text-foreground">
                                                    {formatTierLabel(activeTier)} Active ({formatPlanLabel(activePlan)})
                                                </p>
                                                {activeKey && (
                                                    <p className="font-mono text-xs text-muted-foreground">
                                                        {activeKey}
                                                    </p>
                                                )}
                                                {boundEmail && (
                                                    <p className="text-xs text-muted-foreground">
                                                        Linked to {boundEmail} • Cloud Sync enabled
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={handleDeactivate}
                                            className="text-destructive hover:text-destructive"
                                        >
                                            <XCircle className="mr-1 h-4 w-4" />
                                            Clear
                                        </Button>
                                    </div>
                                )}

                                <form onSubmit={handleActivate} className="space-y-4">
                                    <div className="space-y-1.5">
                                        <label
                                            htmlFor="billmint-pro-key"
                                            className="text-sm font-medium text-foreground"
                                        >
                                            License key
                                        </label>
                                        <Input
                                            id="billmint-pro-key"
                                            placeholder="BM-PRO-XXXX-XXXX or BM-AGY-XXXX-XXXX"
                                            value={licenseKey}
                                            onChange={(e) => {
                                                setLicenseKey(e.target.value.toUpperCase());
                                                if (keyError) setKeyError(null);
                                            }}
                                            className="font-mono uppercase tracking-wider"
                                        />
                                        {keyError && (
                                            <p className="text-xs font-medium text-destructive">
                                                {keyError}
                                            </p>
                                        )}
                                    </div>

                                    <Button
                                        type="submit"
                                        variant="brand"
                                        disabled={activating || !licenseKey.trim()}
                                        className="w-full"
                                    >
                                        <KeyRound className="mr-2 h-4 w-4" />
                                        {activating ? "Activating…" : "Activate Key"}
                                    </Button>
                                </form>
                            </div>
                        )}
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
