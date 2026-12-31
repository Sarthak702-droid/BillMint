"use client";

import { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { formatINR } from "@/lib/helpers";

type TdsSection = {
    id: string;
    label: string;
    rate: number;
    threshold: number;
    note: string;
};

const TDS_SECTIONS: TdsSection[] = [
    {
        id: "194J_prof",
        label: "194J — Professional Services (Design, Consulting, CA, Legal)",
        rate: 10,
        threshold: 50000,
        note: "10% above ₹50,000/yr (updated under Finance Act 2025, effective 1 Apr 2025).",
    },
    {
        id: "194J_tech",
        label: "194J — Fees for Technical Services / Call Centre",
        rate: 2,
        threshold: 50000,
        note: "2% for technical services above ₹50,000/yr (effective 1 Apr 2025).",
    },
    {
        id: "194C_ind",
        label: "194C — Contractor (Individual / HUF)",
        rate: 1,
        threshold: 30000,
        note: "1% when single payment > ₹30,000 or aggregate > ₹1,00,000/yr.",
    },
    {
        id: "194C_other",
        label: "194C — Contractor (Company / LLP / Firm)",
        rate: 2,
        threshold: 30000,
        note: "2% when single payment > ₹30,000 or aggregate > ₹1,00,000/yr.",
    },
    {
        id: "194H",
        label: "194H — Commission / Brokerage",
        rate: 2,
        threshold: 20000,
        note: "Reduced to 2% (effective Oct 2024).",
    },
    {
        id: "194I_bldg",
        label: "194I — Rent (Land, Building, Furniture)",
        rate: 10,
        threshold: 600000,
        note: "10% for building/land rent above ₹50,000/month (₹6,00,000/yr, effective 1 Apr 2025).",
    },
    {
        id: "194I_mach",
        label: "194I — Rent (Plant & Machinery)",
        rate: 2,
        threshold: 600000,
        note: "2% for equipment/machinery/server rental above ₹50,000/month (effective 1 Apr 2025).",
    },
    {
        id: "194O",
        label: "194O — E-Commerce Operator Payouts",
        rate: 0.1,
        threshold: 500000,
        note: "0.1% (effective Oct 2024) on gross sales through e-commerce platforms.",
    },
];

export default function TdsCalculatorClient() {
    const [sectionId, setSectionId] = useState("194J_prof");
    const [taxableAmount, setTaxableAmount] = useState(50000);
    const [includeGst, setIncludeGst] = useState(true);
    const [gstRate, setGstRate] = useState(18);
    const [hasPan, setHasPan] = useState(true);
    const [copied, setCopied] = useState(false);

    const section = useMemo(
        () => TDS_SECTIONS.find((s) => s.id === sectionId) ?? TDS_SECTIONS[0],
        [sectionId]
    );

    const result = useMemo(() => {
        const base = Math.max(0, Number(taxableAmount) || 0);
        const gstAmt = includeGst ? (base * Math.max(0, Number(gstRate) || 0)) / 100 : 0;
        const invoiceTotal = base + gstAmt;
        const effectiveRate = hasPan ? section.rate : Math.max(section.rate, 20);
        // TDS is computed on base taxable value excluding separately shown GST
        const tdsAmount = (base * effectiveRate) / 100;
        const netPayable = invoiceTotal - tdsAmount;
        return {
            base,
            gstAmt,
            invoiceTotal,
            effectiveRate,
            tdsAmount,
            netPayable,
            belowThreshold: base <= section.threshold,
        };
    }, [taxableAmount, includeGst, gstRate, hasPan, section]);

    const handleCopy = async () => {
        const summary = [
            `TDS Calculation (${section.label})`,
            `Base Value: ${formatINR(result.base)}`,
            includeGst ? `GST (${gstRate}%): ${formatINR(result.gstAmt)}` : null,
            `Invoice Total: ${formatINR(result.invoiceTotal)}`,
            `TDS (${result.effectiveRate}%${hasPan ? "" : " - No PAN 206AA"}): -${formatINR(result.tdsAmount)}`,
            `Net Payable: ${formatINR(result.netPayable)}`,
        ]
            .filter(Boolean)
            .join("\n");
        try {
            await navigator.clipboard.writeText(summary);
            setCopied(true);
            toast({ title: "TDS summary copied" });
            setTimeout(() => setCopied(false), 1500);
        } catch {
            toast({ variant: "destructive", title: "Copy failed" });
        }
    };

    return (
        <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
                <CardHeader>
                    <CardTitle as="h2" className="text-base">Enter Payment Details</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="space-y-1.5">
                        <Label htmlFor="tds-section" className="text-xs">Income Tax Section</Label>
                        <Select value={sectionId} onValueChange={setSectionId}>
                            <SelectTrigger id="tds-section">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {TDS_SECTIONS.map((s) => (
                                    <SelectItem key={s.id} value={s.id}>
                                        {s.label} ({s.rate}%)
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">{section.note}</p>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <Label htmlFor="tds-base-amount" className="text-xs">Base / Taxable Amount (₹, excl. GST)</Label>
                            <Input
                                id="tds-base-amount"
                                type="number"
                                min={0}
                                value={taxableAmount}
                                onChange={(e) => setTaxableAmount(Math.max(0, Number(e.target.value) || 0))}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="tds-gst-rate" className="text-xs">GST Rate on Invoice (%)</Label>
                            <Input
                                id="tds-gst-rate"
                                type="number"
                                min={0}
                                max={28}
                                disabled={!includeGst}
                                value={gstRate}
                                onChange={(e) => setGstRate(Math.max(0, Math.min(28, Number(e.target.value) || 0)))}
                            />
                        </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                            <div>
                                <p className="text-xs font-medium">GST Shown Separately</p>
                                <p className="text-[11px] text-muted-foreground">
                                    TDS applies only on base amount
                                </p>
                            </div>
                            <Switch aria-label="GST shown separately" checked={includeGst} onCheckedChange={setIncludeGst} />
                        </div>
                        <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                            <div>
                                <p className="text-xs font-medium">Deductee PAN Furnished</p>
                                <p className="text-[11px] text-muted-foreground">
                                    If off, 20% applies (Sec 206AA)
                                </p>
                            </div>
                            <Switch aria-label="Deductee PAN furnished" checked={hasPan} onCheckedChange={setHasPan} />
                        </div>
                    </div>
                </CardContent>
            </Card>

            <Card className="lg:col-span-5">
                <CardHeader className="flex flex-row items-center justify-between pb-3">
                    <CardTitle as="h2" className="text-base">TDS Breakdown</CardTitle>
                    <Badge variant={hasPan ? "secondary" : "destructive"}>
                        {result.effectiveRate}% TDS
                    </Badge>
                </CardHeader>
                <CardContent className="space-y-3">
                    <div className="rounded-lg bg-emerald-50 p-4 dark:bg-emerald-950/30">
                        <p className="text-xs text-muted-foreground">Net Amount Receivable</p>
                        <p className="mt-1 text-3xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatINR(result.netPayable)}
                        </p>
                    </div>

                    <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Base Amount</span>
                            <span className="tabular-nums font-medium">{formatINR(result.base)}</span>
                        </div>
                        {includeGst && (
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">GST ({gstRate}%)</span>
                                <span className="tabular-nums">{formatINR(result.gstAmt)}</span>
                            </div>
                        )}
                        <div className="flex justify-between border-t border-border pt-2">
                            <span className="text-muted-foreground">Gross Invoice Total</span>
                            <span className="tabular-nums font-semibold">
                                {formatINR(result.invoiceTotal)}
                            </span>
                        </div>
                        <div className="flex justify-between text-amber-700 dark:text-amber-400">
                            <span>TDS Deducted ({result.effectiveRate}%)</span>
                            <span className="tabular-nums font-semibold">
                                - {formatINR(result.tdsAmount)}
                            </span>
                        </div>
                    </div>

                    {result.belowThreshold && (
                        <p className="rounded-md border border-border bg-muted/40 p-2.5 text-[11px] text-muted-foreground">
                            Note: Single payment is at or below {formatINR(section.threshold)}. TDS
                            may not be required unless annual aggregate exceeds the statutory limit.
                        </p>
                    )}

                    <Button type="button" variant="outline" className="w-full" onClick={() => void handleCopy()}>
                        {copied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
                        {copied ? "Copied!" : "Copy Breakdown"}
                    </Button>
                </CardContent>
            </Card>
        </div>
    );
}
