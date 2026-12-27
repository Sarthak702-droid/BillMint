"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
    Check,
    Copy,
    ExternalLink,
    Eye,
    Link2,
    Loader2,
    Lock,
    MessageCircle,
    RefreshCw,
    Smartphone,
    Trash2,
    Zap,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/use-toast";
import { useEntitlement } from "@/hooks/useEntitlement";
import type { PaymentStatus } from "@/lib/invoiceTracker";
import {
    buildWhatsAppLiveLinkUrl,
    createOrUpdatePaymentLink,
    fetchWorkspacePaymentLinks,
    formatRelativeViewTime,
    revokePaymentLink,
    type PaymentLinkSummary,
} from "@/lib/paymentLink";
import type { InvoiceType } from "@/types";

const ProModal = dynamic(
    () => import("@/app/components/modals/pro/ProModal"),
    { ssr: false }
);

export type LiveLinkModalProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    invoice: InvoiceType | null;
    paymentStatus?: PaymentStatus;
    paidAmount?: number;
    existingLink?: PaymentLinkSummary | null;
    onLinkUpdated?: (link: PaymentLinkSummary) => void;
    onLinkRevoked?: (slug: string, invoiceNumber: string) => void;
    onOpenProModal?: () => void;
};

export default function LiveLinkModal({
    open,
    onOpenChange,
    invoice,
    paymentStatus,
    paidAmount,
    existingLink = null,
    onLinkUpdated,
    onLinkRevoked,
    onOpenProModal,
}: LiveLinkModalProps) {
    const { capabilities, boundUserId, workspaceOwnerId, authenticated } = useEntitlement();
    const hasAccess = Boolean(capabilities.live_payment_links);

    const [link, setLink] = useState<PaymentLinkSummary | null>(existingLink);
    const [loading, setLoading] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [revoking, setRevoking] = useState(false);
    const [confirmRevoke, setConfirmRevoke] = useState(false);
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [proModalOpen, setProModalOpen] = useState(false);

    const activeInvoiceNo = invoice?.details?.invoiceNumber?.trim() || "";
    const scopeKey = `${workspaceOwnerId ?? boundUserId ?? "anon"}:${boundUserId ?? "anon"}:${activeInvoiceNo}`;
    const scopeKeyRef = useRef(scopeKey);
    const opSeqRef = useRef(0);
    const isBusyRef = useRef(false);
    const onLinkUpdatedRef = useRef(onLinkUpdated);
    const onLinkRevokedRef = useRef(onLinkRevoked);
    onLinkUpdatedRef.current = onLinkUpdated;
    onLinkRevokedRef.current = onLinkRevoked;

    useEffect(() => {
        scopeKeyRef.current = scopeKey;
        opSeqRef.current += 1;
        isBusyRef.current = false;
        setLoading(false);
        setRefreshing(false);
        setRevoking(false);
        setConfirmRevoke(false);
        setError(null);
        setLink(null);
        return () => {
            opSeqRef.current += 1;
            isBusyRef.current = false;
        };
    }, [scopeKey]);

    useEffect(() => {
        // Sync updated parent summary without invalidating active revoke/sync/refresh ops.
        if (isBusyRef.current) return;
        if (existingLink && existingLink.invoiceNumber === activeInvoiceNo) {
            setLink(existingLink);
        } else if (!existingLink) {
            setLink(null);
        }
    }, [existingLink, activeInvoiceNo]);

    const generateOrSync = useCallback(
        async (targetInvoice: InvoiceType) => {
            if (isBusyRef.current) return;
            const requestScope = scopeKeyRef.current;
            const requestSeq = ++opSeqRef.current;
            isBusyRef.current = true;
            setLoading(true);
            setError(null);
            try {
                const res = await createOrUpdatePaymentLink({
                    invoice: targetInvoice,
                    paymentStatus,
                    paidAmount,
                    expectedUserId: boundUserId,
                });
                if (
                    requestScope !== scopeKeyRef.current ||
                    requestSeq !== opSeqRef.current
                ) {
                    return;
                }
                if (!res.ok) {
                    setError(res.error);
                    toast({
                        variant: "destructive",
                        title: "Could not sync live link",
                        description: res.error,
                    });
                    return;
                }
                setLink(res.link);
                onLinkUpdatedRef.current?.(res.link);
            } finally {
                if (requestSeq === opSeqRef.current) {
                    isBusyRef.current = false;
                    setLoading(false);
                }
            }
        },
        [paymentStatus, paidAmount, boundUserId]
    );

    useEffect(() => {
        if (!open) {
            setConfirmRevoke(false);
            setError(null);
            return;
        }
        if (!hasAccess || !authenticated || !invoice) return;
        const invoiceNumber = invoice.details?.invoiceNumber?.trim();
        if (!invoiceNumber) {
            setError("Add an invoice number first to generate a live payment link.");
            return;
        }
        if (!existingLink) {
            void generateOrSync(invoice);
        }
    }, [open, hasAccess, authenticated, invoice, existingLink, generateOrSync]);

    const handleRefreshStats = async () => {
        if (!link || refreshing || isBusyRef.current) return;
        const requestScope = scopeKeyRef.current;
        const requestSeq = ++opSeqRef.current;
        const targetSlug = link.slug;
        isBusyRef.current = true;
        setRefreshing(true);
        try {
            const res = await fetchWorkspacePaymentLinks({
                expectedUserId: boundUserId,
            });
            if (
                requestScope !== scopeKeyRef.current ||
                requestSeq !== opSeqRef.current
            ) {
                return;
            }
            if (!res.ok) {
                toast({
                    variant: "destructive",
                    title: "Could not refresh stats",
                    description: res.error,
                });
                return;
            }
            const fresh = res.links.find((item) => item.slug === targetSlug);
            if (fresh) {
                setLink(fresh);
                onLinkUpdatedRef.current?.(fresh);
            }
        } finally {
            if (requestSeq === opSeqRef.current) {
                isBusyRef.current = false;
                setRefreshing(false);
            }
        }
    };

    const handleCopy = async () => {
        if (!link) return;
        try {
            await navigator.clipboard.writeText(link.liveUrl);
            setCopied(true);
            toast({
                title: "Live payment link copied",
                description: "Paste on WhatsApp or email to get paid via 1-tap UPI.",
            });
            setTimeout(() => setCopied(false), 1800);
        } catch {
            toast({
                variant: "destructive",
                title: "Copy failed",
                description: link.liveUrl,
            });
        }
    };

    const handleWhatsAppShare = () => {
        if (!link || !invoice) return;
        const url = buildWhatsAppLiveLinkUrl(invoice, link.liveUrl);
        window.open(url, "_blank", "noopener,noreferrer");
    };

    const handleRevoke = async () => {
        if (!link || revoking || isBusyRef.current) return;
        const requestScope = scopeKeyRef.current;
        const requestSeq = ++opSeqRef.current;
        const targetSlug = link.slug;
        const invNo = link.invoiceNumber;
        isBusyRef.current = true;
        setRevoking(true);
        try {
            const res = await revokePaymentLink({
                slug: targetSlug,
                expectedUserId: boundUserId,
            });
            if (
                requestScope !== scopeKeyRef.current ||
                requestSeq !== opSeqRef.current
            ) {
                return;
            }
            if (!res.ok) {
                toast({
                    variant: "destructive",
                    title: "Could not revoke link",
                    description: res.error,
                });
                return;
            }
            setLink(null);
            setConfirmRevoke(false);
            onLinkRevokedRef.current?.(targetSlug, invNo);
            toast({
                title: "Live link revoked",
                description: `The link for ${invNo} can no longer be viewed.`,
            });
            onOpenChange(false);
        } finally {
            if (requestSeq === opSeqRef.current) {
                isBusyRef.current = false;
                setRevoking(false);
            }
        }
    };

    const invoiceNo = invoice?.details?.invoiceNumber?.trim() || "Invoice";

    return (
        <>
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Link2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                            1-Click Live Payment Link
                        </DialogTitle>
                        <DialogDescription>
                            Send a clean, mobile-ready link for{" "}
                            <span className="font-medium text-foreground">{invoiceNo}</span>{" "}
                            with GPay / PhonePe / Paytm 1-tap buttons and live view tracking.
                        </DialogDescription>
                    </DialogHeader>

                    {!hasAccess || !authenticated ? (
                        <div className="space-y-4 pt-1">
                            {authenticated && link && (
                                <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 dark:border-amber-900 dark:bg-amber-950/30">
                                    <p className="text-xs font-medium text-amber-900 dark:text-amber-200">
                                        An existing live link is still active for this invoice. You can revoke it anytime even without an active Pro plan.
                                    </p>
                                    <div className="flex items-center gap-2 rounded-lg border border-amber-200/80 bg-white/80 px-2.5 py-1.5 dark:border-amber-800 dark:bg-background/60">
                                        <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                                            {link.liveUrl}
                                        </span>
                                        <Button
                                            type="button"
                                            variant="destructive"
                                            size="sm"
                                            className="h-7 shrink-0 px-2.5 text-xs"
                                            disabled={revoking}
                                            onClick={() => void handleRevoke()}
                                        >
                                            {revoking ? "Revoking…" : "Revoke Link"}
                                        </Button>
                                    </div>
                                </div>
                            )}
                            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-4 dark:border-emerald-900 dark:bg-emerald-950/40">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-mono text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                                        billmint.in/i/k9x2P4mQ1z
                                    </span>
                                    <Badge
                                        variant="secondary"
                                        className="bg-emerald-600 text-[10px] text-white hover:bg-emerald-600"
                                    >
                                        <Eye className="mr-1 h-3 w-3" />
                                        Viewed 2m ago
                                    </Badge>
                                </div>
                                <p className="mt-2.5 text-xs leading-relaxed text-emerald-950/80 dark:text-emerald-100/80">
                                    Clients open a clean invoice with <strong>1-tap GPay, PhonePe &amp; Paytm</strong>{" "}
                                    buttons and PDF download. You get instant read receipts so you know
                                    the exact minute they opened the bill.
                                </p>
                            </div>

                            <ul className="space-y-2 text-xs text-muted-foreground">
                                <li className="flex items-center gap-2">
                                    <Zap className="h-3.5 w-3.5 text-emerald-600" />
                                    No PDF attachment needed — share 1 link on WhatsApp
                                </li>
                                <li className="flex items-center gap-2">
                                    <Eye className="h-3.5 w-3.5 text-emerald-600" />
                                    Know when your client opens the invoice (bot-filtered)
                                </li>
                                <li className="flex items-center gap-2">
                                    <Smartphone className="h-3.5 w-3.5 text-emerald-600" />
                                    Tracks when clients tap GPay / PhonePe / Paytm
                                </li>
                            </ul>

                            <Button
                                type="button"
                                variant="brand"
                                className="w-full"
                                onClick={() => {
                                    onOpenChange(false);
                                    if (onOpenProModal) {
                                        onOpenProModal();
                                    } else {
                                        setProModalOpen(true);
                                    }
                                }}
                            >
                                <Lock className="mr-1.5 h-4 w-4" />
                                Unlock Live Payment Links with Pro
                            </Button>
                        </div>
                    ) : loading && !link ? (
                        <div className="flex flex-col items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                            <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
                            <span>Creating live payment link…</span>
                        </div>
                    ) : error && !link ? (
                        <div className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                            <p>{error}</p>
                            {invoice && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void generateOrSync(invoice)}
                                >
                                    Retry
                                </Button>
                            )}
                        </div>
                    ) : link ? (
                        <div className="space-y-4 pt-1">
                            {error && (
                                <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                                    {error}
                                </div>
                            )}
                            {/* URL box */}
                            <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/50 p-2.5">
                                <input
                                    type="text"
                                    readOnly
                                    value={link.liveUrl}
                                    data-testid="live-link-url-input"
                                    className="min-w-0 flex-1 bg-transparent font-mono text-xs text-foreground outline-none"
                                    onFocus={(e) => e.currentTarget.select()}
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void handleCopy()}
                                >
                                    {copied ? (
                                        <>
                                            <Check className="mr-1 h-3.5 w-3.5 text-emerald-600" />
                                            Copied
                                        </>
                                    ) : (
                                        <>
                                            <Copy className="mr-1 h-3.5 w-3.5" />
                                            Copy
                                        </>
                                    )}
                                </Button>
                            </div>

                            {/* Primary WhatsApp action */}
                            <div className="grid gap-2 sm:grid-cols-2">
                                <Button
                                    type="button"
                                    variant="brand"
                                    className="w-full"
                                    onClick={handleWhatsAppShare}
                                >
                                    <MessageCircle className="mr-1.5 h-4 w-4" />
                                    Send on WhatsApp
                                </Button>
                                <Button asChild variant="outline" className="w-full">
                                    <a
                                        href={link.liveUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                    >
                                        <ExternalLink className="mr-1.5 h-4 w-4" />
                                        Preview Live Page
                                    </a>
                                </Button>
                            </div>

                            {/* View Tracking telemetry card */}
                            <div className="rounded-xl border border-border bg-card p-4">
                                <div className="flex items-center justify-between gap-2">
                                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                        Client View Tracking
                                    </p>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="h-7 px-2 text-xs"
                                        disabled={refreshing || loading || revoking}
                                        onClick={() => void handleRefreshStats()}
                                    >
                                        <RefreshCw
                                            className={`mr-1 h-3 w-3 ${
                                                refreshing ? "animate-spin" : ""
                                            }`}
                                        />
                                        Refresh
                                    </Button>
                                </div>

                                <div className="mt-3 flex flex-wrap items-center gap-2">
                                    {link.lastViewedAt ? (
                                        <Badge
                                            data-testid="live-link-viewed-badge"
                                            className="bg-emerald-600/15 text-emerald-800 hover:bg-emerald-600/20 dark:text-emerald-300"
                                        >
                                            <Eye className="mr-1 h-3 w-3" />
                                            Viewed {formatRelativeViewTime(link.lastViewedAt)} ·{" "}
                                            {link.viewCount} view{link.viewCount === 1 ? "" : "s"}
                                            {link.uniqueViewerCount > 1
                                                ? ` (${link.uniqueViewerCount} unique)`
                                                : ""}
                                        </Badge>
                                    ) : (
                                        <Badge variant="outline" className="text-muted-foreground">
                                            Not opened by client yet
                                        </Badge>
                                    )}

                                    {link.upiClickCount > 0 && (
                                        <Badge
                                            data-testid="live-link-upi-badge"
                                            className="bg-indigo-600/15 text-indigo-800 hover:bg-indigo-600/20 dark:text-indigo-300"
                                        >
                                            <Smartphone className="mr-1 h-3 w-3" />
                                            UPI tapped{" "}
                                            {link.lastUpiClickAt
                                                ? formatRelativeViewTime(link.lastUpiClickAt)
                                                : ""}{" "}
                                            ({link.upiClickCount}x)
                                        </Badge>
                                    )}
                                </div>
                            </div>

                            {/* Footer actions: sync latest edits + revoke */}
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                                {invoice && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        disabled={loading || revoking}
                                        onClick={() => void generateOrSync(invoice)}
                                    >
                                        {loading ? (
                                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                        )}
                                        Sync Latest Edits
                                    </Button>
                                )}

                                {confirmRevoke ? (
                                    <div className="flex items-center gap-2">
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => setConfirmRevoke(false)}
                                        >
                                            Cancel
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="destructive"
                                            size="sm"
                                            disabled={revoking || loading}
                                            onClick={() => void handleRevoke()}
                                        >
                                            {revoking ? "Revoking…" : "Confirm Revoke"}
                                        </Button>
                                    </div>
                                ) : (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                        disabled={loading || revoking}
                                        onClick={() => setConfirmRevoke(true)}
                                    >
                                        <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                                        Revoke Link
                                    </Button>
                                )}
                            </div>
                        </div>
                    ) : null}
                </DialogContent>
            </Dialog>

            <ProModal
                open={proModalOpen}
                onOpenChange={setProModalOpen}
                defaultPlan="pro_yearly"
                defaultBillingCycle="yearly"
                defaultFeature="Auto WhatsApp Reminders"
            />
        </>
    );
}
