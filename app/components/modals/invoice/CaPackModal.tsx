"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "next-intl";
import {
    Archive,
    CheckCircle2,
    Crown,
    Download,
    FileSpreadsheet,
    FileText,
    Loader2,
    Lock,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/use-toast";
import {
    getAvailableCaPackPeriods,
    MAX_CA_PACK_INVOICES,
    requestAndDownloadCaPack,
} from "@/lib/caPack";
import { formatINR, formatNumberWithCommas } from "@/lib/helpers";
import {
    computeTrackerSummary,
    getStoredPaymentStatus,
} from "@/lib/invoiceTracker";
import type { InvoiceType } from "@/types";

export type CaPackModalProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    invoices: InvoiceType[];
    proActive: boolean;
    onOpenProModal?: () => void;
};

function formatCurrencyTotal(amount: number, currency: string): string {
    if (currency.toUpperCase() === "INR") {
        return formatINR(amount);
    }
    return `${currency.toUpperCase()} ${formatNumberWithCommas(amount)}`;
}

export default function CaPackModal({
    open,
    onOpenChange,
    invoices,
    proActive,
    onOpenProModal,
}: CaPackModalProps) {
    const locale = useLocale();
    const [includeDrafts, setIncludeDrafts] = useState(false);
    const [selectedPeriod, setSelectedPeriod] = useState<string>("all");
    const [selectedBatchIndex, setSelectedBatchIndex] = useState<number>(0);
    const [downloading, setDownloading] = useState(false);

    const eligibleInvoices = useMemo(() => {
        if (includeDrafts) return invoices;
        return invoices.filter(
            (inv) => getStoredPaymentStatus(inv) !== "draft"
        );
    }, [invoices, includeDrafts]);

    const periods = useMemo(
        () => getAvailableCaPackPeriods(eligibleInvoices),
        [eligibleInvoices]
    );

    const draftCount = useMemo(
        () =>
            invoices.filter((inv) => getStoredPaymentStatus(inv) === "draft")
                .length,
        [invoices]
    );

    const wasOpenRef = useRef(false);
    const isMountedRef = useRef(true);
    const abortControllerRef = useRef<AbortController | null>(null);

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
            abortControllerRef.current?.abort();
        };
    }, []);

    useEffect(() => {
        if (!open) {
            wasOpenRef.current = false;
            return;
        }
        const justOpened = !wasOpenRef.current;
        wasOpenRef.current = true;

        if (justOpened) {
            const initialList = includeDrafts
                ? invoices
                : invoices.filter(
                      (inv) => getStoredPaymentStatus(inv) !== "draft"
                  );
            const initialPeriods = getAvailableCaPackPeriods(initialList);
            setSelectedPeriod(initialPeriods[0]?.key ?? "all");
            setSelectedBatchIndex(0);
        }
    }, [open, invoices, includeDrafts]);

    useEffect(() => {
        if (!open) return;
        if (
            selectedPeriod !== "all" &&
            !periods.some((p) => p.key === selectedPeriod)
        ) {
            setSelectedPeriod(periods[0]?.key ?? "all");
            setSelectedBatchIndex(0);
        }
    }, [open, periods, selectedPeriod]);

    const chosenInvoices = useMemo(() => {
        if (selectedPeriod === "all") return eligibleInvoices;
        return (
            periods.find((p) => p.key === selectedPeriod)?.invoices ??
            eligibleInvoices
        );
    }, [eligibleInvoices, periods, selectedPeriod]);

    const batches = useMemo(() => {
        const result: InvoiceType[][] = [];
        for (let i = 0; i < chosenInvoices.length; i += MAX_CA_PACK_INVOICES) {
            result.push(chosenInvoices.slice(i, i + MAX_CA_PACK_INVOICES));
        }
        return result;
    }, [chosenInvoices]);

    const totalBatches = batches.length;
    const safeBatchIndex =
        totalBatches > 0 ? Math.min(selectedBatchIndex, totalBatches - 1) : 0;

    useEffect(() => {
        if (safeBatchIndex !== selectedBatchIndex) {
            setSelectedBatchIndex(safeBatchIndex);
        }
    }, [safeBatchIndex, selectedBatchIndex]);

    const exportInvoices = useMemo(
        () => batches[safeBatchIndex] ?? [],
        [batches, safeBatchIndex]
    );

    const summary = useMemo(
        () => computeTrackerSummary(exportInvoices),
        [exportInvoices]
    );

    const batchCount = exportInvoices.length;
    const basePeriodLabel =
        selectedPeriod === "all" ? "all-invoices" : selectedPeriod;
    const batchPeriodLabel =
        totalBatches > 1
            ? `${basePeriodLabel}-part-${safeBatchIndex + 1}`
            : basePeriodLabel;

    const handleDownloadBatch = async () => {
        if (!proActive) {
            onOpenChange(false);
            onOpenProModal?.();
            return;
        }
        if (exportInvoices.length === 0) return;
        const controller = new AbortController();
        abortControllerRef.current = controller;
        setDownloading(true);
        try {
            const res = await requestAndDownloadCaPack({
                invoices: exportInvoices,
                periodLabel: batchPeriodLabel,
                locale,
                signal: controller.signal,
            });
            if (!isMountedRef.current || controller.signal.aborted) return;
            if (!res.ok) {
                toast({
                    variant: "destructive",
                    title: "CA Zip Pack failed",
                    description: res.error,
                });
                return;
            }
            toast({
                title: "CA Zip Pack downloaded",
                description: `Saved ${res.filename} (${res.count} ${res.count === 1 ? "invoice" : "invoices"}).`,
            });
            if (totalBatches <= 1) {
                onOpenChange(false);
            }
        } finally {
            if (abortControllerRef.current === controller) {
                abortControllerRef.current = null;
            }
            if (isMountedRef.current) {
                setDownloading(false);
            }
        }
    };

    const handleDownloadAllBatches = async () => {
        if (!proActive) {
            onOpenChange(false);
            onOpenProModal?.();
            return;
        }
        if (batches.length === 0) return;
        const controller = new AbortController();
        abortControllerRef.current = controller;
        setDownloading(true);
        try {
            let downloadedFiles = 0;
            for (let i = 0; i < batches.length; i++) {
                if (!isMountedRef.current || controller.signal.aborted) return;
                const label =
                    batches.length > 1
                        ? `${basePeriodLabel}-part-${i + 1}`
                        : basePeriodLabel;
                const res = await requestAndDownloadCaPack({
                    invoices: batches[i],
                    periodLabel: label,
                    locale,
                    signal: controller.signal,
                });
                if (!isMountedRef.current || controller.signal.aborted) return;
                if (!res.ok) {
                    toast({
                        variant: "destructive",
                        title: `Batch ${i + 1} of ${batches.length} failed`,
                        description: res.error,
                    });
                    return;
                }
                downloadedFiles += 1;
            }
            if (!isMountedRef.current || controller.signal.aborted) return;
            toast({
                title: "All CA Zip batches downloaded",
                description: `Downloaded ${downloadedFiles} ZIP packs covering ${chosenInvoices.length} invoices.`,
            });
            onOpenChange(false);
        } finally {
            if (abortControllerRef.current === controller) {
                abortControllerRef.current = null;
            }
            if (isMountedRef.current) {
                setDownloading(false);
            }
        }
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (downloading && !nextOpen) return;
                onOpenChange(nextOpen);
            }}
        >
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Archive className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                        Monthly CA Zip Pack
                        {!proActive && (
                            <Badge
                                variant="secondary"
                                className="ml-1 inline-flex items-center gap-1 bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300"
                            >
                                <Crown className="h-3 w-3" />
                                Pro
                            </Badge>
                        )}
                    </DialogTitle>
                    <DialogDescription>
                        Download a ready-to-file ZIP archive containing every
                        selected invoice PDF, a consolidated HSN/GST summary CSV,
                        and an invoice register for your CA.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-1">
                    {/* Period Selector */}
                    <div className="space-y-1.5">
                        <Label htmlFor="ca-pack-period">Billing Period</Label>
                        <Select
                            value={selectedPeriod}
                            onValueChange={(value) => {
                                setSelectedPeriod(value);
                                setSelectedBatchIndex(0);
                            }}
                            disabled={eligibleInvoices.length === 0}
                        >
                            <SelectTrigger id="ca-pack-period">
                                <SelectValue placeholder="Select month or all invoices" />
                            </SelectTrigger>
                            <SelectContent>
                                {periods.map((period) => (
                                    <SelectItem
                                        key={period.key}
                                        value={period.key}
                                    >
                                        {period.label} ({period.invoices.length}{" "}
                                        {period.invoices.length === 1
                                            ? "invoice"
                                            : "invoices"}
                                        )
                                    </SelectItem>
                                ))}
                                <SelectItem value="all">
                                    All Saved Invoices (
                                    {eligibleInvoices.length})
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {/* Multi-batch selector when period exceeds per-ZIP limit */}
                    {totalBatches > 1 && (
                        <div className="space-y-1.5">
                            <Label htmlFor="ca-pack-batch">
                                Export Batch (max {MAX_CA_PACK_INVOICES} per ZIP)
                            </Label>
                            <Select
                                value={String(safeBatchIndex)}
                                onValueChange={(value) =>
                                    setSelectedBatchIndex(Number(value) || 0)
                                }
                            >
                                <SelectTrigger id="ca-pack-batch">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {batches.map((batch, idx) => {
                                        const start =
                                            idx * MAX_CA_PACK_INVOICES + 1;
                                        const end = start + batch.length - 1;
                                        return (
                                            <SelectItem
                                                key={idx}
                                                value={String(idx)}
                                            >
                                                Batch {idx + 1} of {totalBatches}{" "}
                                                (Invoices {start}–{end})
                                            </SelectItem>
                                        );
                                    })}
                                </SelectContent>
                            </Select>
                        </div>
                    )}

                    {/* Drafts toggle */}
                    {draftCount > 0 && (
                        <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                            <div className="pr-3">
                                <Label
                                    htmlFor="ca-pack-include-drafts"
                                    className="text-sm font-medium"
                                >
                                    Include drafts ({draftCount})
                                </Label>
                                <p className="text-xs text-muted-foreground">
                                    Excluded by default so incomplete bills stay
                                    out of GST filings.
                                </p>
                            </div>
                            <Switch
                                id="ca-pack-include-drafts"
                                checked={includeDrafts}
                                onCheckedChange={(checked) => {
                                    setIncludeDrafts(checked);
                                    setSelectedBatchIndex(0);
                                }}
                            />
                        </div>
                    )}

                    {/* Pack Preview (visible to Free users as an iLovePDF-style preview!) */}
                    <div className="relative overflow-hidden rounded-xl border border-border bg-card p-4 text-sm">
                        <div className="flex items-center justify-between">
                            <span className="font-medium text-foreground">
                                {totalBatches > 1
                                    ? `Invoices in Batch ${safeBatchIndex + 1}`
                                    : "Ready-to-File Preview"}
                            </span>
                            <span className="font-semibold tabular-nums text-foreground">
                                {batchCount}
                                {totalBatches > 1
                                    ? ` of ${chosenInvoices.length}`
                                    : ""}
                            </span>
                        </div>

                        {summary.currencies.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground">
                                {summary.currencies.map((cur) => (
                                    <span
                                        key={cur}
                                        className="rounded-md bg-muted px-2 py-0.5 font-medium tabular-nums text-foreground"
                                    >
                                        {cur}:{" "}
                                        {formatCurrencyTotal(
                                            summary.byCurrency[cur].totalBilled,
                                            cur
                                        )}
                                    </span>
                                ))}
                            </div>
                        )}

                        {batchCount === 0 && (
                            <p className="mt-2 text-xs text-muted-foreground">
                                No non-draft invoices in this selection. Enable
                                &ldquo;Include drafts&rdquo; above if you want to
                                export drafts.
                            </p>
                        )}

                        <ul className="mt-3 space-y-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
                            <li className="flex items-center gap-2">
                                <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                <span>
                                    <code>pdfs/*.pdf</code> — {batchCount}{" "}
                                    watermark-free invoice PDF
                                    {batchCount === 1 ? "" : "s"}
                                </span>
                            </li>
                            <li className="flex items-center gap-2">
                                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                <span>
                                    <code>gst-summary.csv</code> — HSN/SAC,
                                    Taxable Value, CGST, SGST, IGST
                                </span>
                            </li>
                            <li className="flex items-center gap-2">
                                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                <span>
                                    <code>invoice-register.csv</code> &amp;{" "}
                                    <code>manifest.json</code>
                                </span>
                            </li>
                        </ul>

                        {!proActive && (
                            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/90 p-2.5 text-xs text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200">
                                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
                                <p>
                                    Your monthly pack of{" "}
                                    <strong>
                                        {batchCount} invoice
                                        {batchCount === 1 ? "" : "s"}
                                    </strong>{" "}
                                    is ready to package. Upgrade to{" "}
                                    <strong>BillMint Pro</strong> (₹1,499/yr —
                                    save 37%) to download watermark-free ZIP
                                    packs and GSTR-ready CSVs in one click.
                                </p>
                            </div>
                        )}
                    </div>

                    {/* Status row */}
                    <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs">
                        {proActive ? (
                            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Pro active — watermark-free CA Zip Pack unlocked
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                                <Lock className="h-3.5 w-3.5" />
                                Single CSV/JSON export stays free on Invoices page
                            </span>
                        )}
                    </div>
                </div>

                <DialogFooter className="flex-wrap gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => onOpenChange(false)}
                        disabled={downloading}
                    >
                        {proActive ? "Cancel" : "Close"}
                    </Button>
                    {proActive ? (
                        <>
                            {totalBatches > 1 && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() =>
                                        void handleDownloadAllBatches()
                                    }
                                    disabled={
                                        downloading ||
                                        chosenInvoices.length === 0
                                    }
                                >
                                    Download All {totalBatches} Batches
                                </Button>
                            )}
                            <Button
                                type="button"
                                variant="brand"
                                onClick={() => void handleDownloadBatch()}
                                disabled={downloading || batchCount === 0}
                            >
                                {downloading ? (
                                    <>
                                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                        Building Zip...
                                    </>
                                ) : (
                                    <>
                                        <Download className="mr-1.5 h-4 w-4" />
                                        {totalBatches > 1
                                            ? `Download Batch ${safeBatchIndex + 1}`
                                            : "Download CA Zip Pack"}
                                    </>
                                )}
                            </Button>
                        </>
                    ) : (
                        <Button
                            type="button"
                            variant="brand"
                            onClick={() => {
                                onOpenChange(false);
                                onOpenProModal?.();
                            }}
                        >
                            <Crown className="mr-1.5 h-4 w-4" />
                            Unlock CA Pack — ₹1,499/yr
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
