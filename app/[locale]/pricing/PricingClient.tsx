"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowLeft, Check, Crown, KeyRound, ShieldCheck } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { useEntitlement } from "@/hooks/useEntitlement";
import { formatPlanLabel, formatTierLabel, type ProPlanId } from "@/lib/proStore";
import type { BillingCycle as OfferBillingCycle } from "@/lib/pricing";

const ProModal = dynamic(
    () => import("@/app/components/modals/pro/ProModal"),
    { ssr: false }
);

type BillingCycle = "monthly" | "yearly";

const FREE_FEATURES = [
    "Zero login — no OTP, no spam calls",
    "Unlimited GST & Non-GST PDF invoices",
    "Dynamic UPI QR code inside every PDF",
    "Auto CGST + SGST vs IGST calculation",
    "1-click WhatsApp invoice sharing",
    "Single CSV & JSON export",
    "Saved AES-256 local business profile",
];

const PRO_FEATURES = [
    "Everything in Free, plus:",
    "Cloud Sync across laptop & phone",
    "Paid / Unpaid / Overdue invoice tracker",
    "Auto WhatsApp & email payment reminders",
    "Recurring invoices for retainer clients",
    "Monthly CA Zip Pack (PDFs + GST CSV)",
    "Remove BillMint Free watermark & footer badge",
];

const AGENCY_FEATURES = [
    "Everything in Pro, plus:",
    "Multi-brand seller profiles & logos",
    "Team seats & role permissions",
    "Bulk Monthly CA packs across brands",
    "Priority reminder delivery & support",
];

