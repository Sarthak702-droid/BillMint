"use client";

import { FormEvent, useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Loader2, LogOut, XCircle } from "lucide-react";

// Auth
import { signIn, signOut, useSession } from "@/lib/auth-client";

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
    const [activeKey, setActiveKey] = useState<string | undefined>(undefined);
    const [keyError, setKeyError] = useState<string | null>(null);

    useEffect(() => {
        if (session?.user?.email) {
            setEmail(session.user.email);
        }
    }, [session?.user?.email]);

    const handleGoogleSignIn = async () => {
        setGoogleLoading(true);
        try {
            const callback = new URL(window.location.href);
            callback.searchParams.set(
                "billmintPro",
                defaultTab === "activate" ? "activate" : defaultPlan
            );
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
            <DialogContent className="sm:max-w-[420px] border-border bg-card text-foreground">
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
                                {tab === "waitlist"
                                    ? "Join Early Access Waitlist"
                                    : "Activate Founding Lifetime Key"}
                            </DialogTitle>
                            <DialogDescription className="text-sm text-muted-foreground">
                                Signed in as{" "}
                                <span className="font-medium text-foreground">
                                    {session.user.email}
                                </span>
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
