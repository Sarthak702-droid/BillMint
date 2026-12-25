"use client";

import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";

import { toast } from "@/components/ui/use-toast";
import { formatINR, formatPriceToString } from "@/lib/helpers";
import {
    ArrowLeft,
    ArrowRight,
    ArrowUpRight,
    Check,
    Copy,
    Plus,
    QrCode,
    X,
} from "lucide-react";

const PRESET_SLABS = [0, 3, 5, 12, 18, 28, 40] as const;
const COMPARISON_SLABS = [5, 12, 18, 28, 40] as const;
const QUICK_AMOUNTS = [5000, 10000, 25000, 50000, 100000] as const;

type GstCalcMode = "exclusive" | "inclusive";
type TaxSupplyMode = "intra" | "inter";

function sanitizeDecimalInput(value: string): string {
    const isNegative = /^[^\d.]*-/.test(value);
    const cleaned = value.replace(/,/g, "").replace(/[^\d.]/g, "");
    const firstDot = cleaned.indexOf(".");
    const unsigned =
        firstDot === -1
            ? cleaned
            : cleaned.slice(0, firstDot + 1) +
              cleaned.slice(firstDot + 1).replace(/\./g, "");
    return isNegative ? `-${unsigned}` : unsigned;
}

function computeGst(
    amount: number,
    rate: number,
    mode: GstCalcMode,
    supplyMode: TaxSupplyMode,
    marginPct: number
) {
    const safeAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;
    const safeRate =
        Number.isFinite(rate) && rate >= 0 ? Math.min(rate, 100) : 0;
    const safeMargin =
        Number.isFinite(marginPct) && marginPct > 0
            ? Math.min(marginPct, 500)
            : 0;

    let costBase = safeAmount;
    let profitAmount = 0;
    let taxableValue = 0;
    let totalTax = 0;
    let grandTotal = 0;

    if (mode === "exclusive") {
        profitAmount = (safeAmount * safeMargin) / 100;
        taxableValue = safeAmount + profitAmount;
        totalTax = (taxableValue * safeRate) / 100;
        grandTotal = taxableValue + totalTax;
    } else {
        grandTotal = safeAmount;
        taxableValue =
            safeRate > 0 ? safeAmount / (1 + safeRate / 100) : safeAmount;
        totalTax = grandTotal - taxableValue;
        if (safeMargin > 0) {
            costBase = taxableValue / (1 + safeMargin / 100);
            profitAmount = taxableValue - costBase;
        } else {
            costBase = taxableValue;
        }
    }

    const halfRate = safeRate / 2;
    const cgst = supplyMode === "intra" ? totalTax / 2 : 0;
    const sgst = supplyMode === "intra" ? totalTax / 2 : 0;
    const igst = supplyMode === "inter" ? totalTax : 0;

    const baseSharePct =
        grandTotal > 0 ? (taxableValue / grandTotal) * 100 : 100;
    const taxSharePct = grandTotal > 0 ? (totalTax / grandTotal) * 100 : 0;

    return {
        costBase,
        profitAmount,
        taxableValue,
        totalTax,
        grandTotal,
        halfRate,
        cgst,
        sgst,
        igst,
        baseSharePct,
        taxSharePct,
        safeRate,
        safeMargin,
    };
}

