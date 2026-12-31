"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Printer } from "lucide-react";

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
import { formatINR } from "@/lib/helpers";
import { BASE_URL } from "@/lib/variables";

const SITE_HOST = BASE_URL.replace(/^https?:\/\//, "");

type Frequency = "monthly" | "quarterly" | "yearly";

function generatePeriods(
    startMonthIso: string,
    count: number,
    freq: Frequency
): { label: string; startLabel: string; endLabel: string; multiplier: number }[] {
    const [yStr, mStr] = startMonthIso.split("-");
    const startYear = Number(yStr) || 2026;
    const startMonthIdx = (Number(mStr) || 4) - 1;
    const step = freq === "monthly" ? 1 : freq === "quarterly" ? 3 : 12;

    const periods: { label: string; startLabel: string; endLabel: string; multiplier: number }[] = [];
    for (let i = 0; i < count; i++) {
        const sDate = new Date(startYear, startMonthIdx + i * step, 1);
        const eDate = new Date(startYear, startMonthIdx + (i + 1) * step, 0);
        const fmt = (d: Date) =>
            d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
        const label =
            freq === "monthly"
                ? sDate.toLocaleDateString("en-IN", { month: "long", year: "numeric" })
                : `${sDate.toLocaleDateString("en-IN", { month: "short", year: "numeric" })} – ${eDate.toLocaleDateString("en-IN", { month: "short", year: "numeric" })}`;
        periods.push({
            label,
            startLabel: fmt(sDate),
            endLabel: fmt(eDate),
            multiplier: step,
        });
    }
    return periods;
}

export default function RentReceiptClient() {
    const [tenantName, setTenantName] = useState("Arjun Mehta");
    const [landlordName, setLandlordName] = useState("Rajesh Sharma");
    const [landlordPan, setLandlordPan] = useState("");
    const [propertyAddress, setPropertyAddress] = useState(
        "Flat 402, Green Park Residency, Indiranagar, Bengaluru 560038"
    );
    const [monthlyRent, setMonthlyRent] = useState(25000);
    const [paymentMode, setPaymentMode] = useState("UPI / Bank Transfer");
    const [frequency, setFrequency] = useState<Frequency>("monthly");
    const [startMonth, setStartMonth] = useState("2026-04");
    const [receiptCount, setReceiptCount] = useState(3);

    const safeCount =
        frequency === "yearly" ? 1 : Math.min(12, Math.max(1, receiptCount));

    const periods = useMemo(
        () => generatePeriods(startMonth, safeCount, frequency),
        [startMonth, safeCount, frequency]
    );

    const safeMonthlyRent = Math.max(0, Number(monthlyRent) || 0);
    const annualRent = safeMonthlyRent * 12;
    const needsPan = annualRent > 100000;
    const isCash = paymentMode.toLowerCase().includes("cash");

    return (
        <div className="grid gap-6 xl:grid-cols-12">
            {/* Inputs */}
            <div className="print-hidden min-w-0 space-y-4 xl:col-span-5">
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle as="h2" className="text-base">HRA Rent Receipt Details</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <div className="space-y-1">
                            <Label htmlFor="rent-tenant-name" className="text-xs">Tenant Name (Employee)</Label>
                            <Input
                                id="rent-tenant-name"
                                value={tenantName}
                                onChange={(e) => setTenantName(e.target.value)}
                            />
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                                <Label htmlFor="rent-landlord-name" className="text-xs">Landlord Name</Label>
                                <Input
                                    id="rent-landlord-name"
                                    value={landlordName}
                                    onChange={(e) => setLandlordName(e.target.value)}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="rent-landlord-pan" className="text-xs">
                                    Landlord PAN {needsPan ? "(Required > ₹1L/yr)" : "(Optional)"}
                                </Label>
                                <Input
                                    id="rent-landlord-pan"
                                    value={landlordPan}
                                    onChange={(e) => setLandlordPan(e.target.value.toUpperCase())}
                                    placeholder="ABCDE1234F"
                                    maxLength={10}
                                />
                            </div>
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="rent-property-address" className="text-xs">Rented Property Address</Label>
                            <Input
                                id="rent-property-address"
                                value={propertyAddress}
                                onChange={(e) => setPropertyAddress(e.target.value)}
                            />
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                                <Label htmlFor="rent-monthly-rent" className="text-xs">Monthly Rent (₹)</Label>
                                <Input
                                    id="rent-monthly-rent"
                                    type="number"
                                    min={0}
                                    value={monthlyRent}
                                    onChange={(e) => setMonthlyRent(Math.max(0, Number(e.target.value) || 0))}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="rent-payment-mode" className="text-xs">Payment Mode</Label>
                                <Select value={paymentMode} onValueChange={setPaymentMode}>
                                    <SelectTrigger id="rent-payment-mode">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="UPI / Bank Transfer">
                                            UPI / Bank Transfer
                                        </SelectItem>
                                        <SelectItem value="NEFT / IMPS">NEFT / IMPS</SelectItem>
                                        <SelectItem value="Cheque">Cheque</SelectItem>
                                        <SelectItem value="Cash">Cash</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-3">
                            <div className="space-y-1">
                                <Label htmlFor="rent-period" className="text-xs">Receipt Period</Label>
                                <Select
                                    value={frequency}
                                    onValueChange={(v) => setFrequency(v as Frequency)}
                                >
                                    <SelectTrigger id="rent-period">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="monthly">Monthly</SelectItem>
                                        <SelectItem value="quarterly">Quarterly</SelectItem>
                                        <SelectItem value="yearly">Annual</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="rent-start-month" className="text-xs">Start Month</Label>
                                <Input
                                    id="rent-start-month"
                                    type="month"
                                    value={startMonth}
                                    onChange={(e) => setStartMonth(e.target.value)}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="rent-receipt-count" className="text-xs">No. of Receipts</Label>
                                <Input
                                    id="rent-receipt-count"
                                    type="number"
                                    min={1}
                                    max={frequency === "yearly" ? 1 : 12}
                                    disabled={frequency === "yearly"}
                                    value={safeCount}
                                    onChange={(e) => setReceiptCount(Number(e.target.value) || 1)}
                                />
                            </div>
                        </div>

                        {needsPan && !landlordPan.trim() && (
                            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200">
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                <p>
                                    Annual rent is <strong>{formatINR(annualRent)}</strong>{" "}
                                    (exceeds ₹1,00,000/yr). Enter landlord&apos;s PAN for valid HRA
                                    tax exemption claims.
                                </p>
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>

            {/* Printable Receipts Preview */}
            <div className="min-w-0 space-y-3 xl:col-span-7">
                <div className="print-hidden flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-2.5">
                    <p className="text-xs text-muted-foreground">
                        {periods.length} receipt{periods.length === 1 ? "" : "s"} generated — total{" "}
                        <strong className="tabular-nums text-foreground">
                            {formatINR(
                                periods.reduce((acc, p) => acc + safeMonthlyRent * p.multiplier, 0)
                            )}
                        </strong>
                    </p>
                    <Button
                        type="button"
                        variant="brand"
                        size="sm"
                        onClick={() => window.print()}
                    >
                        <Printer className="mr-1.5 h-4 w-4" />
                        Print / Save PDF
                    </Button>
                </div>

                <div className="billmint-print-sheet space-y-5 rounded-xl border border-border bg-white p-6 text-slate-900 shadow-sm">
                    {periods.map((period, idx) => {
                        const amount = safeMonthlyRent * period.multiplier;
                        const needsStamp = isCash && amount > 5000;
                        return (
                            <article
                                key={`${idx}-${period.label}`}
                                className="print-break-inside-avoid rounded-lg border border-slate-300 p-5"
                            >
                                <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-2">
                                    <div>
                                        <h2 className="text-base font-bold tracking-tight text-slate-900">
                                            RENT RECEIPT
                                        </h2>
                                        <p className="text-[11px] text-slate-500">
                                            Receipt #{idx + 1} · Period: {period.label}
                                        </p>
                                    </div>
                                    <div className="text-right">
                                        <p className="text-[10px] uppercase tracking-wider text-slate-400">
                                            Amount
                                        </p>
                                        <p className="text-lg font-bold tabular-nums text-slate-900">
                                            {formatINR(amount)}
                                        </p>
                                    </div>
                                </div>

                                <p className="mt-4 text-xs leading-relaxed text-slate-700">
                                    Received a sum of{" "}
                                    <strong className="text-slate-900">{formatINR(amount)}</strong>{" "}
                                    from <strong className="text-slate-900">{tenantName}</strong>{" "}
                                    towards the rent of the property located at{" "}
                                    <strong className="text-slate-900">{propertyAddress}</strong>{" "}
                                    for the period from{" "}
                                    <strong className="text-slate-900">{period.startLabel}</strong>{" "}
                                    to <strong className="text-slate-900">{period.endLabel}</strong>{" "}
                                    via <strong className="text-slate-900">{paymentMode}</strong>.
                                </p>

                                <div className="mt-6 flex flex-wrap items-end justify-between gap-4 text-xs">
                                    <div className="space-y-0.5 text-slate-600">
                                        <p>
                                            Landlord:{" "}
                                            <strong className="text-slate-900">{landlordName}</strong>
                                        </p>
                                        {landlordPan && (
                                            <p>
                                                PAN:{" "}
                                                <strong className="font-mono text-slate-900">
                                                    {landlordPan}
                                                </strong>
                                            </p>
                                        )}
                                        <p>Date: {period.endLabel}</p>
                                    </div>

                                    <div className="flex items-end gap-4">
                                        {needsStamp && (
                                            <div className="flex h-12 w-24 items-center justify-center border border-dashed border-slate-400 text-center text-[9px] text-slate-500">
                                                Affix ₹1 Revenue Stamp
                                            </div>
                                        )}
                                        <div className="w-40 border-t border-slate-400 pt-1 text-center text-[10px] text-slate-600">
                                            Signature of Landlord
                                        </div>
                                    </div>
                                </div>
                            </article>
                        );
                    })}
                    <p className="text-center text-[10px] text-slate-400">
                        Generated free with BillMint — {SITE_HOST}
                    </p>
                </div>
            </div>
        </div>
    );
}
