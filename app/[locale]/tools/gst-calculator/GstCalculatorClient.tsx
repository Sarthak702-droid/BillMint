"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

// ShadCn
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Helpers
import { formatINR, formatPriceToString } from "@/lib/helpers";

// Icons
import { ArrowLeft, ArrowRight, Calculator } from "lucide-react";

const GST_RATES = [0, 5, 12, 18, 28] as const;

type GstCalcMode = "exclusive" | "inclusive";
type TaxSupplyMode = "intra" | "inter";

export default function GstCalculatorClient({ locale }: { locale: string }) {
    const [mode, setMode] = useState<GstCalcMode>("exclusive");
    const [supplyMode, setSupplyMode] = useState<TaxSupplyMode>("intra");
    const [rawAmount, setRawAmount] = useState<string>("10000");
    const [rate, setRate] = useState<number>(18);

    const calc = useMemo(() => {
        const parsed = parseFloat(rawAmount);
        const amount = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;

        let taxableValue = 0;
        let totalTax = 0;
        let grandTotal = 0;

        if (mode === "exclusive") {
            taxableValue = amount;
            totalTax = (amount * rate) / 100;
            grandTotal = taxableValue + totalTax;
        } else {
            grandTotal = amount;
            taxableValue = rate > 0 ? amount / (1 + rate / 100) : amount;
            totalTax = grandTotal - taxableValue;
        }

        const halfRate = rate / 2;
        const cgst = supplyMode === "intra" ? totalTax / 2 : 0;
        const sgst = supplyMode === "intra" ? totalTax / 2 : 0;
        const igst = supplyMode === "inter" ? totalTax : 0;

        const words =
            grandTotal > 0 ? formatPriceToString(grandTotal, "INR") : "";

        return {
            taxableValue,
            totalTax,
            grandTotal,
            halfRate,
            cgst,
            sgst,
            igst,
            words,
        };
    }, [rawAmount, rate, mode, supplyMode]);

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
                        <Calculator className="h-5 w-5" />
                    </span>
                    <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                        GST Calculator
                    </h1>
                </div>
                <p className="text-sm text-muted-foreground sm:text-base">
                    Add GST (exclusive) or extract GST (inclusive) from any
                    amount in ₹ with live CGST/SGST or IGST breakdown.
                </p>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
                {/* Controls */}
                <div className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-6 md:col-span-7">
                    {/* Add vs Remove GST */}
                    <div className="flex flex-col gap-2">
                        <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Calculation Mode
                        </Label>
                        <div
                            role="group"
                            aria-label="Calculation Mode"
                            className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1"
                        >
                            <button
                                type="button"
                                aria-pressed={mode === "exclusive"}
                                onClick={() => setMode("exclusive")}
                                className={`rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
                                    mode === "exclusive"
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                Add GST (Exclusive)
                            </button>
                            <button
                                type="button"
                                aria-pressed={mode === "inclusive"}
                                onClick={() => setMode("inclusive")}
                                className={`rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
                                    mode === "inclusive"
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                Remove GST (Inclusive)
                            </button>
                        </div>
                    </div>

                    {/* Amount */}
                    <div className="flex flex-col gap-2">
                        <Label htmlFor="gst-amount">
                            {mode === "exclusive"
                                ? "Net Amount (before GST) in ₹"
                                : "Gross Amount (GST included) in ₹"}
                        </Label>
                        <Input
                            id="gst-amount"
                            type="number"
                            min="0"
                            step="any"
                            inputMode="decimal"
                            value={rawAmount}
                            onChange={(e) => setRawAmount(e.target.value)}
                            placeholder="e.g. 25000"
                            className="h-11 text-base font-medium tabular-nums"
                        />
                    </div>

                    {/* Rate chips */}
                    <div className="flex flex-col gap-2">
                        <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            GST Rate
                        </Label>
                        <div className="grid grid-cols-5 gap-2">
                            {GST_RATES.map((r) => {
                                const active = rate === r;
                                return (
                                    <button
                                        key={r}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => setRate(r)}
                                        className={`h-10 rounded-lg border text-sm font-semibold tabular-nums transition-all ${
                                            active
                                                ? "border-emerald-600/40 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-300"
                                                : "border-border bg-background text-muted-foreground hover:border-slate-400 hover:text-foreground dark:hover:border-slate-600"
                                        }`}
                                    >
                                        {r}%
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Intra vs Inter */}
                    <div className="flex flex-col gap-2">
                        <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Supply Type
                        </Label>
                        <div
                            role="group"
                            aria-label="Supply Type"
                            className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1"
                        >
                            <button
                                type="button"
                                aria-pressed={supplyMode === "intra"}
                                onClick={() => setSupplyMode("intra")}
                                className={`rounded-lg px-3 py-2 text-xs font-semibold transition-all ${
                                    supplyMode === "intra"
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                Intra-state (CGST + SGST)
                            </button>
                            <button
                                type="button"
                                aria-pressed={supplyMode === "inter"}
                                onClick={() => setSupplyMode("inter")}
                                className={`rounded-lg px-3 py-2 text-xs font-semibold transition-all ${
                                    supplyMode === "inter"
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                Inter-state (IGST)
                            </button>
                        </div>
                    </div>
                </div>

                {/* Result Card */}
                <div className="flex flex-col justify-between gap-6 rounded-2xl border border-border bg-card p-6 shadow-sm md:col-span-5">
                    <div className="flex flex-col gap-3">
                        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                            Live Breakdown
                        </h2>

                        <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">
                                Taxable Value
                            </span>
                            <span className="font-medium tabular-nums text-foreground">
                                {formatINR(calc.taxableValue)}
                            </span>
                        </div>

                        {supplyMode === "intra" ? (
                            <>
                                <div className="flex items-center justify-between text-sm">
                                    <span className="text-muted-foreground">
                                        CGST @ {calc.halfRate}%
                                    </span>
                                    <span className="font-medium tabular-nums text-foreground">
                                        {formatINR(calc.cgst)}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between text-sm">
                                    <span className="text-muted-foreground">
                                        SGST @ {calc.halfRate}%
                                    </span>
                                    <span className="font-medium tabular-nums text-foreground">
                                        {formatINR(calc.sgst)}
                                    </span>
                                </div>
                            </>
                        ) : (
                            <div className="flex items-center justify-between text-sm">
                                <span className="text-muted-foreground">
                                    IGST @ {rate}%
                                </span>
                                <span className="font-medium tabular-nums text-foreground">
                                    {formatINR(calc.igst)}
                                </span>
                            </div>
                        )}

                        <div className="flex items-center justify-between border-t border-border pt-2.5 text-sm">
                            <span className="text-muted-foreground">
                                Total GST ({rate}%)
                            </span>
                            <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                                {formatINR(calc.totalTax)}
                            </span>
                        </div>

                        <div className="mt-1 rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                            <p className="text-xs font-medium uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                                Grand Total
                            </p>
                            <p className="mt-1 text-2xl font-bold tabular-nums text-foreground sm:text-3xl">
                                {formatINR(calc.grandTotal)}
                            </p>
                            {calc.words && (
                                <p className="mt-1.5 text-xs leading-snug text-muted-foreground">
                                    {calc.words}
                                </p>
                            )}
                        </div>
                    </div>

                    <Link
                        href={`/${locale}`}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                    >
                        Create GST Invoice in BillMint
                        <ArrowRight className="h-4 w-4" />
                    </Link>
                </div>
            </div>
        </main>
    );
}
