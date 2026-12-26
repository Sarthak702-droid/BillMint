"use client";

import { useCallback, useEffect, useState } from "react";
import {
    AlertTriangle,
    CheckCircle2,
    Download,
    FileArchive,
    FileJson,
    Loader2,
    ShieldCheck,
    Trash2,
} from "lucide-react";

import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/use-toast";
import { Link } from "@/i18n/navigation";
import { signOut, useSession } from "@/lib/auth-client";
import {
    CONSENT_PURPOSE_LABELS,
    PRIVACY_NOTICE_VERSION,
    type ConsentPurpose,
} from "@/lib/legal";
import { syncEntitlementFromServer } from "@/lib/proStore";

type ConsentLogDto = {
    id: string;
    noticeVersion: string;
    purpose: ConsentPurpose;
    action: "granted" | "withdrawn";
    accepted: boolean;
    source: string;
    createdAt: string;
};

type DataPrivacySectionProps = {
    compact?: boolean;
};

function formatTimestamp(iso: string): string {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

async function wipeLocalBrowserVault(): Promise<void> {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.clear();
    } catch {
        // Ignore restricted storage errors
    }
    try {
        if (window.indexedDB) {
            await new Promise<void>((resolve) => {
                const req = window.indexedDB.deleteDatabase("billmint-secure");
                req.onsuccess = () => resolve();
                req.onerror = () => resolve();
                req.onblocked = () => resolve();
            });
        }
    } catch {
        // Ignore
    }
}

