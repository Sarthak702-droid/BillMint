"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
    AlertCircle,
    CalendarClock,
    CheckCircle2,
    CreditCard,
    KeyRound,
    Loader2,
    LogOut,
    RefreshCw,
    RotateCcw,
    ShieldCheck,
    XCircle,
} from "lucide-react";

// Auth
import { Link } from "@/i18n/navigation";
import { signIn, signOut, useSession } from "@/lib/auth-client";
import { PRIVACY_NOTICE_VERSION } from "@/lib/legal";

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
import GoogleMark from "@/app/components/reusables/GoogleMark";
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
    resumeSubscription,
    saveWaitlistEntry,
    syncEntitlementFromServer,
    syncEntitlementWithStatus,
    type CancellationMode,
} from "@/lib/proStore";

const CancelSubscriptionDialog = dynamic(
    () => import("@/app/components/modals/pro/CancelSubscriptionDialog"),
    { ssr: false }
);

const FEATURE_OPTIONS = [
    "Auto WhatsApp Reminders",
    "Cloud Sync",
    "Monthly CA Zip Pack",
    "Remove PDF Watermark",
    "Agency Multi-Brand",
] as const;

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

function formatDate(iso: string | null): string {
    if (!iso) return "—";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "—";
    return dt.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
    });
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
    const [waitlistConsent, setWaitlistConsent] = useState(false);

    const [licenseKey, setLicenseKey] = useState("");
    const [activating, setActivating] = useState(false);
    const [proActive, setProActive] = useState(false);
    const [activePlan, setActivePlan] = useState<ProPlanId>("free");
    const [activeTier, setActiveTier] = useState<PlanTier>("free");
    const [activeKey, setActiveKey] = useState<string | undefined>(undefined);
    const [activeSource, setActiveSource] = useState<"env" | "db" | "none">("none");
    const [activeExpiresAt, setActiveExpiresAt] = useState<string | null>(null);
    const [activeIsLifetime, setActiveIsLifetime] = useState(false);
    const [activeIsGrace, setActiveIsGrace] = useState(false);
    const [activeCancelAtPeriodEnd, setActiveCancelAtPeriodEnd] = useState(false);
    const [entitlementUserId, setEntitlementUserId] = useState<string | null>(null);
    const [isTeamMember, setIsTeamMember] = useState(false);
    const [boundEmail, setBoundEmail] = useState<string | null>(null);
    const [keyError, setKeyError] = useState<string | null>(null);
    const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
    const [cancelInitialMode, setCancelInitialMode] = useState<CancellationMode>("period_end");
    const [resuming, setResuming] = useState(false);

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

    const resetEntitlementState = useCallback(() => {
        setProActive(false);
        setActivePlan("free");
        setActiveTier("free");
        setActiveKey(undefined);
        setActiveSource("none");
        setActiveExpiresAt(null);
        setActiveIsLifetime(false);
        setActiveIsGrace(false);
        setActiveCancelAtPeriodEnd(false);
        setEntitlementUserId(null);
        setIsTeamMember(false);
        setBoundEmail(null);
        setCancelDialogOpen(false);
    }, []);

    const applySyncedState = useCallback(
        (
            synced: {
                plan: ProPlanId;
                tier?: PlanTier;
                licenseKey?: string;
                licenseKeyMasked?: string | null;
                boundUserId?: string | null;
                boundEmail?: string | null;
                source?: "env" | "db" | "none";
                expiresAt?: string | null;
                isLifetime?: boolean;
                isReadOnlyGrace?: boolean;
                cancelAtPeriodEnd?: boolean;
                isTeamMember?: boolean;
            },
            expectedUserId?: string | null
        ) => {
            if (
                expectedUserId !== undefined &&
                activeUserIdRef.current !== expectedUserId
            ) {
                return;
            }
            const syncedTier = synced.tier ?? resolvePlanTier(synced.plan);
            setProActive(hasTierAccess(syncedTier, "pro"));
            setActivePlan(synced.plan);
            setActiveTier(syncedTier);
            setActiveKey(synced.licenseKey ?? synced.licenseKeyMasked ?? undefined);
            setActiveSource(synced.source ?? "none");
            setActiveExpiresAt(synced.expiresAt ?? null);
            setActiveIsLifetime(Boolean(synced.isLifetime));
            setActiveIsGrace(Boolean(synced.isReadOnlyGrace));
            setActiveCancelAtPeriodEnd(Boolean(synced.cancelAtPeriodEnd));
            setEntitlementUserId(synced.boundUserId ?? null);
            setIsTeamMember(Boolean(synced.isTeamMember));
            setBoundEmail(synced.boundEmail ?? null);
        },
        []
    );

    useEffect(() => {
        if (activeUserIdRef.current !== currentUserId) {
            activeUserIdRef.current = currentUserId;
            setRecentOrders([]);
            setPaidSummary(null);
            setActiveOrderId(null);
            setCheckoutPhase("idle");
            setCheckoutError(null);
            resetEntitlementState();
        }
    }, [currentUserId, resetEntitlementState]);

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
        resetEntitlementState();
        const synced = await syncEntitlementFromServer().catch(() => ({
            plan: "free" as ProPlanId,
            tier: "free" as PlanTier,
        }));
        applySyncedState(synced, null);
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

        const capturedUserId = currentUserId;
        let cancelled = false;
        (async () => {
            const [active, localState] = await Promise.all([
                isProActive().catch(() => false),
                readProState().catch(() => ({ plan: "free" as ProPlanId, tier: "free" as PlanTier })),
            ]);
            if (cancelled || activeUserIdRef.current !== capturedUserId) return;
            const localOwner = "boundUserId" in localState ? (localState.boundUserId ?? null) : null;
            if (!capturedUserId || localOwner === capturedUserId) {
                setProActive(active);
                applySyncedState(localState, capturedUserId);
            }
            if ("waitlistEmail" in localState && localState.waitlistEmail) {
                const savedEmail = localState.waitlistEmail;
                setEmail((prev) => prev || savedEmail);
            }

            const synced = await syncEntitlementFromServer().catch(() => localState);
            if (cancelled || activeUserIdRef.current !== capturedUserId) return;
            const syncedOwner = "boundUserId" in synced ? (synced.boundUserId ?? null) : null;
            if (!capturedUserId || syncedOwner === capturedUserId) {
                applySyncedState(synced, capturedUserId);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [open, currentUserId, defaultTab, defaultFeature, applySyncedState]);

    useEffect(() => {
        if (open && tab === "checkout" && currentUserId) {
            void loadRecentOrders();
        }
    }, [open, tab, currentUserId, loadRecentOrders]);

    const applyPaidEntitlement = async (data: VerifyPaymentApiResponse, expectedUserId?: string) => {
        if (expectedUserId && activeUserIdRef.current !== expectedUserId) return;
        const syncResult = await syncEntitlementWithStatus().catch(() => null);
        if (expectedUserId && activeUserIdRef.current !== expectedUserId) return;
        const synced = syncResult?.ok ? syncResult.state : null;
        const nextPlan = data.plan ?? synced?.plan ?? checkoutPlan;
        const nextTier = data.tier ?? synced?.tier ?? resolvePlanTier(nextPlan);
        const masked = data.licenseKeyMasked ?? synced?.licenseKeyMasked ?? null;
        if (synced) {
            applySyncedState(synced, expectedUserId ?? currentUserId);
        } else {
            // Clear previous subscription metadata when refresh fails so cancellation
            // controls cannot act on stale expiry/lifetime/grace flags.
            setProActive(hasTierAccess(nextTier, "pro"));
            setActivePlan(nextPlan);
            setActiveTier(nextTier);
            setActiveKey(masked ?? undefined);
            setActiveSource("none");
            setActiveExpiresAt(data.expiresAt ?? null);
            setActiveIsLifetime(nextPlan === "founding_lifetime");
            setActiveIsGrace(false);
            setActiveCancelAtPeriodEnd(false);
            setEntitlementUserId(null);
            setBoundEmail(data.boundEmail ?? session?.user?.email ?? null);
        }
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

    const startSubscriptionCheckout = async (
        idempotencyKey: string,
        RazorpayCtor: Awaited<ReturnType<typeof loadRazorpayCheckout>>
    ): Promise<"handled" | "fallback"> => {
        if (!currentUserId || offer.billingCycle === "one_time") return "fallback";
        const subRes = await fetch("/api/payments/create-subscription", {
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
        });

        const subJson = (await subRes.json().catch(() => ({}))) as {
            ok?: boolean;
            code?: string;
            error?: string;
            subscription?: { id: string; razorpaySubscriptionId: string };
            checkout?: {
                keyId: string;
                mode: "test" | "live";
                razorpaySubscriptionId: string;
                planLabel: string;
                description: string;
                prefill?: { name?: string; email?: string };
            };
        };

        // Graceful fallback to one-time order checkout when Razorpay Plan IDs
        // are not yet configured in environment variables.
        if (subRes.status === 501 || subJson.code === "subscriptions_not_configured") {
            return "fallback";
        }

        if (!subRes.ok || !subJson.ok || !subJson.checkout) {
            if (activeUserIdRef.current !== currentUserId) return "handled";
            setCheckoutError(
                subJson.error ?? "Could not start recurring subscription checkout."
            );
            setCheckoutPhase("failed");
            return "handled";
        }

        if (activeUserIdRef.current !== currentUserId) return "handled";
        const { checkout } = subJson;
        setCheckoutMode(checkout.mode);
        setCheckoutPhase("awaiting_checkout");

        let settled = false;
        const rzp = new RazorpayCtor({
            key: checkout.keyId,
            name: "BillMint",
            description: checkout.planLabel,
            subscription_id: checkout.razorpaySubscriptionId,
            prefill: {
                name: checkout.prefill?.name ?? session?.user?.name ?? "",
                email: checkout.prefill?.email ?? session?.user?.email ?? "",
            },
            notes: {
                plan: checkoutPlan,
                billingCycle: offer.billingCycle,
            },
            theme: { color: "#047857" },
            modal: {
                confirm_close: true,
                ondismiss: () => {
                    if (!settled && activeUserIdRef.current === currentUserId) {
                        setCheckoutPhase("cancelled");
                        setCheckoutError(null);
                    }
                },
            },
            handler: (paymentResp) => {
                settled = true;
                if (activeUserIdRef.current !== currentUserId) return;
                setCheckoutPhase("verifying");
                void (async () => {
                    try {
                        const verifyRes = await fetch("/api/payments/verify-subscription", {
                            method: "POST",
                            headers: {
                                "Content-Type": "application/json",
                                "x-billmint-user-id": currentUserId,
                            },
                            body: JSON.stringify({
                                razorpay_subscription_id:
                                    paymentResp.razorpay_subscription_id ??
                                    checkout.razorpaySubscriptionId,
                                razorpay_payment_id: paymentResp.razorpay_payment_id,
                                razorpay_signature: paymentResp.razorpay_signature,
                            }),
                        });
                        const verifyJson = (await verifyRes
                            .json()
                            .catch(() => ({}))) as VerifyPaymentApiResponse;
                        if (!verifyRes.ok || !verifyJson.ok) {
                            if (activeUserIdRef.current !== currentUserId) return;
                            setCheckoutError(
                                verifyJson.error ??
                                    "Mandate approved, verification pending. Please refresh in a moment."
                            );
                            setCheckoutPhase("failed");
                            return;
                        }
                        await applyPaidEntitlement(verifyJson, currentUserId);
                    } catch {
                        if (activeUserIdRef.current !== currentUserId) return;
                        setCheckoutError(
                            "Network error while verifying subscription. Please reopen to confirm status."
                        );
                        setCheckoutPhase("failed");
                    }
                })();
            },
        });
        rzp.on("payment.failed", (failResp) => {
            settled = true;
            if (activeUserIdRef.current !== currentUserId) return;
            setCheckoutError(
                failResp?.error?.description ?? "Recurring payment failed. Please retry."
            );
            setCheckoutPhase("failed");
        });
        rzp.open();
        return "handled";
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
            const RazorpayCtor = await loadRazorpayCheckout();
            if (offer.billingCycle !== "one_time") {
                const subOutcome = await startSubscriptionCheckout(idempotencyKey, RazorpayCtor);
                if (subOutcome === "handled") return;
            }

            const [orderRes] = await Promise.all([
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
            ]);

            const orderJson = (await orderRes.json().catch(() => ({}))) as CreateOrderApiResponse;
            if (!orderRes.ok || !orderJson.ok || !orderJson.checkout || !orderJson.order) {
                if (activeUserIdRef.current !== currentUserId) return;
                if (orderRes.status === 409 && /already been paid/i.test(orderJson.error ?? "")) {
                    rotateOrderIdempotencyKey(currentUserId, checkoutPlan, offer.billingCycle);
                    const synced = await syncEntitlementFromServer().catch(() => null);
                    if (synced) applySyncedState(synced, currentUserId);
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

    const handleResumeSubscription = async () => {
        if (
            resuming ||
            !currentUserId ||
            entitlementUserId !== currentUserId
        ) {
            return;
        }
        const capturedUserId = currentUserId;
        setResuming(true);
        try {
            const res = await resumeSubscription({ expectedUserId: capturedUserId });
            if (activeUserIdRef.current !== capturedUserId) return;
            if (!res.ok) {
                toast({
                    variant: "destructive",
                    title: "Could not resume subscription",
                    description: res.error ?? "Please try again shortly.",
                });
                return;
            }
            if (res.state) applySyncedState(res.state, capturedUserId);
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
        if (!waitlistConsent) {
            toast({
                variant: "destructive",
                title: "Consent required",
                description: "Please tick the privacy consent box before joining the waitlist.",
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
                    consentAccepted: true,
                    noticeVersion: PRIVACY_NOTICE_VERSION,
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
        const capturedUserId = currentUserId;
        try {
            const result = await activateLicenseKey(licenseKey);
            if (activeUserIdRef.current !== capturedUserId) return;
            if (!result.ok) {
                setKeyError(
                    result.error ??
                        "Invalid key format. Use BM-PRO-XXXX-XXXX or BM-AGY-XXXX-XXXX."
                );
                return;
            }
            if (result.state) {
                applySyncedState(result.state, capturedUserId);
            }
            const nextTier = result.state?.tier ?? resolvePlanTier(result.state?.plan ?? "founding_lifetime");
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

    const handleClearLocalKey = async () => {
        const capturedUserId = currentUserId;
        await clearProLicense();
        const synced = await syncEntitlementFromServer().catch(() => ({
            plan: "free" as ProPlanId,
            tier: "free" as PlanTier,
        }));
        applySyncedState(synced, capturedUserId);
        if (activeUserIdRef.current !== capturedUserId) return;
        if (resolvePlanTier(synced.plan) === "free") {
            toast({
                title: "Local license key cleared",
                description: "Switched back to the Free local-first plan on this device.",
            });
        } else {
            toast({
                title: "Local key cleared",
                description: "Your account-bound subscription is still active. Use Cancel Subscription to end it.",
            });
        }
    };

    const entitlementMatchesUser =
        Boolean(currentUserId) && entitlementUserId === currentUserId;
    const canManageDbSubscription =
        proActive && activeSource === "db" && !isTeamMember && entitlementMatchesUser;

    const modalTitle =
        tab === "checkout"
            ? proActive
                ? `Renew / Switch to ${offer.label.replace(/^BillMint /, "")}`
                : `Upgrade to ${offer.label.replace(/^BillMint /, "")}`
            : tab === "waitlist"
              ? "Join Early Access Waitlist"
              : "Manage Pro or Agency Key";

    return (
        <>
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent className="border-border bg-card text-foreground sm:max-w-[460px]">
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

                            {/* Active subscription status bar for quick Cancel / Resume */}
                            {canManageDbSubscription && checkoutPhase !== "paid" && (
                                <div
                                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                                        activeCancelAtPeriodEnd
                                            ? "border-amber-300 bg-amber-50/80 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                                            : "border-emerald-200 bg-accent text-foreground dark:border-emerald-900"
                                    }`}
                                >
                                    <div className="flex min-w-0 items-center gap-2">
                                        {activeCancelAtPeriodEnd ? (
                                            <CalendarClock className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
                                        ) : (
                                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                                        )}
                                        <div className="min-w-0">
                                            <p className="truncate font-semibold">
                                                {formatPlanLabel(activePlan)}
                                                {activeCancelAtPeriodEnd
                                                    ? ` · Cancels ${formatDate(activeExpiresAt)}`
                                                    : " · Active"}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        {activeCancelAtPeriodEnd ? (
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                disabled={resuming}
                                                onClick={() => void handleResumeSubscription()}
                                                className="h-7 px-2 text-xs"
                                            >
                                                {resuming ? (
                                                    <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                                                ) : (
                                                    <RotateCcw className="mr-1 h-3 w-3" />
                                                )}
                                                Resume
                                            </Button>
                                        ) : (
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                onClick={() => {
                                                    setCancelInitialMode(
                                                        activeIsLifetime || activeIsGrace
                                                            ? "immediate"
                                                            : "period_end"
                                                    );
                                                    setCancelDialogOpen(true);
                                                }}
                                                className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                                            >
                                                Cancel Plan
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            )}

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
                                                    Valid until {formatDate(paidSummary.expiresAt)}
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
                                                <span className="font-normal text-muted-foreground">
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

                                        <label className="flex cursor-pointer items-start gap-2 rounded-md border border-border bg-muted/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                                            <input
                                                type="checkbox"
                                                className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-border accent-emerald-600"
                                                checked={waitlistConsent}
                                                onChange={(e) => setWaitlistConsent(e.target.checked)}
                                                data-testid="waitlist-consent-checkbox"
                                            />
                                            <span>
                                                I agree to receive BillMint Pro early-access emails at
                                                this address. I can withdraw consent or delete my data
                                                anytime.{" "}
                                                <Link
                                                    href="/privacy"
                                                    className="font-medium text-emerald-700 underline underline-offset-2 dark:text-emerald-400"
                                                >
                                                    Privacy Notice
                                                </Link>
                                            </span>
                                        </label>

                                        <Button
                                            type="submit"
                                            variant="brand"
                                            disabled={submitting || !waitlistConsent}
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
                                                onClick={handleClearLocalKey}
                                                className="shrink-0 text-destructive hover:text-destructive"
                                            >
                                                <XCircle className="mr-1 h-4 w-4" />
                                                Clear Key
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

            {canManageDbSubscription && (
                <CancelSubscriptionDialog
                    open={cancelDialogOpen}
                    onOpenChange={setCancelDialogOpen}
                    plan={activePlan}
                    tier={activeTier}
                    expiresAt={activeExpiresAt}
                    isLifetime={activeIsLifetime}
                    isReadOnlyGrace={activeIsGrace}
                    cancelAtPeriodEnd={activeCancelAtPeriodEnd}
                    expectedUserId={entitlementUserId}
                    initialMode={cancelInitialMode}
                    onCompleted={async () => {
                        const capturedUserId = entitlementUserId;
                        const synced = await syncEntitlementFromServer().catch(() => null);
                        if (synced) applySyncedState(synced, capturedUserId);
                    }}
                />
            )}
        </>
    );
}
