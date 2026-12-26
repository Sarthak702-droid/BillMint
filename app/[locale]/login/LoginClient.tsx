"use client";

import { useEffect, useState } from "react";
import {
    AlertTriangle,
    ArrowRight,
    CheckCircle2,
    Loader2,
    Lock,
    LogOut,
    ShieldCheck,
    Users,
} from "lucide-react";

import GoogleMark from "@/app/components/reusables/GoogleMark";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
} from "@/components/ui/card";
import { toast } from "@/components/ui/use-toast";
import { Link, useRouter } from "@/i18n/navigation";
import { signIn, signOut, useSession } from "@/lib/auth-client";
import { PRIVACY_NOTICE_VERSION } from "@/lib/legal";
import { syncEntitlementFromServer, type PortalRole } from "@/lib/proStore";

type PortalCheckResponse = {
    ok?: boolean;
    verified?: boolean;
    roleMismatch?: boolean;
    requestedPortal?: PortalRole;
    actualPortal?: PortalRole;
    workspaceRole?: string;
    redirectTo?: string;
    message?: string;
    error?: string;
};

export default function LoginClient() {
    const router = useRouter();
    const { data: session, isPending } = useSession();

    const [portal, setPortal] = useState<PortalRole>("admin");
    const [googleLoading, setGoogleLoading] = useState(false);
    const [privacyConsent, setPrivacyConsent] = useState(false);
    const [verifying, setVerifying] = useState(false);
    const [verifyResult, setVerifyResult] = useState<PortalCheckResponse | null>(
        null
    );

    useEffect(() => {
        if (typeof window === "undefined") return;
        const params = new URLSearchParams(window.location.search);
        const paramPortal = params.get("portal");
        if (paramPortal === "admin" || paramPortal === "user") {
            setPortal(paramPortal);
        }
    }, []);

    const handleVerifyRoleAndEnter = async (requestedPortal: PortalRole) => {
        setVerifying(true);
        setVerifyResult(null);
        try {
            await syncEntitlementFromServer();
            const res = await fetch("/api/auth/portal-check", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ portal: requestedPortal }),
            });
            const data = (await res.json().catch(() => ({}))) as PortalCheckResponse;
            if (!res.ok || !data.ok) {
                toast({
                    variant: "destructive",
                    title: "Role verification failed",
                    description:
                        data.error ?? "Could not verify your workspace role. Please try again.",
                });
                return;
            }
            setVerifyResult(data);

            const target = data.redirectTo === "/admin" ? "/admin" : "/invoices";
            if (!data.roleMismatch) {
                router.push(target);
            }
        } catch {
            toast({
                variant: "destructive",
                title: "Network error",
                description: "Please try again in a moment.",
            });
        } finally {
            setVerifying(false);
        }
    };

    useEffect(() => {
        if (!session?.user || typeof window === "undefined") return;
        const params = new URLSearchParams(window.location.search);
        if (params.get("verify") === "1") {
            const p = params.get("portal") === "user" ? "user" : "admin";
            params.delete("verify");
            const nextQuery = params.toString();
            window.history.replaceState(
                window.history.state,
                "",
                `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ""}`
            );
            void handleVerifyRoleAndEnter(p);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [session?.user?.id]);

    const handleGoogleSignIn = async () => {
        if (!privacyConsent) {
            toast({
                variant: "destructive",
                title: "Privacy consent required",
                description: "Please review the Privacy Notice and tick the consent box before signing in.",
            });
            return;
        }
        setGoogleLoading(true);
        try {
            const callback = new URL(window.location.href);
            callback.searchParams.set("portal", portal);
            callback.searchParams.set("verify", "1");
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
        setVerifyResult(null);
        await syncEntitlementFromServer();
        toast({ title: "Signed out" });
    };

    return (
        <main className="container flex min-h-[calc(100dvh-10rem)] items-center justify-center bg-background py-10">
            <Card className="w-full max-w-md">
                <CardHeader className="text-center">
                    <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        BillMint Workspace Access
                    </p>
                    <h1 className="mt-1 text-2xl font-semibold leading-none tracking-tight">
                        Sign in to your portal
                    </h1>
                    <CardDescription>
                        Select who you are below. Access &amp; billing rights are
                        strictly verified by the server.
                    </CardDescription>
                </CardHeader>

                <CardContent className="space-y-5">
                    {/* Role selector */}
                    <div>
                        <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            Who are you signing in as?
                        </label>
                        <div
                            role="radiogroup"
                            aria-label="Portal role selector"
                            onKeyDown={(e) => {
                                if (
                                    e.key === "ArrowLeft" ||
                                    e.key === "ArrowRight" ||
                                    e.key === "ArrowUp" ||
                                    e.key === "ArrowDown"
                                ) {
                                    e.preventDefault();
                                    const next: PortalRole =
                                        portal === "admin" ? "user" : "admin";
                                    setPortal(next);
                                    setVerifyResult(null);
                                    const target = e.currentTarget.querySelector<HTMLButtonElement>(
                                        `[data-testid="portal-select-${next}"]`
                                    );
                                    target?.focus();
                                }
                            }}
                            className="grid grid-cols-2 gap-1.5 rounded-md border border-border bg-muted/60 p-1"
                        >
                            <button
                                type="button"
                                role="radio"
                                tabIndex={portal === "admin" ? 0 : -1}
                                aria-checked={portal === "admin"}
                                data-testid="portal-select-admin"
                                onClick={() => {
                                    setPortal("admin");
                                    setVerifyResult(null);
                                }}
                                className={`flex flex-col items-center gap-1 rounded-sm px-3 py-3 text-center transition-colors ${
                                    portal === "admin"
                                        ? "bg-card text-foreground shadow-sm ring-1 ring-emerald-600/80 dark:ring-emerald-500"
                                        : "text-muted-foreground hover:bg-card/60 hover:text-foreground"
                                }`}
                            >
                                <ShieldCheck
                                    className={`h-4 w-4 ${
                                        portal === "admin"
                                            ? "text-emerald-600 dark:text-emerald-400"
                                            : "text-muted-foreground"
                                    }`}
                                />
                                <span className="text-sm font-medium">Admin</span>
                                <span className="text-[11px] leading-tight text-muted-foreground">
                                    Plan, billing &amp; settings
                                </span>
                            </button>

                            <button
                                type="button"
                                role="radio"
                                tabIndex={portal === "user" ? 0 : -1}
                                aria-checked={portal === "user"}
                                data-testid="portal-select-user"
                                onClick={() => {
                                    setPortal("user");
                                    setVerifyResult(null);
                                }}
                                className={`flex flex-col items-center gap-1 rounded-sm px-3 py-3 text-center transition-colors ${
                                    portal === "user"
                                        ? "bg-card text-foreground shadow-sm ring-1 ring-emerald-600/80 dark:ring-emerald-500"
                                        : "text-muted-foreground hover:bg-card/60 hover:text-foreground"
                                }`}
                            >
                                <Users
                                    className={`h-4 w-4 ${
                                        portal === "user"
                                            ? "text-emerald-600 dark:text-emerald-400"
                                            : "text-muted-foreground"
                                    }`}
                                />
                                <span className="text-sm font-medium">User</span>
                                <span className="text-[11px] leading-tight text-muted-foreground">
                                    Direct workspace (no billing)
                                </span>
                            </button>
                        </div>
                    </div>

                    {/* Role context note */}
                    <div className="flex items-start gap-2 rounded-md border border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
                        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span>
                            {portal === "admin"
                                ? "Admin portal lets workspace owners manage subscriptions, payments, team roles, and product settings."
                                : "User portal skips all payment/pricing screens and opens only the features configured by your Admin."}
                        </span>
                    </div>

                    {/* Server verification mismatch banner */}
                    {verifyResult?.roleMismatch && (
                        <div
                            role="alert"
                            className="rounded-md border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                        >
                            <div className="flex items-start gap-2">
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                <div className="space-y-2">
                                    <p className="font-medium leading-snug">
                                        {verifyResult.message}
                                    </p>
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        className="h-8 border-amber-400 bg-white text-xs text-amber-950 hover:bg-amber-100/50 dark:bg-amber-950 dark:text-amber-100"
                                        onClick={() =>
                                            router.push(
                                                verifyResult.redirectTo === "/admin"
                                                    ? "/admin"
                                                    : "/invoices"
                                            )
                                        }
                                    >
                                        Continue to{" "}
                                        {verifyResult.redirectTo === "/admin"
                                            ? "Admin Panel"
                                            : "Workspace"}
                                        <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                                    </Button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Action section */}
                    <div className="space-y-3">
                        {isPending ? (
                            <div className="flex h-10 items-center justify-center rounded-md border border-border bg-muted/40">
                                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                            </div>
                        ) : !session?.user ? (
                            <div className="space-y-3">
                                <div className="rounded-md border border-border bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
                                    <p className="font-medium text-foreground">
                                        Privacy Notice (v{PRIVACY_NOTICE_VERSION})
                                    </p>
                                    <p className="mt-1">
                                        Sign-in collects your Google name, email, and
                                        verification status to authenticate your workspace
                                        and check entitlements. Stored securely in India
                                        with zero ads or selling. Free-tier invoices stay
                                        local on your device.
                                    </p>
                                    <label className="mt-2.5 flex cursor-pointer items-start gap-2 text-foreground">
                                        <input
                                            type="checkbox"
                                            className="mt-0.5 h-3.5 w-3.5 rounded border-border accent-emerald-600"
                                            checked={privacyConsent}
                                            onChange={(e) => setPrivacyConsent(e.target.checked)}
                                            data-testid="login-privacy-consent"
                                        />
                                        <span>
                                            I have read the{" "}
                                            <Link
                                                href="/privacy"
                                                className="font-medium text-emerald-700 underline underline-offset-2 dark:text-emerald-400"
                                            >
                                                Privacy Notice
                                            </Link>{" "}
                                            and{" "}
                                            <Link
                                                href="/terms"
                                                className="font-medium text-emerald-700 underline underline-offset-2 dark:text-emerald-400"
                                            >
                                                Terms
                                            </Link>{" "}
                                            and consent to this processing.
                                        </span>
                                    </label>
                                </div>
                            <Button
                                type="button"
                                variant="brand"
                                disabled={googleLoading || !privacyConsent}
                                onClick={() => void handleGoogleSignIn()}
                                className="h-10 w-full gap-2.5 text-sm font-medium"
                            >
                                {googleLoading ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <span className="rounded-full bg-white p-0.5">
                                        <GoogleMark />
                                    </span>
                                )}
                                {googleLoading
                                    ? "Opening Google…"
                                    : `Continue as ${portal === "admin" ? "Admin" : "User"} with Google`}
                            </Button>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs dark:border-emerald-900 dark:bg-emerald-950/40">
                                    <div className="flex min-w-0 items-center gap-2">
                                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                        <span className="truncate font-medium text-emerald-900 dark:text-emerald-200">
                                            {session.user.email}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => void handleSignOut()}
                                        className="inline-flex shrink-0 items-center gap-1 font-medium text-emerald-800 hover:underline dark:text-emerald-300"
                                    >
                                        <LogOut className="h-3 w-3" />
                                        Sign out
                                    </button>
                                </div>

                                <Button
                                    type="button"
                                    variant="brand"
                                    disabled={verifying}
                                    onClick={() => void handleVerifyRoleAndEnter(portal)}
                                    className="h-10 w-full gap-2 text-sm font-medium"
                                >
                                    {verifying ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                        <ArrowRight className="h-4 w-4" />
                                    )}
                                    {verifying
                                        ? "Verifying workspace role…"
                                        : `Enter ${portal === "admin" ? "Admin Portal" : "User Workspace"}`}
                                </Button>
                            </div>
                        )}
                    </div>

                    <p className="text-center text-[11px] text-muted-foreground">
                        This selector is a portal preference only — authorization is
                        always enforced server-side via RBAC.{" "}
                        <Link href="/" className="underline underline-offset-2 hover:text-foreground">
                            Back to builder
                        </Link>
                    </p>
                </CardContent>
            </Card>
        </main>
    );
}
