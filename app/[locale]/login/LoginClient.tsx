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

import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/use-toast";
import { signIn, signOut, useSession } from "@/lib/auth-client";
import { syncEntitlementFromServer, type PortalRole } from "@/lib/proStore";

function GoogleMark() {
    return (
        <svg aria-hidden="true" className="h-4 w-4 shrink-0" viewBox="0 0 24 24">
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
        <main className="flex min-h-[calc(100dvh-10rem)] items-center justify-center bg-background px-4 py-12">
            <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-card sm:p-8">
                <div className="text-center">
                    <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        BillMint Workspace Access
                    </p>
                    <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">
                        Sign in to your portal
                    </h1>
                    <p className="mt-1.5 text-sm text-muted-foreground">
                        Select who you are below. Access &amp; billing rights are
                        strictly verified by the server.
                    </p>
                </div>

                {/* Role selector box at top ("Admin" vs "User" — verified portal hint) */}
                <div className="mt-6">
                    <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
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
                        className="grid grid-cols-2 gap-2.5 rounded-xl border border-border bg-muted/50 p-1.5"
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
                            className={`flex flex-col items-center gap-1 rounded-lg px-3 py-3 text-center transition-all ${
                                portal === "admin"
                                    ? "bg-card text-foreground shadow-sm ring-2 ring-emerald-600/80 dark:ring-emerald-500"
                                    : "text-muted-foreground hover:bg-card/60 hover:text-foreground"
                            }`}
                        >
                            <ShieldCheck
                                className={`h-5 w-5 ${
                                    portal === "admin"
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : "text-muted-foreground"
                                }`}
                            />
                            <span className="text-sm font-semibold">Admin</span>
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
                            className={`flex flex-col items-center gap-1 rounded-lg px-3 py-3 text-center transition-all ${
                                portal === "user"
                                    ? "bg-card text-foreground shadow-sm ring-2 ring-emerald-600/80 dark:ring-emerald-500"
                                    : "text-muted-foreground hover:bg-card/60 hover:text-foreground"
                            }`}
                        >
                            <Users
                                className={`h-5 w-5 ${
                                    portal === "user"
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : "text-muted-foreground"
                                }`}
                            />
                            <span className="text-sm font-semibold">User</span>
                            <span className="text-[11px] leading-tight text-muted-foreground">
                                Direct workspace (no billing)
                            </span>
                        </button>
                    </div>
                </div>

                {/* Role context note */}
                <div className="mt-4 flex items-start gap-2 rounded-xl border border-border/80 bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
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
                        className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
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
                                    className="h-8 border-amber-400 bg-white/80 text-xs text-amber-950 hover:bg-white dark:bg-amber-950 dark:text-amber-100"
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
                <div className="mt-6 space-y-3">
                    {isPending ? (
                        <div className="flex h-11 items-center justify-center rounded-xl border border-border bg-muted/40">
                            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                        </div>
                    ) : !session?.user ? (
                        <Button
                            type="button"
                            variant="brand"
                            disabled={googleLoading}
                            onClick={() => void handleGoogleSignIn()}
                            className="h-11 w-full gap-2.5 text-sm font-semibold"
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
                    ) : (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/40">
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
                                className="h-11 w-full gap-2 text-sm font-semibold"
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

                <p className="mt-5 text-center text-[11px] text-muted-foreground">
                    This selector is a portal preference only — authorization is
                    always enforced server-side via RBAC.{" "}
                    <Link href="/" className="underline underline-offset-2 hover:text-foreground">
                        Back to builder
                    </Link>
                </p>
            </div>
        </main>
    );
}
