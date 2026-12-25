"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";

// ShadCn
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/use-toast";

// Helpers
import { formatINR } from "@/lib/helpers";
import { isValidUpiId } from "@/lib/indianStates";
import { buildUpiEmbedUrl } from "@/lib/upiEmbed";

// Icons
import {
    ArrowLeft,
    ArrowRight,
    Check,
    CheckCircle2,
    Copy,
    Download,
    QrCode,
} from "lucide-react";

export default function UpiQrGeneratorClient({ locale }: { locale: string }) {
    const [upiId, setUpiId] = useState("studio@okaxis");
    const [payeeName, setPayeeName] = useState("BillMint Studio");
    const [rawAmount, setRawAmount] = useState("2500");
    const [note, setNote] = useState("Invoice payment");
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const amountParam = params.get("amount");
        if (amountParam !== null) {
            const parsed = parseFloat(amountParam);
            if (Number.isFinite(parsed) && parsed >= 0) {
                setRawAmount(String(parsed));
            }
        }
    }, []);

    const qrContainerRef = useRef<HTMLDivElement | null>(null);

    const validUpi = isValidUpiId(upiId.trim());
    const parsedAmount = parseFloat(rawAmount);
    const hasAmount = Number.isFinite(parsedAmount) && parsedAmount > 0;

    const embedHref = useMemo(
        () =>
            buildUpiEmbedUrl(locale, {
                upiId,
                payeeName,
                amount: hasAmount ? parsedAmount : undefined,
                note,
            }),
        [locale, upiId, payeeName, hasAmount, parsedAmount, note]
    );

    const upiUri = useMemo(() => {
        const cleanUpi = upiId.trim();
        if (!isValidUpiId(cleanUpi)) return "";
        const params = new URLSearchParams({
            pa: cleanUpi,
            pn: payeeName.trim() || cleanUpi,
            cu: "INR",
        });
        if (hasAmount) {
            params.set("am", parsedAmount.toFixed(2));
        }
        if (note.trim()) {
            params.set("tn", note.trim());
        }
        return `upi://pay?${params.toString()}`;
    }, [upiId, payeeName, hasAmount, parsedAmount, note]);

    const handleDownloadSvg = () => {
        const svgEl = qrContainerRef.current?.querySelector("svg");
        if (!svgEl) return;
        const serializer = new XMLSerializer();
        const svgText = serializer.serializeToString(svgEl);
        const blob = new Blob([svgText], {
            type: "image/svg+xml;charset=utf-8",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const safeName = (payeeName.trim() || "upi-qr")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-");
        a.href = url;
        a.download = `billmint-${safeName}.svg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        toast({
            title: "SVG downloaded",
            description: "Ready to embed on invoices, decks, or receipts.",
        });
    };

    const handleCopyLink = async () => {
        if (!upiUri) return;
        try {
            await navigator.clipboard.writeText(upiUri);
            setCopied(true);
            toast({
                title: "UPI link copied",
                description: "Share it on WhatsApp or email for instant payment.",
            });
            setTimeout(() => setCopied(false), 1800);
        } catch {
            toast({
                title: "Copy failed",
                description: "Please copy the link manually.",
                variant: "destructive",
            });
        }
    };

    return (
        <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
            <Link
                href={`/${locale}/tools`}
                className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
                <ArrowLeft className="h-4 w-4" />
                Back to Free Tools
            </Link>

            <div className="mb-8 flex flex-col gap-2">
                <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                        <QrCode className="h-5 w-5" />
                    </span>
                    <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                        UPI QR Code Generator
                    </h1>
                </div>
                <p className="text-sm text-muted-foreground sm:text-base">
                    Generate a crisp, scannable NPCI UPI QR code in seconds.
                    Works with GPay, PhonePe, Paytm, and BHIM — zero login.
                </p>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
                {/* Inputs */}
                <div className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-6 md:col-span-7">
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                            <Label htmlFor="upi-id">UPI ID *</Label>
                            {validUpi && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300">
                                    <CheckCircle2 className="h-3 w-3" />
                                    Valid UPI ID
                                </span>
                            )}
                        </div>
                        <Input
                            id="upi-id"
                            value={upiId}
                            onChange={(e) => setUpiId(e.target.value)}
                            placeholder="yourname@okaxis"
                        />
                        {upiId.trim().length > 0 && !validUpi && (
                            <p className="text-xs text-destructive">
                                Enter a valid UPI ID (e.g. name@okaxis,
                                shop@ybl).
                            </p>
                        )}
                    </div>

                    <div className="flex flex-col gap-2">
                        <Label htmlFor="payee-name">Payee Name</Label>
                        <Input
                            id="payee-name"
                            value={payeeName}
                            onChange={(e) => setPayeeName(e.target.value)}
                            placeholder="Your name or business"
                        />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="flex flex-col gap-2">
                            <Label htmlFor="upi-amount">
                                Amount in ₹ (optional)
                            </Label>
                            <Input
                                id="upi-amount"
                                type="number"
                                min="0"
                                step="any"
                                inputMode="decimal"
                                value={rawAmount}
                                onChange={(e) => setRawAmount(e.target.value)}
                                placeholder="Leave blank for open amount"
                                className="tabular-nums"
                            />
                        </div>

                        <div className="flex flex-col gap-2">
                            <Label htmlFor="upi-note">Note (optional)</Label>
                            <Input
                                id="upi-note"
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                                placeholder="e.g. Invoice BM/26-27/001"
                            />
                        </div>
                    </div>

                    {upiUri && (
                        <div className="rounded-lg border border-border bg-muted/40 p-3">
                            <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                                Generated upi://pay Link
                            </p>
                            <p className="break-all font-mono text-xs text-foreground">
                                {upiUri}
                            </p>
                        </div>
                    )}
                </div>

                {/* QR Preview Card */}
                <div className="flex flex-col items-center justify-between gap-5 rounded-2xl border border-border bg-card p-6 text-center shadow-sm md:col-span-5">
                    <div className="flex w-full flex-col items-center gap-3">
                        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                            Scan &amp; Pay via UPI
                        </p>

                        <div
                            ref={qrContainerRef}
                            className="flex h-52 w-52 items-center justify-center rounded-2xl border border-border bg-white p-4 shadow-sm"
                        >
                            {upiUri ? (
                                <QRCodeSVG
                                    value={upiUri}
                                    size={176}
                                    level="M"
                                    includeMargin={false}
                                />
                            ) : (
                                <p className="text-xs text-slate-500">
                                    Enter a valid UPI ID to generate QR
                                </p>
                            )}
                        </div>

                        <div>
                            <p className="text-sm font-semibold text-foreground">
                                {payeeName.trim() || upiId.trim() || "UPI Payee"}
                            </p>
                            {hasAmount && (
                                <p className="mt-0.5 text-lg font-bold tabular-nums text-foreground">
                                    {formatINR(parsedAmount)}
                                </p>
                            )}
                            <p className="mt-1 text-[11px] text-muted-foreground">
                                GPay • PhonePe • Paytm • BHIM
                            </p>
                        </div>
                    </div>

                    <div className="flex w-full flex-col gap-2">
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                disabled={!upiUri}
                                onClick={handleDownloadSvg}
                                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:border-emerald-500/50 hover:text-emerald-700 disabled:pointer-events-none disabled:opacity-50 dark:hover:text-emerald-400"
                            >
                                <Download className="h-3.5 w-3.5" />
                                Download SVG
                            </button>
                            <button
                                type="button"
                                disabled={!upiUri}
                                onClick={handleCopyLink}
                                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:border-emerald-500/50 hover:text-emerald-700 disabled:pointer-events-none disabled:opacity-50 dark:hover:text-emerald-400"
                            >
                                {copied ? (
                                    <>
                                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                                        Copied
                                    </>
                                ) : (
                                    <>
                                        <Copy className="h-3.5 w-3.5" />
                                        Copy Link
                                    </>
                                )}
                            </button>
                        </div>

                        {embedHref ? (
                            <Link
                                href={embedHref}
                                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                            >
                                Embed QR in GST Invoice
                                <ArrowRight className="h-4 w-4" />
                            </Link>
                        ) : (
                            <button
                                type="button"
                                disabled
                                className="inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-lg bg-emerald-700/50 px-4 py-2.5 text-sm font-semibold text-white opacity-60 dark:bg-emerald-600/50"
                            >
                                Embed QR in GST Invoice
                                <ArrowRight className="h-4 w-4" />
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </main>
    );
}
