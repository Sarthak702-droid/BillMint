"use client";

import { FormEvent, useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Loader2, Sparkles, XCircle } from "lucide-react";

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
import { toast } from "@/components/ui/use-toast";

// Store
import {
    ProPlanId,
    activateLicenseKey,
    clearProLicense,
    isProActive,
    readProState,
    saveWaitlistEntry,
} from "@/lib/proStore";

const FEATURE_OPTIONS = [
    "Auto WhatsApp Reminders",
    "Cloud Sync",
    "Monthly CA Zip Pack",
    "Remove PDF Watermark",
    "Agency Multi-Brand",
] as const;

type ProModalTab = "waitlist" | "activate";

export type ProModalProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    defaultPlan?: ProPlanId;
    defaultFeature?: string;
    defaultTab?: ProModalTab;
};

export default function ProModal({
    open,
    onOpenChange,
    defaultPlan = "pro_yearly",
    defaultFeature = FEATURE_OPTIONS[0],
    defaultTab = "waitlist",
}: ProModalProps) {
    const [tab, setTab] = useState<ProModalTab>(defaultTab);
    const [email, setEmail] = useState("");
    const [feature, setFeature] = useState(defaultFeature);
    const [submitting, setSubmitting] = useState(false);
    const [waitlistDone, setWaitlistDone] = useState(false);

    const [licenseKey, setLicenseKey] = useState("");
    const [activating, setActivating] = useState(false);
    const [proActive, setProActive] = useState(false);
    const [activePlan, setActivePlan] = useState<ProPlanId>("free");
    const [activeKey, setActiveKey] = useState<string | undefined>(undefined);
    const [keyError, setKeyError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        setTab(defaultTab);
        setFeature(defaultFeature);
        setKeyError(null);
        setWaitlistDone(false);

        let cancelled = false;
        (async () => {
            const [active, state] = await Promise.all([
                isProActive().catch(() => false),
                readProState().catch(() => ({ plan: "free" as ProPlanId })),
            ]);
            if (cancelled) return;
            setProActive(active);
            setActivePlan(state.plan);
            setActiveKey("licenseKey" in state ? state.licenseKey : undefined);
            if ("waitlistEmail" in state && state.waitlistEmail) {
                const savedEmail = state.waitlistEmail;
                setEmail((prev) => prev || savedEmail);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [open, defaultTab, defaultFeature]);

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

            if (!res.ok) {
                throw new Error("Waitlist request failed");
            }

            setWaitlistDone(true);
            toast({
                title: "You're on the BillMint Pro waitlist",
                description: `We'll email ${trimmed} when early access opens.`,
            });
        } catch {
            toast({
                variant: "destructive",
                title: "Could not join waitlist right now",
                description: "Your interest was saved locally. Please try again shortly.",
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
                    result.error ?? "Invalid key format. Use BM-PRO-XXXX-XXXX."
                );
                return;
            }
            setProActive(true);
            setActivePlan(result.state?.plan ?? "founding_lifetime");
            setActiveKey(result.state?.licenseKey);
            setLicenseKey("");
            window.dispatchEvent(new Event("billmint:pro-updated"));
            toast({
                title: "BillMint Pro activated",
                description:
                    "PDF watermark removed in live preview and downloads.",
            });
        } finally {
            setActivating(false);
        }
    };

    const handleDeactivate = async () => {
        await clearProLicense();
        setProActive(false);
        setActivePlan("free");
        setActiveKey(undefined);
        window.dispatchEvent(new Event("billmint:pro-updated"));
        toast({
            title: "Pro license cleared",
            description: "Switched back to the Free local-first plan.",
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[460px] border-border bg-card text-foreground">
                <DialogHeader>
                    <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground">
                        <Sparkles className="h-3.5 w-3.5" />
                        BillMint Pro
                    </div>
                    <DialogTitle className="text-xl font-semibold tracking-tight">
                        {tab === "waitlist"
                            ? "Join Early Access Waitlist"
                            : "Activate Founding Lifetime Key"}
                    </DialogTitle>
                    <DialogDescription className="text-sm text-muted-foreground">
                        {tab === "waitlist"
                            ? "No spam calls. One email when Cloud Sync, Auto Reminders, and Monthly CA Packs launch."
                            : "Enter your BM-PRO-XXXX-XXXX key to unlock Pro features immediately on this browser."}
                    </DialogDescription>
                </DialogHeader>

                {/* Tab switcher */}
                <div className="grid grid-cols-2 rounded-xl bg-muted p-1 text-sm font-medium">
                    <button
                        type="button"
                        onClick={() => setTab("waitlist")}
                        className={`rounded-lg px-3 py-2 transition-colors ${
                            tab === "waitlist"
                                ? "bg-card text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        Early Access Waitlist
                    </button>
                    <button
                        type="button"
                        onClick={() => setTab("activate")}
                        className={`rounded-lg px-3 py-2 transition-colors ${
                            tab === "activate"
                                ? "bg-card text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        Activate Pro Key
                    </button>
                </div>

                {tab === "waitlist" ? (
                    waitlistDone ? (
                        <div className="rounded-xl border border-emerald-200 bg-accent p-5 text-center dark:border-emerald-900">
                            <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-700 dark:text-emerald-400" />
                            <p className="mt-2 font-semibold text-foreground">
                                You&apos;re on the list
                            </p>
                            <p className="mt-1 text-sm text-muted-foreground">
                                Selected plan: <span className="font-medium text-foreground">{defaultPlan.replaceAll("_", " ")}</span>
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
                                <select
                                    id="billmint-waitlist-feature"
                                    value={feature}
                                    onChange={(e) => setFeature(e.target.value)}
                                    className="h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background transition-colors hover:border-slate-400 focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:hover:border-slate-600"
                                >
                                    {FEATURE_OPTIONS.map((opt) => (
                                        <option key={opt} value={opt}>
                                            {opt}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <Button
                                type="submit"
                                disabled={submitting}
                                className="w-full bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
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
                                            Pro Active ({activePlan.replaceAll("_", " ")})
                                        </p>
                                        {activeKey && (
                                            <p className="font-mono text-xs text-muted-foreground">
                                                {activeKey}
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
                                    placeholder="BM-PRO-XXXX-XXXX"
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
                                disabled={activating || !licenseKey.trim()}
                                className="w-full bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                            >
                                <KeyRound className="mr-2 h-4 w-4" />
                                {activating ? "Activating…" : "Activate Key"}
                            </Button>
                        </form>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