export default function DataPrivacySection({
    compact = false,
}: DataPrivacySectionProps) {
    const { data: session, isPending } = useSession();
    const userId = session?.user?.id ?? null;

    const [exportingFormat, setExportingFormat] = useState<"json" | "zip" | null>(
        null
    );
    const [consentLogs, setConsentLogs] = useState<ConsentLogDto[]>([]);
    const [consentLoading, setConsentLoading] = useState(false);
    const [consentUnavailable, setConsentUnavailable] = useState(false);

    const [deleteOpen, setDeleteOpen] = useState(false);
    const [confirmText, setConfirmText] = useState("");
    const [ackPermanent, setAckPermanent] = useState(false);
    const [wipeLocal, setWipeLocal] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [deletedSummary, setDeletedSummary] = useState<string | null>(null);

    const loadConsentLogs = useCallback(async () => {
        if (!userId) return;
        setConsentLoading(true);
        try {
            const res = await fetch("/api/consent", { cache: "no-store" });
            const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                logs?: ConsentLogDto[];
                unavailable?: boolean;
            };
            if (res.ok && data.ok) {
                setConsentLogs(data.logs ?? []);
                setConsentUnavailable(Boolean(data.unavailable));
            }
        } catch {
            // Non-blocking
        } finally {
            setConsentLoading(false);
        }
    }, [userId]);

    useEffect(() => {
        if (!userId) {
            setConsentLogs([]);
            return;
        }
        void loadConsentLogs();
    }, [userId, loadConsentLogs]);

    const handleExport = async (format: "json" | "zip") => {
        if (!userId || exportingFormat) return;
        setExportingFormat(format);
        try {
            const res = await fetch(`/api/account/export?format=${format}`, {
                method: "GET",
                cache: "no-store",
                headers: { "x-billmint-user-id": userId },
            });
            if (!res.ok) {
                const err = (await res.json().catch(() => ({}))) as {
                    error?: string;
                };
                toast({
                    variant: "destructive",
                    title: "Export failed",
                    description:
                        err.error ?? "Could not export your account data right now.",
                });
                return;
            }

            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const dateStamp = new Date().toISOString().slice(0, 10);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = `billmint-data-export-${dateStamp}.${format}`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);

            toast({
                title: `Data exported (${format.toUpperCase()})`,
                description:
                    "Your server-stored BillMint data has been downloaded.",
            });
        } catch {
            toast({
                variant: "destructive",
                title: "Network error",
                description: "Please try exporting again in a moment.",
            });
        } finally {
            setExportingFormat(null);
        }
    };

    const handleDeleteAccount = async () => {
        if (!userId || deleting) return;
        if (confirmText !== "DELETE" || !ackPermanent) return;

        setDeleting(true);
        try {
            const res = await fetch("/api/account/delete", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "x-billmint-user-id": userId,
                },
                body: JSON.stringify({
                    confirmText: "DELETE",
                    acknowledgePermanent: true,
                }),
            });

            const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                error?: string;
                erasedAt?: string;
                counts?: Record<string, number>;
            };

            if (!res.ok || !data.ok) {
                toast({
                    variant: "destructive",
                    title: "Deletion failed",
                    description:
                        data.error ??
                        "Could not complete account erasure. Please contact privacy@billmint.in.",
                });
                return;
            }

            if (wipeLocal) {
                await wipeLocalBrowserVault();
            }

            await signOut().catch(() => undefined);
            await syncEntitlementFromServer().catch(() => undefined);

            setDeleteOpen(false);
            setConfirmText("");
            setAckPermanent(false);
            setWipeLocal(false);
            setDeletedSummary(
                `Your cloud account data was permanently erased on ${formatTimestamp(
                    data.erasedAt ?? new Date().toISOString()
                )}. Statutory tax/billing rows and 12-month security logs remain anonymized as required by law.`
            );

            toast({
                title: "Account & cloud data deleted",
                description:
                    "You have been signed out and your operational data has been permanently erased.",
            });
        } catch {
            toast({
                variant: "destructive",
                title: "Network error",
                description:
                    "Could not reach the server to delete your account. Please retry.",
            });
        } finally {
            setDeleting(false);
        }
    };

    if (isPending) {
        return (
            <div className="rounded-lg border border-border bg-card p-6">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Checking privacy controls…
                </div>
            </div>
        );
    }

    return (
        <section
            id="your-data"
            className="rounded-lg border border-border bg-card p-6"
            data-testid="dpdp-data-privacy-section"
        >
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                    <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <div>
                        <h2 className="text-base font-semibold text-foreground">
                            Privacy &amp; Your Data Rights (DPDP Rule 11)
                        </h2>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            Notice v{PRIVACY_NOTICE_VERSION} · Export your server data or
                            permanently erase your cloud account anytime.{" "}
                            <Link
                                href="/privacy"
                                className="font-medium text-emerald-700 underline underline-offset-2 dark:text-emerald-400"
                            >
                                Read Privacy Notice
                            </Link>
                        </p>
                    </div>
                </div>
                <Badge variant="outline" className="text-[11px]">
                    Zero-login Free data stays local
                </Badge>
            </div>

            {deletedSummary && (
                <div
                    role="status"
                    className="mt-4 flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
                >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <p>{deletedSummary}</p>
                </div>
            )}

            {!userId ? (
                <div className="mt-4 rounded-md border border-border bg-muted/40 p-4 text-xs text-muted-foreground">
                    <p className="font-medium text-foreground">
                        You are not signed in.
                    </p>
                    <p className="mt-1 leading-relaxed">
                        If you only use BillMint Free, no personal data or invoices are
                        stored on our servers — everything stays AES-256 encrypted in
                        your browser. To export or delete synced cloud data,{" "}
                        <Link
                            href="/login"
                            className="font-medium text-emerald-700 underline underline-offset-2 dark:text-emerald-400"
                        >
                            sign in first
                        </Link>
                        .
                    </p>
                </div>
            ) : (
                <div className="mt-4 space-y-5">
                    {/* Data Export */}
                    <div className="flex flex-col gap-3 rounded-md border border-border bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                                <Download className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                Download My Data
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                                Includes synced invoices, brands, recurring rules, reminder
                                logs, billing receipts, consent proof, and audit logs.
                            </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={exportingFormat !== null}
                                onClick={() => void handleExport("json")}
                                data-testid="export-account-json"
                            >
                                {exportingFormat === "json" ? (
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <FileJson className="mr-1.5 h-3.5 w-3.5" />
                                )}
                                Export JSON
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={exportingFormat !== null}
                                onClick={() => void handleExport("zip")}
                                data-testid="export-account-zip"
                            >
                                {exportingFormat === "zip" ? (
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <FileArchive className="mr-1.5 h-3.5 w-3.5" />
                                )}
                                Export ZIP
                            </Button>
                        </div>
                    </div>

                    {/* Consent Proof History */}
                    {!compact && (
                        <div className="rounded-md border border-border p-4">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-sm font-medium text-foreground">
                                    Consent History (Rule 3 Proof)
                                </p>
                                <span className="text-[11px] text-muted-foreground">
                                    Append-only log
                                </span>
                            </div>
                            {consentLoading ? (
                                <p className="mt-2 text-xs text-muted-foreground">
                                    Loading consent records…
                                </p>
                            ) : consentUnavailable ? (
                                <p className="mt-2 text-xs text-muted-foreground">
                                    Consent log table populates once migration{" "}
                                    <code>0013_dpdp_compliance.sql</code> is applied.
                                </p>
                            ) : consentLogs.length === 0 ? (
                                <p className="mt-2 text-xs text-muted-foreground">
                                    No consent events recorded yet for this account.
                                </p>
                            ) : (
                                <div className="mt-3 max-h-44 space-y-2 overflow-y-auto pr-1 text-xs">
                                    {consentLogs.map((entry) => (
                                        <div
                                            key={entry.id}
                                            className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/70 bg-muted/20 px-3 py-2"
                                        >
                                            <div className="min-w-0">
                                                <p className="font-medium text-foreground">
                                                    {CONSENT_PURPOSE_LABELS[entry.purpose] ??
                                                        entry.purpose}
                                                </p>
                                                <p className="text-[11px] text-muted-foreground">
                                                    v{entry.noticeVersion} · {entry.source} ·{" "}
                                                    {formatTimestamp(entry.createdAt)}
                                                </p>
                                            </div>
                                            <Badge
                                                variant={
                                                    entry.action === "withdrawn"
                                                        ? "destructive"
                                                        : "secondary"
                                                }
                                                className="text-[10px] uppercase"
                                            >
                                                {entry.action}
                                            </Badge>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Danger Zone — Hard Delete */}
                    <div className="flex flex-col gap-3 rounded-md border border-rose-200 bg-rose-50/50 p-4 dark:border-rose-900 dark:bg-rose-950/30 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <p className="flex items-center gap-1.5 text-sm font-medium text-rose-900 dark:text-rose-200">
                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                Delete My Account &amp; Cloud Data
                            </p>
                            <p className="mt-0.5 text-xs text-rose-800/80 dark:text-rose-300/80">
                                Permanently hard-deletes cloud invoices, snapshots, brands,
                                recurring rules, reminders, team links, and waitlist entry.
                                Tax/billing records &amp; 12-month security logs remain
                                anonymized per law.
                            </p>
                        </div>
                        <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            className="shrink-0"
                            onClick={() => setDeleteOpen(true)}
                            data-testid="open-delete-account-dialog"
                        >
                            <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                            Delete Account
                        </Button>
                    </div>
                </div>
            )}

            <AlertDialog
                open={deleteOpen}
                onOpenChange={(open) => {
                    if (!deleting) {
                        setDeleteOpen(open);
                        if (!open) {
                            setConfirmText("");
                            setAckPermanent(false);
                            setWipeLocal(false);
                        }
                    }
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle className="flex items-center gap-2 text-destructive">
                            <Trash2 className="h-5 w-5" />
                            Permanently delete your BillMint account?
                        </AlertDialogTitle>
                        <AlertDialogDescription asChild>
                            <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                                <p>
                                    This action{" "}
                                    <strong className="text-foreground">
                                        hard-deletes
                                    </strong>{" "}
                                    all operational cloud data tied to{" "}
                                    <span className="font-medium text-foreground">
                                        {session?.user?.email}
                                    </span>{" "}
                                    — synced invoices, business snapshots, brand profiles,
                                    recurring schedules, reminder logs, support tickets,
                                    team links, and waitlist signups.
                                </p>
                                <p>
                                    Active paid licenses bound to this account are
                                    immediately revoked. Statutory tax/billing rows (
                                    <code>payment_orders</code>) and 12-month security audit
                                    logs are retained with personal identifiers scrubbed.
                                </p>
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>

                    <div className="space-y-4 py-2">
                        <label className="flex cursor-pointer items-start gap-2.5 text-xs">
                            <input
                                type="checkbox"
                                className="mt-0.5 h-4 w-4 rounded border-border accent-rose-600"
                                checked={ackPermanent}
                                onChange={(e) => setAckPermanent(e.target.checked)}
                                data-testid="delete-ack-checkbox"
                            />
                            <span className="text-foreground">
                                I understand this erasure is permanent and I have exported
                                any invoices I need for GST/tax filing.
                            </span>
                        </label>

                        <label className="flex cursor-pointer items-start gap-2.5 text-xs">
                            <input
                                type="checkbox"
                                className="mt-0.5 h-4 w-4 rounded border-border accent-emerald-600"
                                checked={wipeLocal}
                                onChange={(e) => setWipeLocal(e.target.checked)}
                            />
                            <span className="text-muted-foreground">
                                Also wipe local browser-only drafts &amp; saved invoices on
                                this device (optional).
                            </span>
                        </label>

                        <div className="space-y-1.5">
                            <Label htmlFor="delete-confirm-input" className="text-xs">
                                Type <code className="font-bold text-destructive">DELETE</code>{" "}
                                to confirm
                            </Label>
                            <Input
                                id="delete-confirm-input"
                                value={confirmText}
                                onChange={(e) => setConfirmText(e.target.value)}
                                placeholder="DELETE"
                                autoComplete="off"
                                disabled={deleting}
                                data-testid="delete-confirm-input"
                            />
                        </div>
                    </div>

                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
                        <Button
                            type="button"
                            variant="destructive"
                            disabled={
                                deleting || confirmText !== "DELETE" || !ackPermanent
                            }
                            onClick={() => void handleDeleteAccount()}
                            data-testid="confirm-delete-account-btn"
                        >
                            {deleting ? (
                                <>
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                    Deleting…
                                </>
                            ) : (
                                "Permanently Delete"
                            )}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </section>
    );
}
