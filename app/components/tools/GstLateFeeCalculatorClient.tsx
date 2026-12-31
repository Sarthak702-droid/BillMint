"use client";

import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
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
import { formatINR } from "@/lib/helpers";

export default function GstLateFeeCalculatorClient() {
    const [returnType, setReturnType] = useState<"gstr3b" | "gstr1">("gstr3b");
    const [isNilReturn, setIsNilReturn] = useState(false);
    const [turnoverBand, setTurnoverBand] = useState<"up_to_1_5" | "1_5_to_5" | "above_5">(
        "up_to_1_5"
    );
    const [dueDate, setDueDate] = useState("2026-11-20");
    const [filingDate, setFilingDate] = useState("2026-12-05");
    const [netCashTax, setNetCashTax] = useState(25000);

    const calc = useMemo(() => {
        const parseUtcDay = (iso: string): number => {
            const [y, m, d] = iso.split("-").map(Number);
            if (!y || !m || !d) return NaN;
            return Date.UTC(y, m - 1, d);
        };
        const diffMs = parseUtcDay(filingDate) - parseUtcDay(dueDate);
        const delayDays =
            Number.isFinite(diffMs) && diffMs > 0
                ? Math.round(diffMs / (1000 * 60 * 60 * 24))
                : 0;

        // Standard daily fee: ₹50/day (₹25 CGST + ₹25 SGST); Nil return: ₹20/day (₹10 + ₹10)
        const dailyRate = isNilReturn ? 20 : 50;
        // Statutory rationalized caps (combined CGST + SGST)
        const cap = isNilReturn
            ? 500
            : turnoverBand === "up_to_1_5"
              ? 2000
              : turnoverBand === "1_5_to_5"
                ? 5000
                : 10000;

        const rawLateFee = delayDays * dailyRate;
        const lateFee = Math.min(rawLateFee, cap);
        const cgstLateFee = lateFee / 2;
        const sgstLateFee = lateFee / 2;

        // 18% p.a. interest under Sec 50 applies on net cash tax payable for GSTR-3B
        const taxDue = returnType === "gstr3b" && !isNilReturn ? Math.max(0, netCashTax) : 0;
        const interest = (taxDue * 0.18 * delayDays) / 365;
        const totalPenalty = lateFee + interest;

        return {
            delayDays,
            dailyRate,
            cap,
            capped: rawLateFee > cap,
            lateFee,
            cgstLateFee,
            sgstLateFee,
            interest,
            totalPenalty,
        };
    }, [returnType, isNilReturn, turnoverBand, dueDate, filingDate, netCashTax]);

    return (
        <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
                <CardHeader>
                    <CardTitle as="h2" className="text-base">Return Filing Details</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <Label htmlFor="latefee-return-type" className="text-xs">GST Return Type</Label>
                            <Select
                                value={returnType}
                                onValueChange={(v) => setReturnType(v as "gstr3b" | "gstr1")}
                            >
                                <SelectTrigger id="latefee-return-type">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="gstr3b">GSTR-3B</SelectItem>
                                    <SelectItem value="gstr1">GSTR-1</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="latefee-turnover" className="text-xs">Annual Aggregate Turnover</Label>
                            <Select
                                value={turnoverBand}
                                onValueChange={(v) =>
                                    setTurnoverBand(v as "up_to_1_5" | "1_5_to_5" | "above_5")
                                }
                            >
                                <SelectTrigger id="latefee-turnover">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="up_to_1_5">Up to ₹1.5 Crore</SelectItem>
                                    <SelectItem value="1_5_to_5">₹1.5 Crore – ₹5 Crore</SelectItem>
                                    <SelectItem value="above_5">Above ₹5 Crore</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <Label htmlFor="latefee-due-date" className="text-xs">Statutory Due Date</Label>
                            <Input
                                id="latefee-due-date"
                                type="date"
                                value={dueDate}
                                onChange={(e) => setDueDate(e.target.value)}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="latefee-filing-date" className="text-xs">Actual / Planned Filing Date</Label>
                            <Input
                                id="latefee-filing-date"
                                type="date"
                                value={filingDate}
                                onChange={(e) => setFilingDate(e.target.value)}
                            />
                        </div>
                    </div>

                    <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                        <div>
                            <p className="text-xs font-medium">Nil Return (No Outward Supply / Tax)</p>
                            <p className="text-[11px] text-muted-foreground">
                                Reduces fee to ₹20/day (capped at ₹500)
                            </p>
                        </div>
                        <Switch aria-label="Nil Return" checked={isNilReturn} onCheckedChange={setIsNilReturn} />
                    </div>

                    {returnType === "gstr3b" && !isNilReturn && (
                        <div className="space-y-1.5">
                            <Label htmlFor="latefee-cash-tax" className="text-xs">Net Cash Tax Liability (₹)</Label>
                            <Input
                                id="latefee-cash-tax"
                                type="number"
                                min={0}
                                value={netCashTax}
                                onChange={(e) => setNetCashTax(Math.max(0, Number(e.target.value) || 0))}
                            />
                            <p className="text-[11px] text-muted-foreground">
                                Interest @ 18% p.a. (Sec 50) applies only on the net cash ledger
                                payment, not on ITC-offset amounts.
                            </p>
                        </div>
                    )}
                </CardContent>
            </Card>

            <Card className="lg:col-span-5">
                <CardHeader className="flex flex-row items-center justify-between pb-3">
                    <CardTitle as="h2" className="text-base">Estimated Liability</CardTitle>
                    <Badge variant={calc.delayDays > 0 ? "destructive" : "secondary"}>
                        {calc.delayDays} day{calc.delayDays === 1 ? "" : "s"} late
                    </Badge>
                </CardHeader>
                <CardContent className="space-y-3">
                    <div className="rounded-lg bg-amber-50 p-4 dark:bg-amber-950/30">
                        <p className="text-xs text-muted-foreground">Total Late Fee + Interest</p>
                        <p className="mt-1 text-3xl font-bold tabular-nums text-amber-800 dark:text-amber-300">
                            {formatINR(calc.totalPenalty)}
                        </p>
                    </div>

                    <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">
                                Late Fee ({formatINR(calc.dailyRate)}/day)
                                {calc.capped ? " · Capped" : ""}
                            </span>
                            <span className="tabular-nums font-medium">{formatINR(calc.lateFee)}</span>
                        </div>
                        <div className="flex justify-between pl-3 text-xs text-muted-foreground">
                            <span>CGST Late Fee</span>
                            <span className="tabular-nums">{formatINR(calc.cgstLateFee)}</span>
                        </div>
                        <div className="flex justify-between pl-3 text-xs text-muted-foreground">
                            <span>SGST Late Fee</span>
                            <span className="tabular-nums">{formatINR(calc.sgstLateFee)}</span>
                        </div>
                        <div className="flex justify-between border-t border-border pt-2">
                            <span className="text-muted-foreground">Interest @ 18% p.a.</span>
                            <span className="tabular-nums font-medium">
                                {formatINR(calc.interest)}
                            </span>
                        </div>
                    </div>

                    <p className="rounded-md border border-border bg-muted/40 p-2.5 text-[11px] text-muted-foreground">
                        Estimates follow standard CGST Act rules &amp; rationalized late fee caps.
                        Confirm final payable figures on the GST portal or with your CA.
                    </p>
                </CardContent>
            </Card>
        </div>
    );
}
