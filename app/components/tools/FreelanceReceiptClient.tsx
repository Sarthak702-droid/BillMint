"use client";

import { useMemo, useState } from "react";
import { Printer } from "lucide-react";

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
import { Textarea } from "@/components/ui/textarea";
import { formatINR } from "@/lib/helpers";
import { BASE_URL } from "@/lib/variables";

const SITE_HOST = BASE_URL.replace(/^https?:\/\//, "");

function localTodayIso(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function FreelanceReceiptClient() {
    const [receiptNo, setReceiptNo] = useState("RCPT-2026-001");
    const [paymentDate, setPaymentDate] = useState(localTodayIso);
    const [freelancerName, setFreelancerName] = useState("Ananya Roy");
    const [freelancerPan, setFreelancerPan] = useState("");
    const [clientName, setClientName] = useState("Kalinga Labs Pvt Ltd");
    const [invoiceRef, setInvoiceRef] = useState("INV-2026-014");
    const [milestone, setMilestone] = useState("UI/UX Design Sprint — Milestone 1");
    const [grossAmount, setGrossAmount] = useState(50000);
    const [tdsRate, setTdsRate] = useState("10");
    const [paymentMode, setPaymentMode] = useState("UPI");
    const [utrRef, setUtrRef] = useState("UTR412398765432");
    const [notes, setNotes] = useState(
        "Payment received in full against the referenced invoice / milestone."
    );

    const calc = useMemo(() => {
        const gross = Math.max(0, Number(grossAmount) || 0);
        const rate = Math.max(0, Math.min(30, Number(tdsRate) || 0));
        const tdsAmount = (gross * rate) / 100;
        const netReceived = gross - tdsAmount;
        return { gross, rate, tdsAmount, netReceived };
    }, [grossAmount, tdsRate]);

    return (
        <div className="grid gap-6 xl:grid-cols-12">
            <div className="print-hidden min-w-0 space-y-4 xl:col-span-5">
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle as="h2" className="text-base">Receipt &amp; TDS Details</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                                <Label htmlFor="fr-receipt-no" className="text-xs">Receipt No.</Label>
                                <Input
                                    id="fr-receipt-no"
                                    value={receiptNo}
                                    onChange={(e) => setReceiptNo(e.target.value)}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="fr-payment-date" className="text-xs">Payment Date</Label>
                                <Input
                                    id="fr-payment-date"
                                    type="date"
                                    value={paymentDate}
                                    onChange={(e) => setPaymentDate(e.target.value)}
                                />
                            </div>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                                <Label htmlFor="fr-freelancer-name" className="text-xs">Freelancer / Contractor Name</Label>
                                <Input
                                    id="fr-freelancer-name"
                                    value={freelancerName}
                                    onChange={(e) => setFreelancerName(e.target.value)}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="fr-freelancer-pan" className="text-xs">Your PAN (Optional)</Label>
                                <Input
                                    id="fr-freelancer-pan"
                                    value={freelancerPan}
                                    onChange={(e) => setFreelancerPan(e.target.value.toUpperCase())}
                                    placeholder="ABCDE1234F"
                                    maxLength={10}
                                />
                            </div>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                                <Label htmlFor="fr-client-name" className="text-xs">Received From (Client)</Label>
                                <Input
                                    id="fr-client-name"
                                    value={clientName}
                                    onChange={(e) => setClientName(e.target.value)}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="fr-invoice-ref" className="text-xs">Against Invoice / Contract Ref</Label>
                                <Input
                                    id="fr-invoice-ref"
                                    value={invoiceRef}
                                    onChange={(e) => setInvoiceRef(e.target.value)}
                                />
                            </div>
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="fr-milestone" className="text-xs">Service / Milestone Description</Label>
                            <Input
                                id="fr-milestone"
                                value={milestone}
                                onChange={(e) => setMilestone(e.target.value)}
                            />
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                                <Label htmlFor="fr-gross-amount" className="text-xs">Gross Fee (₹)</Label>
                                <Input
                                    id="fr-gross-amount"
                                    type="number"
                                    min={0}
                                    value={grossAmount}
                                    onChange={(e) => setGrossAmount(Math.max(0, Number(e.target.value) || 0))}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="fr-tds-rate" className="text-xs">TDS Deducted</Label>
                                <Select value={tdsRate} onValueChange={setTdsRate}>
                                    <SelectTrigger id="fr-tds-rate">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="0">0% (No TDS)</SelectItem>
                                        <SelectItem value="1">1% (194C Individual)</SelectItem>
                                        <SelectItem value="2">2% (194J Tech / 194C Firm)</SelectItem>
                                        <SelectItem value="10">10% (194J Professional)</SelectItem>
                                        <SelectItem value="20">20% (No PAN — 206AA)</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                                <Label htmlFor="fr-payment-mode" className="text-xs">Payment Mode</Label>
                                <Select value={paymentMode} onValueChange={setPaymentMode}>
                                    <SelectTrigger id="fr-payment-mode">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="UPI">UPI</SelectItem>
                                        <SelectItem value="NEFT / IMPS">NEFT / IMPS</SelectItem>
                                        <SelectItem value="RTGS">RTGS</SelectItem>
                                        <SelectItem value="International Wire / Wise">
                                            Wire / Wise / Payoneer
                                        </SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="fr-utr-ref" className="text-xs">UTR / Transaction Ref</Label>
                                <Input
                                    id="fr-utr-ref"
                                    value={utrRef}
                                    onChange={(e) => setUtrRef(e.target.value)}
                                />
                            </div>
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="fr-notes" className="text-xs">Acknowledgement Note</Label>
                            <Textarea
                                id="fr-notes"
                                rows={2}
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                            />
                        </div>
                    </CardContent>
                </Card>
            </div>

            <div className="min-w-0 space-y-3 xl:col-span-7">
                <div className="print-hidden flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-2.5">
                    <p className="text-xs text-muted-foreground">
                        Net received:{" "}
                        <strong className="tabular-nums text-foreground">
                            {formatINR(calc.netReceived)}
                        </strong>
                    </p>
                    <Button type="button" variant="brand" size="sm" onClick={() => window.print()}>
                        <Printer className="mr-1.5 h-4 w-4" />
                        Print / Save PDF
                    </Button>
                </div>

                <div className="billmint-print-sheet rounded-xl border border-border bg-white p-6 text-slate-900 shadow-sm sm:p-8">
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-emerald-700 pb-4">
                        <div>
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                                Payment Confirmation
                            </p>
                            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                                PAYMENT RECEIPT
                            </h2>
                            <p className="mt-1 text-sm font-semibold text-slate-800">
                                {freelancerName}
                            </p>
                            {freelancerPan && (
                                <p className="font-mono text-xs text-slate-600">
                                    PAN: {freelancerPan}
                                </p>
                            )}
                        </div>
                        <div className="text-right text-xs text-slate-700">
                            <p>
                                Receipt No.: <strong className="font-mono">{receiptNo}</strong>
                            </p>
                            <p className="mt-0.5">
                                Date: <strong>{paymentDate}</strong>
                            </p>
                            {invoiceRef && (
                                <p className="mt-0.5">
                                    Invoice Ref: <strong className="font-mono">{invoiceRef}</strong>
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="mt-5 grid gap-4 sm:grid-cols-2">
                        <div className="rounded-lg bg-slate-50 p-4 text-xs">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                Received From
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-900">
                                {clientName}
                            </p>
                            <p className="mt-2 text-slate-600">For: {milestone}</p>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-4 text-xs">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                Transaction Details
                            </p>
                            <p className="mt-1">
                                Mode: <strong>{paymentMode}</strong>
                            </p>
                            {utrRef && (
                                <p className="mt-0.5 font-mono text-slate-700">Ref: {utrRef}</p>
                            )}
                            <p className="mt-1 font-semibold text-emerald-700">Status: PAID</p>
                        </div>
                    </div>

                    <div className="mt-6 space-y-2 border-t border-slate-200 pt-4 text-xs">
                        <div className="flex justify-between">
                            <span className="text-slate-600">Gross Invoice / Fee Amount</span>
                            <span className="tabular-nums font-medium">{formatINR(calc.gross)}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-slate-600">
                                Less: TDS Deducted ({calc.rate}%)
                            </span>
                            <span className="tabular-nums text-amber-700">
                                - {formatINR(calc.tdsAmount)}
                            </span>
                        </div>
                        <div className="flex justify-between border-t border-slate-900 pt-2 text-base font-bold">
                            <span>Net Amount Received</span>
                            <span className="tabular-nums text-emerald-700">
                                {formatINR(calc.netReceived)}
                            </span>
                        </div>
                    </div>

                    <p className="mt-5 text-xs text-slate-600">{notes}</p>

                    <div className="mt-10 flex items-end justify-between border-t border-slate-100 pt-3 text-[10px] text-slate-400">
                        <span>Made with BillMint (Free Plan) — {SITE_HOST}</span>
                        <div className="w-44 border-t border-slate-400 pt-1 text-center text-slate-600">
                            {freelancerName} (Signature)
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