export default function GstCalculatorClient({ locale }: { locale: string }) {
    const [mode, setMode] = useState<GstCalcMode>("exclusive");
    const modeTabsBaseId = useId();
    const modeTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
    const exclTabId = `${modeTabsBaseId}-tab-exclusive`;
    const inclTabId = `${modeTabsBaseId}-tab-inclusive`;
    const modePanelId = `${modeTabsBaseId}-tabpanel`;

    const handleModeTabKeyDown = (
        e: KeyboardEvent<HTMLButtonElement>,
        index: number
    ) => {
        const modes: GstCalcMode[] = ["exclusive", "inclusive"];
        let nextIndex: number | null = null;
        if (e.key === "ArrowRight" || e.key === "ArrowDown") {
            nextIndex = (index + 1) % modes.length;
        } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
            nextIndex = (index - 1 + modes.length) % modes.length;
        } else if (e.key === "Home") {
            nextIndex = 0;
        } else if (e.key === "End") {
            nextIndex = modes.length - 1;
        }
        if (nextIndex !== null) {
            e.preventDefault();
            setMode(modes[nextIndex]);
            modeTabRefs.current[nextIndex]?.focus();
        }
    };
    const [supplyMode, setSupplyMode] = useState<TaxSupplyMode>("intra");
    const [rawAmount, setRawAmount] = useState<string>("10000");
    const [rate, setRate] = useState<number>(18);
    const [customRateRaw, setCustomRateRaw] = useState<string>("");
    const [showMargin, setShowMargin] = useState<boolean>(false);
    const [rawMargin, setRawMargin] = useState<string>("15");
    const [copied, setCopied] = useState<boolean>(false);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const modeParam = params.get("mode");
        if (modeParam === "exclusive" || modeParam === "inclusive") {
            setMode(modeParam);
        }
        const amountParam = params.get("amount");
        if (amountParam !== null) {
            const parsed = parseFloat(amountParam);
            if (Number.isFinite(parsed) && parsed > 0) {
                setRawAmount(String(parsed));
            }
        }
        const rateParam = params.get("rate");
        if (rateParam !== null) {
            const parsed = parseFloat(rateParam);
            if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
                setRate(parsed);
                if (!(PRESET_SLABS as readonly number[]).includes(parsed)) {
                    setCustomRateRaw(String(parsed));
                }
            }
        }
    }, []);

    const parsedAmount = parseFloat(rawAmount);
    const amountInvalid =
        rawAmount !== "" &&
        (rawAmount === "-" || !Number.isFinite(parsedAmount) || parsedAmount < 0);
    const baseAmount =
        Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;
    const parsedMargin = parseFloat(rawMargin);
    const marginInvalid =
        showMargin &&
        rawMargin !== "" &&
        (rawMargin === "-" ||
            !Number.isFinite(parsedMargin) ||
            parsedMargin < 0 ||
            parsedMargin > 500);
    const marginPct =
        showMargin && !marginInvalid && Number.isFinite(parsedMargin) && parsedMargin > 0
            ? parsedMargin
            : 0;

    const parsedCustomRate =
        customRateRaw === "" ? null : parseFloat(customRateRaw);
    const customRateInvalid =
        customRateRaw !== "" &&
        (!Number.isFinite(parsedCustomRate) ||
            (parsedCustomRate ?? 0) < 0 ||
            (parsedCustomRate ?? 0) > 100);
    const effectiveRate = customRateInvalid ? 0 : rate;

    const calc = useMemo(
        () => computeGst(baseAmount, effectiveRate, mode, supplyMode, marginPct),
        [baseAmount, effectiveRate, mode, supplyMode, marginPct]
    );

    const heroAmount =
        mode === "exclusive" ? calc.grandTotal : calc.taxableValue;
    const heroWords = useMemo(() => {
        if (!(heroAmount > 0)) return "";
        return formatPriceToString(heroAmount, "INR");
    }, [heroAmount]);

    const isPresetRate =
        !customRateInvalid &&
        customRateRaw === "" &&
        (PRESET_SLABS as readonly number[]).includes(rate);

    const formulaText = useMemo(() => {
        if (baseAmount <= 0) {
            return mode === "exclusive"
                ? "Total = Taxable Value × (1 + GST% / 100)"
                : "Taxable Value = Total ÷ (1 + GST% / 100)";
        }
        const r = calc.safeRate;
        if (mode === "exclusive") {
            return `${formatINR(calc.taxableValue)} × ${r}% = ${formatINR(
                calc.totalTax
            )} GST → ${formatINR(calc.grandTotal)}`;
        }
        const divisorLabel = Number((1 + r / 100).toPrecision(10)).toString();
        return `${formatINR(calc.grandTotal)} ÷ ${divisorLabel} = ${formatINR(
            calc.taxableValue
        )} Base`;
    }, [baseAmount, mode, calc]);

    const comparisonRows = useMemo(
        () =>
            COMPARISON_SLABS.map((slab) => ({
                slab,
                ...computeGst(baseAmount, slab, mode, supplyMode, marginPct),
            })),
        [baseAmount, mode, supplyMode, marginPct]
    );

    const handleSelectPresetRate = (slab: number) => {
        setRate(slab);
        setCustomRateRaw("");
    };

    const handleCustomRateChange = (val: string) => {
        const sanitized = sanitizeDecimalInput(val);
        setCustomRateRaw(sanitized);
        const parsed = parseFloat(sanitized);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
            setRate(parsed);
        } else if (sanitized === "") {
            setRate(0);
        }
    };

    const handleCopyBreakup = async () => {
        const lines = [
            `GST Calculation (${
                mode === "exclusive" ? "Add GST" : "Remove GST"
            })`,
            `Taxable Value: ${formatINR(calc.taxableValue)}`,
            ...(supplyMode === "intra"
                ? [
                      `CGST (${calc.halfRate}%): ${formatINR(calc.cgst)}`,
                      `SGST (${calc.halfRate}%): ${formatINR(calc.sgst)}`,
                  ]
                : [`IGST (${calc.safeRate}%): ${formatINR(calc.igst)}`]),
            `Total GST (${calc.safeRate}%): ${formatINR(calc.totalTax)}`,
            `Grand Total: ${formatINR(calc.grandTotal)}`,
        ];

        try {
            await navigator.clipboard.writeText(lines.join("\n"));
            setCopied(true);
            toast({
                title: "Breakup copied",
                description:
                    "Ready to paste into WhatsApp, email, or a client quote.",
            });
            setTimeout(() => setCopied(false), 1800);
        } catch {
            toast({
                title: "Copy failed",
                description: "Please copy the breakdown manually.",
                variant: "destructive",
            });
        }
    };

    const upiHref =
        calc.grandTotal > 0
            ? `/${locale}/tools/upi-qr-generator?amount=${calc.grandTotal.toFixed(
                  2
              )}`
            : `/${locale}/tools/upi-qr-generator?amount=0`;

    return (
        <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
            {/* Top breadcrumb + sibling utilities */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <Link
                    href={`/${locale}/tools`}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                    <ArrowLeft className="h-4 w-4" />
                    Back to Free Tools
                </Link>

                <nav
                    aria-label="Related tools"
                    className="flex items-center gap-4 text-xs font-medium text-muted-foreground"
                >
                    <Link
                        href={`/${locale}/tools/sac-code-finder`}
                        className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
                    >
                        SAC / HSN Finder
                        <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                        href={`/${locale}/tools/upi-qr-generator`}
                        className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
                    >
                        UPI QR Generator
                        <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                </nav>
            </div>

            {/* Clean editorial header */}
            <header className="mt-6 border-b border-border pb-6">
                <p className="font-mono text-[11px] font-medium uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
                    India Tax Utility · CGST / SGST / IGST
                </p>
                <h1 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                    GST Calculator
                </h1>
                <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                    Add GST to a base price or extract GST from an inclusive
                    quote, with instant intra-state and inter-state tax splits.
                </p>
            </header>

            {/* Unified Split Workbench (Material 3 tonal separation) */}
            <section
                aria-label="GST calculator workbench"
                className="mt-7 overflow-hidden rounded-xl border border-border bg-card lg:grid lg:grid-cols-12"
            >
                {/* Left: Input Controls */}
                <div className="divide-y divide-border lg:col-span-7">
                    {/* 1. Calculation Mode Underline Tabs */}
                    <div className="px-5 pt-4 sm:px-6">
                        <div
                            className="flex gap-6 border-b border-border"
                            role="tablist"
                            aria-label="GST calculation mode"
                        >
                            <button
                                ref={(el) => {
                                    modeTabRefs.current[0] = el;
                                }}
                                id={exclTabId}
                                type="button"
                                role="tab"
                                aria-selected={mode === "exclusive"}
                                aria-controls={modePanelId}
                                tabIndex={mode === "exclusive" ? 0 : -1}
                                onClick={() => setMode("exclusive")}
                                onKeyDown={(e) => handleModeTabKeyDown(e, 0)}
                                className={`relative pb-3 text-sm font-medium transition-colors ${
                                    mode === "exclusive"
                                        ? "text-foreground"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                Add GST (Exclusive)
                                {mode === "exclusive" && (
                                    <span
                                        aria-hidden="true"
                                        className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-600 dark:bg-emerald-400"
                                    />
                                )}
                            </button>
                            <button
                                ref={(el) => {
                                    modeTabRefs.current[1] = el;
                                }}
                                id={inclTabId}
                                type="button"
                                role="tab"
                                aria-selected={mode === "inclusive"}
                                aria-controls={modePanelId}
                                tabIndex={mode === "inclusive" ? 0 : -1}
                                onClick={() => setMode("inclusive")}
                                onKeyDown={(e) => handleModeTabKeyDown(e, 1)}
                                className={`relative pb-3 text-sm font-medium transition-colors ${
                                    mode === "inclusive"
                                        ? "text-foreground"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                Remove GST (Inclusive)
                                {mode === "inclusive" && (
                                    <span
                                        aria-hidden="true"
                                        className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-600 dark:bg-emerald-400"
                                    />
                                )}
                            </button>
                        </div>
                        <p className="py-2.5 text-xs text-muted-foreground">
                            {mode === "exclusive"
                                ? "Enter your net fee or product price before tax — BillMint adds GST on top."
                                : "Enter the final MRP or GST-inclusive quote — BillMint extracts the base value."}
                        </p>
                    </div>

                    {/* 2. Authoritative Rupee Input */}
                    <div className="px-5 py-5 sm:px-6">
                        <div className="flex items-baseline justify-between gap-2">
                            <label
                                htmlFor="gst-amount-input"
                                className="text-xs font-medium text-foreground"
                            >
                                {mode === "exclusive"
                                    ? showMargin
                                        ? "Cost / Base Price (before margin & GST)"
                                        : "Net Taxable Amount (before GST)"
                                    : "Total Invoice Amount (GST included)"}
                            </label>
                            {baseAmount > 0 && (
                                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                                    {formatINR(baseAmount)}
                                </span>
                            )}
                        </div>

                        <div className={`relative mt-2 flex items-center rounded-lg border bg-background transition-colors focus-within:ring-2 ${
                                amountInvalid
                                    ? "border-destructive focus-within:border-destructive focus-within:ring-destructive/20"
                                    : "border-input focus-within:border-emerald-600 focus-within:ring-emerald-600/20 dark:focus-within:border-emerald-400"
                            }`}>
                            <span
                                aria-hidden="true"
                                className="select-none ps-3.5 text-lg font-medium text-muted-foreground"
                            >
                                ₹
                            </span>
                            <input
                                id="gst-amount-input"
                                type="text"
                                inputMode="decimal"
                                autoComplete="off"
                                value={rawAmount}
                                onChange={(e) =>
                                    setRawAmount(
                                        sanitizeDecimalInput(e.target.value)
                                    )
                                }
                                aria-invalid={amountInvalid}
                                placeholder="0.00"
                                className="h-12 w-full bg-transparent px-2.5 font-mono text-xl font-semibold tabular-nums text-foreground placeholder:text-muted-foreground/50 focus:outline-none sm:text-2xl"
                            />
                            {rawAmount && (
                                <button
                                    type="button"
                                    onClick={() => setRawAmount("")}
                                    aria-label="Clear amount"
                                    className="me-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>

                        {amountInvalid && (
                            <p className="mt-1.5 text-xs text-destructive">
                                Enter a non-negative amount.
                            </p>
                        )}

                        {/* Quick-fill preset amounts */}
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            <span className="me-1 text-[11px] text-muted-foreground">
                                Quick:
                            </span>
                            {QUICK_AMOUNTS.map((preset) => {
                                const isActive = baseAmount === preset;
                                return (
                                    <button
                                        key={preset}
                                        type="button"
                                        onClick={() =>
                                            setRawAmount(String(preset))
                                        }
                                        className={`rounded-md border px-2 py-0.5 font-mono text-[11px] tabular-nums transition-colors ${
                                            isActive
                                                ? "border-foreground/40 bg-muted text-foreground"
                                                : "border-border bg-background text-muted-foreground hover:text-foreground"
                                        }`}
                                    >
                                        ₹{preset.toLocaleString("en-IN")}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* 3. GST Slab Connected Group + Custom Rate */}
                    <div className="px-5 py-5 sm:px-6">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-medium text-foreground">
                                GST Rate Slab
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                                Services default to 18% · GST 2.0 luxury slab:
                                40%
                            </span>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <div
                                className="inline-flex flex-wrap overflow-hidden rounded-lg border border-border bg-background"
                                role="group"
                                aria-label="Standard GST rate slabs"
                            >
                                {PRESET_SLABS.map((slab) => {
                                    const selected =
                                        isPresetRate && rate === slab;
                                    return (
                                        <button
                                            key={slab}
                                            type="button"
                                            aria-pressed={selected}
                                            onClick={() =>
                                                handleSelectPresetRate(slab)
                                            }
                                            className={`border-e border-border px-3 py-2 font-mono text-xs font-medium tabular-nums transition-colors last:border-e-0 ${
                                                selected
                                                    ? "bg-foreground text-background"
                                                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                                            }`}
                                        >
                                            {slab}%
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Custom % input */}
                            <div
                                className={`flex h-[34px] w-24 items-center rounded-lg border bg-background px-2.5 transition-colors focus-within:border-emerald-600 dark:focus-within:border-emerald-400 ${
                                    customRateInvalid
                                        ? "border-destructive"
                                        : !isPresetRate
                                          ? "border-foreground"
                                          : "border-border"
                                }`}
                            >
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    aria-label="Custom GST rate percentage"
                                    aria-invalid={customRateInvalid}
                                    placeholder="Custom"
                                    value={customRateRaw}
                                    onChange={(e) =>
                                        handleCustomRateChange(e.target.value)
                                    }
                                    className="w-full bg-transparent font-mono text-xs tabular-nums text-foreground placeholder:text-muted-foreground focus:outline-none"
                                />
                                <span className="ms-1 font-mono text-xs text-muted-foreground">
                                    %
                                </span>
                            </div>
                        </div>
                        {customRateInvalid && (
                            <p className="mt-1.5 text-xs text-destructive">
                                Enter a GST rate between 0% and 100%.
                            </p>
                        )}
                    </div>

                    {/* 4. Supply Route + Optional Profit Margin Disclosure */}
                    <div className="space-y-4 px-5 py-5 sm:px-6">
                        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <p className="text-xs font-medium text-foreground">
                                    Supply Route
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                    {supplyMode === "intra"
                                        ? "Same state: tax splits 50/50 into CGST + SGST"
                                        : "Different state: full tax charged as IGST"}
                                </p>
                            </div>

                            <div
                                className="inline-flex shrink-0 overflow-hidden rounded-lg border border-border bg-background"
                                role="group"
                                aria-label="Supply type"
                            >
                                <button
                                    type="button"
                                    aria-pressed={supplyMode === "intra"}
                                    onClick={() => setSupplyMode("intra")}
                                    className={`border-e border-border px-3 py-1.5 text-xs font-medium transition-colors ${
                                        supplyMode === "intra"
                                            ? "bg-foreground text-background"
                                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                                    }`}
                                >
                                    Intra-state (CGST + SGST)
                                </button>
                                <button
                                    type="button"
                                    aria-pressed={supplyMode === "inter"}
                                    onClick={() => setSupplyMode("inter")}
                                    className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                                        supplyMode === "inter"
                                            ? "bg-foreground text-background"
                                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                                    }`}
                                >
                                    Inter-state (IGST)
                                </button>
                            </div>
                        </div>

                        {/* Progressive disclosure: Profit Margin */}
                        <div className="border-t border-border pt-3.5">
                            {!showMargin ? (
                                <button
                                    type="button"
                                    onClick={() => setShowMargin(true)}
                                    className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 transition-colors hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
                                >
                                    <Plus className="h-3.5 w-3.5" />
                                    Add profit margin / markup
                                </button>
                            ) : (
                                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2.5">
                                    <div>
                                        <label
                                            htmlFor="gst-margin-input"
                                            className="text-xs font-medium text-foreground"
                                        >
                                            Markup / Profit Ratio
                                        </label>
                                        <p className="text-[11px] text-muted-foreground">
                                            {mode === "exclusive"
                                                ? "Added to cost before calculating GST"
                                                : "Implied markup inside extracted taxable base"}
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <div
                                            className={`flex h-8 w-20 items-center rounded-md border bg-card px-2 ${
                                                marginInvalid
                                                    ? "border-destructive"
                                                    : "border-input"
                                            }`}
                                        >
                                            <input
                                                id="gst-margin-input"
                                                type="text"
                                                inputMode="decimal"
                                                aria-invalid={marginInvalid}
                                                value={rawMargin}
                                                onChange={(e) =>
                                                    setRawMargin(
                                                        sanitizeDecimalInput(
                                                            e.target.value
                                                        )
                                                    )
                                                }
                                                className="w-full bg-transparent font-mono text-xs tabular-nums text-foreground focus:outline-none"
                                            />
                                            <span className="font-mono text-xs text-muted-foreground">
                                                %
                                            </span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setShowMargin(false)}
                                            aria-label="Remove profit margin"
                                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                    {marginInvalid && (
                                        <p className="w-full text-xs text-destructive">
                                            Enter a markup percentage between 0% and 500%.
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Right: Tonal Output Ledger */}
                <div id={modePanelId} role="tabpanel" aria-labelledby={mode === "exclusive" ? exclTabId : inclTabId} className="flex flex-col justify-between border-t border-border bg-muted/35 p-5 dark:bg-muted/20 sm:p-6 lg:col-span-5 lg:border-s lg:border-t-0">
                    <div className="space-y-5">
                        {/* Primary Output Display */}
                        <div>
                            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                                {mode === "exclusive"
                                    ? "Grand Total (Incl. GST)"
                                    : "Extracted Taxable Base (Excl. GST)"}
                            </p>
                            <p className="mt-1.5 font-mono text-3xl font-bold tracking-tight tabular-nums text-foreground sm:text-4xl">
                                {formatINR(heroAmount)}
                            </p>
                            {heroWords && (
                                <p className="mt-1.5 text-xs leading-snug text-muted-foreground">
                                    {heroWords}
                                </p>
                            )}
                        </div>

                        {/* Proportional Split Ratio Bar (Base vs Tax) */}
                        <div>
                            <div
                                className="flex h-2 w-full overflow-hidden rounded-full bg-border"
                                aria-hidden="true"
                            >
                                <div
                                    className="bg-foreground/80 transition-all duration-200"
                                    style={{
                                        width: `${calc.baseSharePct.toFixed(
                                            2
                                        )}%`,
                                    }}
                                />
                                <div
                                    className="bg-emerald-600 transition-all duration-200 dark:bg-emerald-400"
                                    style={{
                                        width: `${calc.taxSharePct.toFixed(
                                            2
                                        )}%`,
                                    }}
                                />
                            </div>
                            <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] tabular-nums text-muted-foreground">
                                <span className="inline-flex items-center gap-1.5">
                                    <span className="h-2 w-2 rounded-full bg-foreground/80" />
                                    Base {calc.baseSharePct.toFixed(1)}%
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                    <span className="h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                                    GST {calc.taxSharePct.toFixed(1)}%
                                </span>
                            </div>
                        </div>

                        {/* Accounting Ledger Rows */}
                        <dl className="divide-y divide-border border-y border-border text-sm">
                            {showMargin && calc.safeMargin > 0 && (
                                <>
                                    <div className="flex items-center justify-between py-2.5 text-xs">
                                        <dt className="text-muted-foreground">
                                            Base Cost
                                        </dt>
                                        <dd className="font-mono tabular-nums text-foreground">
                                            {formatINR(calc.costBase)}
                                        </dd>
                                    </div>
                                    <div className="flex items-center justify-between py-2.5 text-xs">
                                        <dt className="text-muted-foreground">
                                            Profit ({calc.safeMargin}%)
                                        </dt>
                                        <dd className="font-mono tabular-nums text-foreground">
                                            +{formatINR(calc.profitAmount)}
                                        </dd>
                                    </div>
                                </>
                            )}

                            <div className="flex items-center justify-between py-2.5">
                                <dt className="text-muted-foreground">
                                    Taxable Value
                                </dt>
                                <dd className="font-mono font-medium tabular-nums text-foreground">
                                    {formatINR(calc.taxableValue)}
                                </dd>
                            </div>

                            {supplyMode === "intra" ? (
                                <>
                                    <div className="flex items-center justify-between py-2.5">
                                        <dt className="text-muted-foreground">
                                            CGST @ {calc.halfRate}%
                                        </dt>
                                        <dd className="font-mono tabular-nums text-foreground">
                                            {formatINR(calc.cgst)}
                                        </dd>
                                    </div>
                                    <div className="flex items-center justify-between py-2.5">
                                        <dt className="text-muted-foreground">
                                            SGST @ {calc.halfRate}%
                                        </dt>
                                        <dd className="font-mono tabular-nums text-foreground">
                                            {formatINR(calc.sgst)}
                                        </dd>
                                    </div>
                                </>
                            ) : (
                                <div className="flex items-center justify-between py-2.5">
                                    <dt className="text-muted-foreground">
                                        IGST @ {calc.safeRate}%
                                    </dt>
                                    <dd className="font-mono tabular-nums text-foreground">
                                        {formatINR(calc.igst)}
                                    </dd>
                                </div>
                            )}

                            <div className="flex items-center justify-between py-2.5">
                                <dt className="font-medium text-foreground">
                                    Total GST ({calc.safeRate}%)
                                </dt>
                                <dd className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                                    {formatINR(calc.totalTax)}
                                </dd>
                            </div>

                            <div className="flex items-center justify-between py-2.5">
                                <dt className="font-semibold text-foreground">
                                    Invoice Total
                                </dt>
                                <dd className="font-mono font-semibold tabular-nums text-foreground">
                                    {formatINR(calc.grandTotal)}
                                </dd>
                            </div>
                        </dl>

                        {/* Formula transparency */}
                        <div className="rounded-lg border border-border bg-background/80 px-3 py-2">
                            <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                                Formula
                            </p>
                            <p className="mt-0.5 break-words font-mono text-[11px] tabular-nums text-foreground">
                                {formulaText}
                            </p>
                        </div>
                    </div>

                    {/* Action Footer */}
                    <div className="mt-6 space-y-2">
                        <Link
                            href={`/${locale}`}
                            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                        >
                            Create GST Invoice in BillMint
                            <ArrowRight className="h-4 w-4" />
                        </Link>

                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                onClick={handleCopyBreakup}
                                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                            >
                                {copied ? (
                                    <>
                                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                        Copied
                                    </>
                                ) : (
                                    <>
                                        <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                                        Copy Breakup
                                    </>
                                )}
                            </button>

                            <Link
                                href={upiHref}
                                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                            >
                                <QrCode className="h-3.5 w-3.5 text-muted-foreground" />
                                UPI QR
                            </Link>
                        </div>
                    </div>
                </div>
            </section>

            {/* Multi-Slab Rate Comparison Matrix */}
            <section className="mt-10">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                        <h2 className="text-base font-semibold tracking-tight text-foreground">
                            Compare across Indian GST slabs
                        </h2>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            Click any row to apply that slab rate to your
                            calculation.
                        </p>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        Input: {formatINR(baseAmount)} (
                        {mode === "exclusive" ? "Excl." : "Incl."})
                    </span>
                </div>

                <div className="mt-3 overflow-x-auto rounded-xl border border-border bg-card">
                    <table className="w-full min-w-[540px] text-start text-xs sm:text-sm">
                        <thead className="border-b border-border bg-muted/40 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                            <tr>
                                <th className="px-4 py-2.5 text-start">Slab</th>
                                <th className="px-4 py-2.5 text-end">
                                    Taxable Base
                                </th>
                                <th className="px-4 py-2.5 text-end">
                                    {supplyMode === "intra"
                                        ? "CGST + SGST"
                                        : "IGST"}
                                </th>
                                <th className="px-4 py-2.5 text-end">
                                    Total GST
                                </th>
                                <th className="px-4 py-2.5 text-end">
                                    Invoice Total
                                </th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border font-mono text-xs tabular-nums">
                            {comparisonRows.map((row) => {
                                const isSelected = !customRateInvalid && effectiveRate === row.slab;
                                return (
                                    <tr
                                        key={row.slab}
                                        onClick={() =>
                                            handleSelectPresetRate(row.slab)
                                        }
                                        className={`cursor-pointer transition-colors ${
                                            isSelected
                                                ? "bg-emerald-500/10 text-foreground"
                                                : "text-muted-foreground hover:bg-muted/40 hover:text-foreground"
                                        }`}
                                    >
                                        <td className="px-4 py-3 font-semibold text-foreground">
                                            <button
                                                type="button"
                                                aria-pressed={isSelected}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleSelectPresetRate(
                                                        row.slab
                                                    );
                                                }}
                                                className="inline-flex items-center gap-2 rounded px-1 py-0.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1"
                                            >
                                                <span
                                                    aria-hidden="true"
                                                    className={`h-1.5 w-1.5 rounded-full ${
                                                        isSelected
                                                            ? "bg-emerald-500"
                                                            : "bg-transparent"
                                                    }`}
                                                />
                                                {row.slab}%
                                            </button>
                                        </td>
                                        <td className="px-4 py-3 text-end">
                                            {formatINR(row.taxableValue)}
                                        </td>
                                        <td className="px-4 py-3 text-end">
                                            {supplyMode === "intra"
                                                ? `${formatINR(
                                                      row.cgst
                                                  )} + ${formatINR(row.sgst)}`
                                                : formatINR(row.igst)}
                                        </td>
                                        <td className="px-4 py-3 text-end text-emerald-700 dark:text-emerald-400">
                                            {formatINR(row.totalTax)}
                                        </td>
                                        <td className="px-4 py-3 text-end font-semibold text-foreground">
                                            {formatINR(row.grandTotal)}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </section>
        </main>
    );
}