export default function PricingClient() {
    const { tier, plan, isPro, boundEmail, licenseKeyMasked } = useEntitlement();
    const [cycle, setCycle] = useState<BillingCycle>("yearly");
    const [modalOpen, setModalOpen] = useState(false);
    const [selectedPlan, setSelectedPlan] = useState<ProPlanId>("pro_yearly");
    const [selectedCycle, setSelectedCycle] = useState<OfferBillingCycle>("yearly");
    const [selectedTab, setSelectedTab] = useState<"checkout" | "waitlist" | "activate">(
        "checkout"
    );

    const openCheckout = (plan: ProPlanId, billingCycle: OfferBillingCycle) => {
        setSelectedPlan(plan);
        setSelectedCycle(billingCycle);
        setSelectedTab("checkout");
        setModalOpen(true);
    };

    const openWaitlist = (plan: ProPlanId) => {
        setSelectedPlan(plan);
        setSelectedCycle(plan === "founding_lifetime" ? "one_time" : cycle);
        setSelectedTab("waitlist");
        setModalOpen(true);
    };

    const openActivate = () => {
        setSelectedPlan("founding_lifetime");
        setSelectedCycle("one_time");
        setSelectedTab("activate");
        setModalOpen(true);
    };

    useEffect(() => {
        const url = new URL(window.location.href);
        const intent = url.searchParams.get("billmintPro");
        if (intent === "activate") {
            openActivate();
        } else if (intent?.startsWith("checkout:")) {
            const [, intentPlan, intentCycle] = intent.split(":");
            if (
                intentPlan === "pro_monthly" || intentPlan === "pro_yearly" ||
                intentPlan === "agency" || intentPlan === "founding_lifetime"
            ) {
                const resolvedCycle: OfferBillingCycle =
                    intentCycle === "monthly" || intentCycle === "yearly" || intentCycle === "one_time"
                        ? intentCycle
                        : intentPlan === "founding_lifetime"
                          ? "one_time"
                          : intentPlan === "pro_monthly"
                            ? "monthly"
                            : "yearly";
                if (resolvedCycle === "monthly") setCycle("monthly");
                openCheckout(intentPlan, resolvedCycle);
            } else {
                return;
            }
        } else if (
            intent === "pro_monthly" || intent === "pro_yearly" ||
            intent === "agency" || intent === "founding_lifetime"
        ) {
            if (intent === "pro_monthly") setCycle("monthly");
            openWaitlist(intent);
        } else {
            return;
        }
        url.searchParams.delete("billmintPro");
        window.history.replaceState(window.history.state, "", url);
    }, []);

    const proPrice = cycle === "yearly" ? "₹1,499" : "₹199";
    const proSuffix = cycle === "yearly" ? "/yr" : "/mo";
    const agencyPrice = cycle === "yearly" ? "₹3,999" : "₹499";
    const agencySuffix = cycle === "yearly" ? "/yr" : "/mo";

    return (
        <main className="min-h-[calc(100dvh-8rem)] bg-background">
            <div className="container py-12 md:py-20">
                <Link
                    href="/"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                    <ArrowLeft className="h-4 w-4" />
                    Back to Invoice Builder
                </Link>

                {/* Header */}
                <div className="mx-auto mt-8 max-w-2xl text-center">
                    <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        Simple, honest Indian pricing
                    </p>
                    <h1 className="mt-4 text-3xl font-bold tracking-tight text-foreground md:text-5xl">
                        Free to invoice. Pro to get paid faster.
                    </h1>
                    <p className="mt-4 text-base leading-relaxed text-muted-foreground md:text-lg">
                        No hidden limits on PDFs. No forced sign-up. Upgrade
                        only when you want Cloud Sync, Auto Reminders, and
                        Monthly CA Packs.
                    </p>

                    {isPro && (
                        <div className="mt-6 inline-flex flex-wrap items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
                            <Crown className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                            <span className="font-semibold">
                                {formatTierLabel(tier)} Active
                            </span>
                            <span className="text-emerald-700 dark:text-emerald-300">
                                ({formatPlanLabel(plan)})
                            </span>
                            {licenseKeyMasked && (
                                <span className="font-mono text-xs opacity-80">
                                    • {licenseKeyMasked}
                                </span>
                            )}
                            {boundEmail && (
                                <span className="text-xs opacity-85">
                                    • Linked to {boundEmail}
                                </span>
                            )}
                            <button
                                type="button"
                                onClick={openActivate}
                                className="ml-1 font-semibold underline underline-offset-4 hover:opacity-80"
                            >
                                Manage License
                            </button>
                        </div>
                    )}

                    {/* Billing toggle */}
                    <div className="mt-8 inline-flex items-center rounded-xl bg-muted p-1 text-sm font-medium">
                        <button
                            type="button"
                            onClick={() => setCycle("monthly")}
                            className={`rounded-lg px-4 py-2 transition-colors ${
                                cycle === "monthly"
                                    ? "bg-card text-foreground shadow-sm"
                                    : "text-muted-foreground hover:text-foreground"
                            }`}
                        >
                            Monthly
                        </button>
                        <button
                            type="button"
                            onClick={() => setCycle("yearly")}
                            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 transition-colors ${
                                cycle === "yearly"
                                    ? "bg-card text-foreground shadow-sm"
                                    : "text-muted-foreground hover:text-foreground"
                            }`}
                        >
                            Yearly
                            <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-accent-foreground">
                                Save 37%
                            </span>
                        </button>
                    </div>
                </div>

                {/* Tier cards */}
                <div className="mx-auto mt-12 grid max-w-6xl gap-6 lg:grid-cols-3">
                    {/* Free */}
                    <section className="flex flex-col rounded-2xl border border-border bg-card p-7">
                        <div>
                            <h2 className="text-lg font-semibold text-foreground">
                                Free
                            </h2>
                            <p className="mt-1 text-sm text-muted-foreground">
                                Everything you need to bill clients in 30s.
                            </p>
                            <div className="mt-6 flex items-baseline gap-1">
                                <span className="text-4xl font-bold tracking-tight tabular-nums text-foreground">
                                    ₹0
                                </span>
                                <span className="text-sm text-muted-foreground">
                                    forever
                                </span>
                            </div>
                        </div>

                        <ul className="mt-7 flex-1 space-y-3 text-sm text-foreground">
                            {FREE_FEATURES.map((item) => (
                                <li key={item} className="flex items-start gap-2.5">
                                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                    <span>{item}</span>
                                </li>
                            ))}
                        </ul>

                        <Button
                            asChild
                            variant="outline"
                            className="mt-8 w-full"
                        >
                            <Link href="/">Start Invoicing Free</Link>
                        </Button>
                    </section>

                    {/* Pro (Recommended) */}
                    <section className="relative flex flex-col rounded-2xl border-2 border-emerald-600 bg-card p-7 shadow-lg dark:border-emerald-500">
                        <span className="absolute -top-3 left-6 rounded-md bg-emerald-700 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-white dark:bg-emerald-600">
                            {tier === "pro" ? "Current Plan" : "Recommended"}
                        </span>

                        <div>
                            <h2 className="text-lg font-semibold text-foreground">
                                Pro
                            </h2>
                            <p className="mt-1 text-sm text-muted-foreground">
                                For independent freelancers &amp; consultants.
                            </p>
                            <div className="mt-6 flex items-baseline gap-1">
                                <span className="text-4xl font-bold tracking-tight tabular-nums text-foreground">
                                    {proPrice}
                                </span>
                                <span className="text-sm text-muted-foreground">
                                    {proSuffix}
                                </span>
                            </div>
                        </div>

                        <ul className="mt-7 flex-1 space-y-3 text-sm text-foreground">
                            {PRO_FEATURES.map((item) => (
                                <li key={item} className="flex items-start gap-2.5">
                                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                    <span>{item}</span>
                                </li>
                            ))}
                        </ul>

                        <div className="mt-8 space-y-2">
                            <Button
                                type="button"
                                variant="brand"
                                onClick={() =>
                                    openCheckout(
                                        cycle === "yearly"
                                            ? "pro_yearly"
                                            : "pro_monthly",
                                        cycle
                                    )
                                }
                                className="w-full"
                            >
                                Upgrade to Pro — {proPrice}{proSuffix}
                            </Button>
                            <button
                                type="button"
                                onClick={() =>
                                    openWaitlist(
                                        cycle === "yearly"
                                            ? "pro_yearly"
                                            : "pro_monthly"
                                    )
                                }
                                className="w-full py-1 text-center text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                            >
                                Join Pro Waitlist
                            </button>
                        </div>
                    </section>

                    {/* Agency */}
                    <section
                        className={`relative flex flex-col rounded-2xl bg-card p-7 ${
                            tier === "agency"
                                ? "border-2 border-emerald-600 shadow-lg dark:border-emerald-500"
                                : "border border-border"
                        }`}
                    >
                        {tier === "agency" && (
                            <span className="absolute -top-3 left-6 rounded-md bg-emerald-700 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-white dark:bg-emerald-600">
                                Current Plan
                            </span>
                        )}
                        <div>
                            <h2 className="text-lg font-semibold text-foreground">
                                Agency / Studio
                            </h2>
                            <p className="mt-1 text-sm text-muted-foreground">
                                For small teams &amp; multi-brand studios.
                            </p>
                            <div className="mt-6 flex items-baseline gap-1">
                                <span className="text-4xl font-bold tracking-tight tabular-nums text-foreground">
                                    {agencyPrice}
                                </span>
                                <span className="text-sm text-muted-foreground">
                                    {agencySuffix}
                                </span>
                            </div>
                        </div>

                        <ul className="mt-7 flex-1 space-y-3 text-sm text-foreground">
                            {AGENCY_FEATURES.map((item) => (
                                <li key={item} className="flex items-start gap-2.5">
                                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                    <span>{item}</span>
                                </li>
                            ))}
                        </ul>

                        <div className="mt-8 space-y-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => openCheckout("agency", cycle)}
                                className="w-full"
                            >
                                Upgrade to Agency — {agencyPrice}{agencySuffix}
                            </Button>
                            <button
                                type="button"
                                onClick={() => openWaitlist("agency")}
                                className="w-full py-1 text-center text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                            >
                                Join Agency Waitlist
                            </button>
                        </div>
                    </section>
                </div>

                {/* Founding Lifetime banner */}
                <div className="mx-auto mt-10 max-w-6xl rounded-2xl border border-border bg-[#0F172A] p-6 text-slate-100 md:flex md:items-center md:justify-between md:p-8 dark:border-slate-700">
                    <div>
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                            First 100 freelancers
                        </span>
                        <h2 className="mt-2 text-2xl font-bold tracking-tight">
                            Founding Lifetime —{" "}
                            <span className="tabular-nums text-emerald-400">
                                ₹2,499
                            </span>{" "}
                            <span className="text-base font-medium text-slate-300">
                                one-time
                            </span>
                        </h2>
                        <p className="mt-1.5 max-w-2xl text-sm text-slate-300">
                            Lock in BillMint Pro forever: remove PDF branding,
                            get early access to Cloud Sync, Auto Reminders, and
                            every future GST tool.
                        </p>
                    </div>
                    <div className="mt-5 flex flex-wrap gap-3 md:mt-0 md:shrink-0">
                        <Button
                            type="button"
                            variant="brand"
                            onClick={() => openCheckout("founding_lifetime", "one_time")}
                        >
                            Buy Founding Lifetime — ₹2,499
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={openActivate}
                            className="border-slate-600 bg-transparent text-slate-100 hover:bg-slate-800 hover:text-white"
                        >
                            <KeyRound className="mr-1.5 h-4 w-4" />
                            Have a Key?
                        </Button>
                    </div>
                </div>

                {/* Trust card */}
                <div className="mx-auto mt-8 max-w-6xl rounded-2xl border border-border bg-card p-6 md:p-8">
                    <div className="flex flex-col gap-4 md:flex-row md:items-start">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                            <ShieldCheck className="h-5 w-5" />
                        </div>
                        <div>
                            <h3 className="text-base font-semibold text-foreground">
                                Why we only ask for login on Pro
                            </h3>
                            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                                On the Free plan, your invoices, saved sender
                                profile, and client book live AES-256 encrypted
                                inside your own browser — so we never need your
                                phone number, OTP, or email just to download a
                                PDF. Login is strictly optional and only turns
                                on when you choose Pro for cross-device Cloud
                                Sync and automated payment reminders.
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Mount while closed so the session check starts before the click. */}
            <ProModal
                open={modalOpen}
                onOpenChange={setModalOpen}
                defaultPlan={selectedPlan}
                defaultBillingCycle={selectedCycle}
                defaultTab={selectedTab}
            />
        </main>
    );
}
