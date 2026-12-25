"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Building2, Download, Layers, Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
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
import { useToast } from "@/components/ui/use-toast";
import { listBrands, type BrandProfile } from "@/lib/brands";
import {
    buildBrandBucketOptions,
    getInvoiceBrandIdentity,
    MAX_BULK_CA_PACK_TOTAL_INVOICES,
    requestAndDownloadBulkCaPack,
} from "@/lib/bulkCaPack";
import {
    formatMonthKeyLabel,
    getAvailableCaPackPeriods,
    getInvoiceMonthKey,
} from "@/lib/caPack";
import type { InvoiceType } from "@/types";

type BulkCaPackModalProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    invoices: InvoiceType[];
    expectedUserId: string;
    locale?: string;
};

function currentMonthKey(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export default function BulkCaPackModal({
    open,
    onOpenChange,
    invoices,
    expectedUserId,
    locale = "en",
}: BulkCaPackModalProps) {
    const { toast } = useToast();
    const abortRef = useRef<AbortController | null>(null);

    const [savedBrands, setSavedBrands] = useState<BrandProfile[]>([]);
    const [loadingBrands, setLoadingBrands] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const datedPeriods = useMemo(
        () => getAvailableCaPackPeriods(invoices).filter((p) => p.key !== "undated"),
        [invoices]
    );

    const [selectedMonth, setSelectedMonth] = useState<string>(
        () => datedPeriods[0]?.key ?? currentMonthKey()
    );
    const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

    useEffect(() => {
        if (!open) {
            abortRef.current?.abort();
            abortRef.current = null;
            setDownloading(false);
            return;
        }
        setError(null);
        setLoadingBrands(true);
        let cancelled = false;
        void listBrands(expectedUserId).then((res) => {
            if (cancelled) return;
            if (res.ok && res.brands) {
                setSavedBrands(res.brands);
            }
            setLoadingBrands(false);
        });
        return () => {
            cancelled = true;
        };
    }, [open, expectedUserId]);

    useEffect(() => {
        if (datedPeriods.length > 0 && !datedPeriods.some((p) => p.key === selectedMonth)) {
            setSelectedMonth(datedPeriods[0].key);
        }
    }, [datedPeriods, selectedMonth]);

    const brandOptions = useMemo(
        () => buildBrandBucketOptions(invoices, selectedMonth, savedBrands),
        [invoices, selectedMonth, savedBrands]
    );

    const activeBrandKeysSignature = useMemo(
        () =>
            brandOptions
                .filter((b) => b.invoiceCount > 0)
                .map((b) => b.key)
                .sort()
                .join("\0"),
        [brandOptions]
    );

    useEffect(() => {
        setSelectedKeys(
            activeBrandKeysSignature ? activeBrandKeysSignature.split("\0") : []
        );
    }, [selectedMonth, activeBrandKeysSignature]);

    const selectedInvoices = useMemo(() => {
        if (selectedKeys.length === 0) return [];
        const keySet = new Set(selectedKeys);
        return invoices.filter((inv) => {
            if (getInvoiceMonthKey(inv) !== selectedMonth) return false;
            return keySet.has(getInvoiceBrandIdentity(inv, savedBrands).key);
        });
    }, [invoices, selectedMonth, selectedKeys, savedBrands]);

    const toggleBrandKey = (key: string) => {
        setSelectedKeys((prev) =>
            prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
        );
    };

    const handleDownload = async () => {
        if (selectedKeys.length === 0 || selectedInvoices.length === 0) {
            setError("Select at least one brand with invoices in this month.");
            return;
        }
        if (selectedInvoices.length > MAX_BULK_CA_PACK_TOTAL_INVOICES) {
            setError(
                `Selected brands have ${selectedInvoices.length} invoices (max ${MAX_BULK_CA_PACK_TOTAL_INVOICES} per ZIP). Deselect some brands and retry.`
            );
            return;
        }

        setError(null);
        setDownloading(true);
        const controller = new AbortController();
        abortRef.current = controller;

        const selectedBrandIds = brandOptions
            .filter((b) => selectedKeys.includes(b.key) && b.brandId)
            .map((b) => b.brandId as string);

        const res = await requestAndDownloadBulkCaPack({
            month: selectedMonth,
            brandKeys: selectedKeys,
            brandIds: selectedBrandIds,
            invoices: selectedInvoices,
            locale,
            expectedUserId,
            signal: controller.signal,
        });

        setDownloading(false);
        abortRef.current = null;

        if (!res.ok) {
            if (!res.aborted) {
                setError(res.error);
            }
            return;
        }

        toast({
            title: "Bulk CA Pack Downloaded",
            description: `${res.filename} · ${res.brandCount || selectedKeys.length} brand(s), ${res.invoiceCount || selectedInvoices.length} invoice(s).`,
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto overflow-x-hidden">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-lg">
                        <Layers className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                        Bulk Monthly CA Pack
                        <Badge variant="secondary" className="text-[10px]">
                            Agency
                        </Badge>
                    </DialogTitle>
                    <DialogDescription>
                        Export one organized ZIP containing per-brand PDF folders,
                        individual GST summaries, and a consolidated{" "}
                        <span className="font-mono text-xs">summary-all-brands.csv</span>.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                    <div className="space-y-1.5">
                        <Label htmlFor="bulk-ca-month">Billing Month</Label>
                        <Select
                            value={selectedMonth}
                            onValueChange={setSelectedMonth}
                            disabled={downloading}
                        >
                            <SelectTrigger id="bulk-ca-month" className="w-full sm:w-64">
                                <SelectValue placeholder="Select month" />
                            </SelectTrigger>
                            <SelectContent>
                                {datedPeriods.length === 0 ? (
                                    <SelectItem value={selectedMonth}>
                                        {formatMonthKeyLabel(selectedMonth)}
                                    </SelectItem>
                                ) : (
                                    datedPeriods.map((period) => (
                                        <SelectItem key={period.key} value={period.key}>
                                            {period.label} ({period.invoices.length})
                                        </SelectItem>
                                    ))
                                )}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="space-y-2 rounded-lg border border-border p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-medium text-foreground">
                                Brands in {formatMonthKeyLabel(selectedMonth)}
                            </span>
                            <div className="flex items-center gap-2">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-2 text-xs"
                                    onClick={() =>
                                        setSelectedKeys(
                                            brandOptions
                                                .filter((b) => b.invoiceCount > 0)
                                                .map((b) => b.key)
                                        )
                                    }
                                    disabled={downloading || brandOptions.length === 0}
                                >
                                    Select Active
                                </Button>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-2 text-xs"
                                    onClick={() => setSelectedKeys([])}
                                    disabled={downloading || selectedKeys.length === 0}
                                >
                                    Clear
                                </Button>
                            </div>
                        </div>

                        {loadingBrands ? (
                            <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                Loading workspace brands...
                            </div>
                        ) : brandOptions.length === 0 ? (
                            <p className="py-4 text-sm text-muted-foreground">
                                No invoices or saved brands found for this month yet.
                            </p>
                        ) : (
                            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                                {brandOptions.map((brand) => {
                                    const checked = selectedKeys.includes(brand.key);
                                    const empty = brand.invoiceCount === 0;
                                    return (
                                        <label
                                            key={brand.key}
                                            className={`flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm transition-colors ${
                                                checked
                                                    ? "border-emerald-500/60 bg-emerald-50/60 dark:bg-emerald-950/20"
                                                    : "border-border bg-background"
                                            } ${empty ? "opacity-60" : ""}`}
                                        >
                                            <div className="flex min-w-0 items-center gap-2.5">
                                                <input
                                                    type="checkbox"
                                                    className="h-4 w-4 shrink-0 rounded border-border accent-emerald-600"
                                                    checked={checked}
                                                    disabled={downloading || empty}
                                                    onChange={() => toggleBrandKey(brand.key)}
                                                />
                                                <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                                                <div className="min-w-0">
                                                    <p className="truncate font-medium text-foreground">
                                                        {brand.label}
                                                    </p>
                                                    {brand.gstin && (
                                                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                                                            {brand.gstin}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                            <Badge variant="outline" className="shrink-0 tabular-nums">
                                                {brand.invoiceCount}{" "}
                                                {brand.invoiceCount === 1 ? "inv" : "invs"}
                                            </Badge>
                                        </label>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {error && (
                        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                            {error}
                        </div>
                    )}

                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-xs text-muted-foreground tabular-nums">
                            {selectedKeys.length} brand(s) · {selectedInvoices.length} invoice(s) selected
                            (max {MAX_BULK_CA_PACK_TOTAL_INVOICES}/ZIP)
                        </p>
                        <Button
                            type="button"
                            variant="brand"
                            disabled={downloading || selectedInvoices.length === 0}
                            onClick={() => void handleDownload()}
                            className="w-full sm:w-auto"
                        >
                            {downloading ? (
                                <>
                                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                    Building Bulk ZIP...
                                </>
                            ) : (
                                <>
                                    <Download className="mr-1.5 h-4 w-4" />
                                    Download Bulk ZIP
                                </>
                            )}
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
