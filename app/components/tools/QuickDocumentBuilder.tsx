"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { ArrowRight, Plus, Printer, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatINR } from "@/lib/helpers";
import { BASE_URL } from "@/lib/variables";

const UPI_ID_RE = /^[\w.\-]{2,256}@[a-zA-Z]{2,64}$/;
const SITE_HOST = BASE_URL.replace(/^https?:\/\//, "");

export type QuickDocMode =
    | "tax_invoice"
    | "bill_of_supply"
    | "quotation"
    | "proforma"
    | "delivery_challan";

type LineItem = {
    id: string;
    name: string;
    code: string;
    qty: number;
    rate: number;
    gstPct: number;
};

type DocConfig = {
    heading: string;
    subtitle: string;
    numberLabel: string;
    defaultPrefix: string;
    secondaryDateLabel: string;
    showGstToggle: boolean;
    defaultGstEnabled: boolean;
    showUpiQr: boolean;
    showChallanFields: boolean;
    showAdvanceField: boolean;
    defaultNotes: string;
    codeLabel: string;
};

const DOC_CONFIGS: Record<QuickDocMode, DocConfig> = {
    tax_invoice: {
        heading: "TAX INVOICE",
        subtitle: "GST-compliant A4 tax invoice",
        numberLabel: "Invoice No.",
        defaultPrefix: "INV-2026-001",
        secondaryDateLabel: "Due Date",
        showGstToggle: true,
        defaultGstEnabled: true,
        showUpiQr: true,
        showChallanFields: false,
        showAdvanceField: false,
        defaultNotes: "Thank you for your business. Please pay by the due date via UPI or bank transfer.",
        codeLabel: "HSN/SAC",
    },
    bill_of_supply: {
        heading: "BILL OF SUPPLY",
        subtitle: "Non-GST / Composition / Exempt Supply",
        numberLabel: "Bill No.",
        defaultPrefix: "BOS-2026-001",
        secondaryDateLabel: "Due Date",
        showGstToggle: false,
        defaultGstEnabled: false,
        showUpiQr: true,
        showChallanFields: false,
        showAdvanceField: false,
        defaultNotes:
            "Issued under GST Composition / Exempt / Unregistered supplier category. Not eligible to collect GST.",
        codeLabel: "HSN/SAC",
    },
    quotation: {
        heading: "QUOTATION / ESTIMATE",
        subtitle: "Price proposal & project estimate",
        numberLabel: "Quote No.",
        defaultPrefix: "QT-2026-001",
        secondaryDateLabel: "Valid Until",
        showGstToggle: true,
        defaultGstEnabled: true,
        showUpiQr: false,
        showChallanFields: false,
        showAdvanceField: true,
        defaultNotes:
            "This quotation is valid until the date mentioned above. Please reply or sign to confirm acceptance.",
        codeLabel: "HSN/SAC",
    },
    proforma: {
        heading: "PROFORMA INVOICE",
        subtitle: "Preliminary bill for advance payment",
        numberLabel: "Proforma No.",
        defaultPrefix: "PI-2026-001",
        secondaryDateLabel: "Valid Until",
        showGstToggle: true,
        defaultGstEnabled: true,
        showUpiQr: true,
        showChallanFields: false,
        showAdvanceField: true,
        defaultNotes:
            "This is a Proforma Invoice issued prior to supply. A final GST Tax Invoice will follow upon confirmation/supply.",
        codeLabel: "HSN/SAC",
    },
    delivery_challan: {
        heading: "DELIVERY CHALLAN",
        subtitle: "Movement of goods (not a tax invoice)",
        numberLabel: "Challan No.",
        defaultPrefix: "DC-2026-001",
        secondaryDateLabel: "Dispatch Date",
        showGstToggle: true,
        defaultGstEnabled: false,
        showUpiQr: false,
        showChallanFields: true,
        showAdvanceField: false,
        defaultNotes:
            "Goods dispatched as per the details above. Please sign and return the duplicate copy as acknowledgement.",
        codeLabel: "HSN",
    },
};

function toLocalIsoDate(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function todayIso(): string {
    return toLocalIsoDate(new Date());
}

function addDaysIso(days: number): string {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return toLocalIsoDate(d);
}

export default function QuickDocumentBuilder({
    mode,
    locale,
}: {
    mode: QuickDocMode;
    locale: string;
}) {
    const cfg = DOC_CONFIGS[mode];

    const [docNumber, setDocNumber] = useState(cfg.defaultPrefix);
    const [docDate, setDocDate] = useState(todayIso);
    const [secondaryDate, setSecondaryDate] = useState(() => addDaysIso(15));
    const [gstEnabled, setGstEnabled] = useState(cfg.defaultGstEnabled);
    const [supplyType, setSupplyType] = useState<"intra" | "inter">("intra");

    const [sellerName, setSellerName] = useState("Acme Digital Studio");
    const [sellerGstin, setSellerGstin] = useState("");
    const [sellerAddress, setSellerAddress] = useState("Bengaluru, Karnataka");
    const [buyerName, setBuyerName] = useState("Client Company Pvt Ltd");
    const [buyerGstin, setBuyerGstin] = useState("");
    const [buyerAddress, setBuyerAddress] = useState("Mumbai, Maharashtra");

    const [upiId, setUpiId] = useState("");
    const [poNumber, setPoNumber] = useState("");
    const [advancePct, setAdvancePct] = useState(50);

    // Delivery challan fields
    const [transporter, setTransporter] = useState("");
    const [vehicleNumber, setVehicleNumber] = useState("");
    const [ewayBill, setEwayBill] = useState("");
    const [supplyReason, setSupplyReason] = useState("Supply on approval / Job work");

    const [notes, setNotes] = useState(cfg.defaultNotes);

    const [items, setItems] = useState<LineItem[]>([
        {
            id: "1",
            name:
                mode === "delivery_challan"
                    ? "Demo Hardware Unit"
                    : "Design & Development Retainer",
            code: mode === "delivery_challan" ? "8471" : "998314",
            qty: 1,
            rate: 25000,
            gstPct: 18,
        },
    ]);

    const totals = useMemo(() => {
        let taxable = 0;
        let totalTax = 0;
        for (const item of items) {
            const line = Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.rate) || 0);
            taxable += line;
            if (gstEnabled) {
                totalTax += (line * Math.max(0, Number(item.gstPct) || 0)) / 100;
            }
        }
        const grandTotal = taxable + totalTax;
        const clampedAdvancePct = Math.max(0, Math.min(100, Number(advancePct) || 0));
        const advanceDue =
            cfg.showAdvanceField && clampedAdvancePct > 0
                ? (grandTotal * clampedAdvancePct) / 100
                : 0;
        return {
            taxable,
            totalTax,
            cgst: supplyType === "intra" ? totalTax / 2 : 0,
            sgst: supplyType === "intra" ? totalTax / 2 : 0,
            igst: supplyType === "inter" ? totalTax : 0,
            grandTotal,
            advanceDue,
        };
    }, [items, gstEnabled, supplyType, cfg.showAdvanceField, advancePct]);

    const trimmedUpiId = upiId.trim();
    const isUpiValid = trimmedUpiId.length > 0 && UPI_ID_RE.test(trimmedUpiId);

    const upiUri = useMemo(() => {
        if (!cfg.showUpiQr || !isUpiValid) return null;
        const amount =
            cfg.showAdvanceField && totals.advanceDue > 0
                ? totals.advanceDue
                : totals.grandTotal;
        const params = new URLSearchParams({
            pa: trimmedUpiId,
            pn: sellerName.trim() || "BillMint Seller",
            am: amount.toFixed(2),
            cu: "INR",
            tn: `${cfg.heading} ${docNumber}`.slice(0, 40),
        });
        return `upi://pay?${params.toString()}`;
    }, [cfg.showUpiQr, cfg.showAdvanceField, cfg.heading, isUpiValid, trimmedUpiId, sellerName, totals.advanceDue, totals.grandTotal, docNumber]);

    const updateItem = (id: string, patch: Partial<LineItem>) => {
        setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    };

    const addItem = () => {
        setItems((prev) => [
            ...prev,
            {
                id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
                name: "",
                code: mode === "delivery_challan" ? "" : "998314",
                qty: 1,
                rate: 0,
                gstPct: 18,
            },
        ]);
    };

    const removeItem = (id: string) => {
        setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.id !== id) : prev));
    };

    const handlePrint = () => {
        if (typeof window !== "undefined") window.print();
    };

    return (
        <div className="grid gap-6 xl:grid-cols-12">
            {/* Left Form (Hidden when printing) */}
            <div className="print-hidden min-w-0 space-y-4 xl:col-span-5">
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle as="h2" className="text-base">Document Details</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                                <Label htmlFor="qdb-doc-number" className="text-xs">{cfg.numberLabel}</Label>
                                <Input
                                    id="qdb-doc-number"
                                    value={docNumber}
                                    onChange={(e) => setDocNumber(e.target.value)}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="qdb-doc-date" className="text-xs">Date</Label>
                                <Input
                                    id="qdb-doc-date"
                                    type="date"
                                    value={docDate}
                                    onChange={(e) => setDocDate(e.target.value)}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="qdb-secondary-date" className="text-xs">{cfg.secondaryDateLabel}</Label>
                                <Input
                                    id="qdb-secondary-date"
                                    type="date"
                                    value={secondaryDate}
                                    onChange={(e) => setSecondaryDate(e.target.value)}
                                />
                            </div>
                            {cfg.showAdvanceField && (
                                <div className="space-y-1">
                                    <Label htmlFor="qdb-po-number" className="text-xs">PO / Ref No.</Label>
                                    <Input
                                        id="qdb-po-number"
                                        value={poNumber}
                                        onChange={(e) => setPoNumber(e.target.value)}
                                        placeholder="Optional PO#"
                                    />
                                </div>
                            )}
                        </div>

                        {cfg.showAdvanceField && (
                            <div className="space-y-1">
                                <Label htmlFor="qdb-advance-pct" className="text-xs">Advance Payable (%)</Label>
                                <Input
                                    id="qdb-advance-pct"
                                    type="number"
                                    min={0}
                                    max={100}
                                    value={advancePct}
                                    onChange={(e) => setAdvancePct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                                />
                            </div>
                        )}

                        {cfg.showGstToggle && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                    type="button"
                                    aria-pressed={gstEnabled}
                                    onClick={() => setGstEnabled((v) => !v)}
                                    className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                                        gstEnabled
                                            ? "border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                            : "border-border bg-muted text-muted-foreground"
                                    }`}
                                >
                                    {gstEnabled ? "GST Enabled" : "No GST"}
                                </button>
                                {gstEnabled && (
                                    <div className="inline-flex rounded-md border border-border bg-muted p-0.5 text-xs">
                                        <button
                                            type="button"
                                            aria-pressed={supplyType === "intra"}
                                            onClick={() => setSupplyType("intra")}
                                            className={`rounded px-2.5 py-1 font-medium ${
                                                supplyType === "intra"
                                                    ? "bg-background text-foreground shadow-sm"
                                                    : "text-muted-foreground"
                                            }`}
                                        >
                                            CGST + SGST
                                        </button>
                                        <button
                                            type="button"
                                            aria-pressed={supplyType === "inter"}
                                            onClick={() => setSupplyType("inter")}
                                            className={`rounded px-2.5 py-1 font-medium ${
                                                supplyType === "inter"
                                                    ? "bg-background text-foreground shadow-sm"
                                                    : "text-muted-foreground"
                                            }`}
                                        >
                                            IGST
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}

                        {cfg.showChallanFields && (
                            <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2">
                                <div className="space-y-1">
                                    <Label htmlFor="qdb-transporter" className="text-xs">Transporter Name</Label>
                                    <Input
                                        id="qdb-transporter"
                                        value={transporter}
                                        onChange={(e) => setTransporter(e.target.value)}
                                        placeholder="BlueDart / Self"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label htmlFor="qdb-vehicle" className="text-xs">Vehicle No.</Label>
                                    <Input
                                        id="qdb-vehicle"
                                        value={vehicleNumber}
                                        onChange={(e) => setVehicleNumber(e.target.value)}
                                        placeholder="KA-01-AB-1234"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label htmlFor="qdb-eway" className="text-xs">E-Way Bill Ref</Label>
                                    <Input
                                        id="qdb-eway"
                                        value={ewayBill}
                                        onChange={(e) => setEwayBill(e.target.value)}
                                        placeholder="12-digit number"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label htmlFor="qdb-reason" className="text-xs">Reason for Supply</Label>
                                    <Input
                                        id="qdb-reason"
                                        value={supplyReason}
                                        onChange={(e) => setSupplyReason(e.target.value)}
                                    />
                                </div>
                            </div>
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle as="h2" className="text-base">Seller &amp; Client</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                                <Label htmlFor="qdb-seller-name" className="text-xs">From (Your Name / Business)</Label>
                                <Input
                                    id="qdb-seller-name"
                                    value={sellerName}
                                    onChange={(e) => setSellerName(e.target.value)}
                                />
                            </div>
                            {mode !== "bill_of_supply" && (
                                <div className="space-y-1">
                                    <Label htmlFor="qdb-seller-gstin" className="text-xs">Your GSTIN</Label>
                                    <Input
                                        id="qdb-seller-gstin"
                                        value={sellerGstin}
                                        onChange={(e) => setSellerGstin(e.target.value.toUpperCase())}
                                        placeholder="29AAAAA0000A1Z5"
                                    />
                                </div>
                            )}
                            <div className="space-y-1 sm:col-span-2">
                                <Label htmlFor="qdb-seller-addr" className="text-xs">Your Address / City, State</Label>
                                <Input
                                    id="qdb-seller-addr"
                                    value={sellerAddress}
                                    onChange={(e) => setSellerAddress(e.target.value)}
                                />
                            </div>
                        </div>

                        <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
                            <div className="space-y-1">
                                <Label htmlFor="qdb-buyer-name" className="text-xs">Bill / Ship To</Label>
                                <Input
                                    id="qdb-buyer-name"
                                    value={buyerName}
                                    onChange={(e) => setBuyerName(e.target.value)}
                                />
                            </div>
                            {mode !== "bill_of_supply" && (
                                <div className="space-y-1">
                                    <Label htmlFor="qdb-buyer-gstin" className="text-xs">Client GSTIN</Label>
                                    <Input
                                        id="qdb-buyer-gstin"
                                        value={buyerGstin}
                                        onChange={(e) => setBuyerGstin(e.target.value.toUpperCase())}
                                        placeholder="Optional"
                                    />
                                </div>
                            )}
                            <div className="space-y-1 sm:col-span-2">
                                <Label htmlFor="qdb-buyer-addr" className="text-xs">Client Address</Label>
                                <Input
                                    id="qdb-buyer-addr"
                                    value={buyerAddress}
                                    onChange={(e) => setBuyerAddress(e.target.value)}
                                />
                            </div>
                        </div>

                        {cfg.showUpiQr && (
                            <div className="space-y-1 border-t border-border pt-3">
                                <Label htmlFor="qdb-upi-id" className="text-xs">UPI ID (adds scannable QR code)</Label>
                                <Input
                                    id="qdb-upi-id"
                                    value={upiId}
                                    onChange={(e) => setUpiId(e.target.value)}
                                    placeholder="yourname@okaxis"
                                />
                                {trimmedUpiId && !isUpiValid && (
                                    <p className="text-[11px] text-amber-700 dark:text-amber-400">
                                        Enter a valid UPI ID (e.g. name@okaxis) to display the QR code.
                                    </p>
                                )}
                            </div>
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-3">
                        <CardTitle as="h2" className="text-base">Line Items</CardTitle>
                        <Button type="button" variant="outline" size="sm" onClick={addItem}>
                            <Plus className="mr-1 h-3.5 w-3.5" />
                            Add Row
                        </Button>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        {items.map((item) => (
                            <div
                                key={item.id}
                                className="space-y-2 rounded-lg border border-border bg-muted/30 p-3"
                            >
                                <div className="flex items-center gap-2">
                                    <Input
                                        value={item.name}
                                        onChange={(e) => updateItem(item.id, { name: e.target.value })}
                                        aria-label="Item or service description"
                                        placeholder="Item or service description"
                                        className="flex-1"
                                    />
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => removeItem(item.id)}
                                        aria-label="Remove item"
                                        disabled={items.length === 1}
                                    >
                                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                                    </Button>
                                </div>
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                    <Input
                                        value={item.code}
                                        onChange={(e) => updateItem(item.id, { code: e.target.value })}
                                        aria-label={cfg.codeLabel}
                                        placeholder={cfg.codeLabel}
                                    />
                                    <Input
                                        type="number"
                                        min={0}
                                        value={item.qty}
                                        onChange={(e) =>
                                            updateItem(item.id, { qty: Math.max(0, Number(e.target.value) || 0) })
                                        }
                                        aria-label="Quantity"
                                        placeholder="Qty"
                                    />
                                    <Input
                                        type="number"
                                        min={0}
                                        value={item.rate}
                                        onChange={(e) =>
                                            updateItem(item.id, { rate: Math.max(0, Number(e.target.value) || 0) })
                                        }
                                        aria-label="Unit rate in INR"
                                        placeholder="Rate ₹"
                                    />
                                    {gstEnabled && (
                                        <Input
                                            type="number"
                                            min={0}
                                            max={100}
                                            value={item.gstPct}
                                            onChange={(e) =>
                                                updateItem(item.id, {
                                                    gstPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                                })
                                            }
                                            aria-label="GST percentage"
                                            placeholder="GST %"
                                        />
                                    )}
                                </div>
                            </div>
                        ))}
                    </CardContent>
                </Card>

                <Card>
                    <CardContent className="space-y-2 pt-5">
                        <Label htmlFor="qdb-notes" className="text-xs">Notes &amp; Terms</Label>
                        <Textarea
                            id="qdb-notes"
                            rows={2}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                        />
                    </CardContent>
                </Card>
            </div>

            {/* Right Live A4 Preview & Print Action */}
            <div className="min-w-0 space-y-3 xl:col-span-7">
                <div className="print-hidden flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-2.5">
                    <p className="text-xs text-muted-foreground">
                        Instant A4 PDF — choose <strong>&ldquo;Save as PDF&rdquo;</strong> in the
                        print dialog (zero login, zero cost).
                    </p>
                    <div className="flex flex-wrap gap-2">
                        {(mode === "tax_invoice" || mode === "bill_of_supply") && (
                            <Button asChild variant="outline" size="sm">
                                <Link href={`/${locale}`}>
                                    Full Builder
                                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                                </Link>
                            </Button>
                        )}
                        <Button type="button" variant="brand" size="sm" onClick={handlePrint}>
                            <Printer className="mr-1.5 h-4 w-4" />
                            Download / Print PDF
                        </Button>
                    </div>
                </div>

                <div className="billmint-print-sheet rounded-xl border border-border bg-white p-6 text-slate-900 shadow-sm sm:p-8">
                    {/* Sheet Header */}
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
                        <div>
                            <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                                {cfg.heading}
                            </h2>
                            <p className="text-xs text-slate-500">{cfg.subtitle}</p>
                            <p className="mt-2 text-sm font-semibold text-slate-900">
                                {sellerName || "Seller Name"}
                            </p>
                            <p className="text-xs text-slate-600">{sellerAddress}</p>
                            {sellerGstin && (
                                <p className="font-mono text-xs text-slate-700">
                                    GSTIN: {sellerGstin}
                                </p>
                            )}
                        </div>
                        <div className="text-right text-xs text-slate-700">
                            <p>
                                <span className="text-slate-500">{cfg.numberLabel}: </span>
                                <strong className="font-mono text-slate-900">{docNumber}</strong>
                            </p>
                            <p className="mt-0.5">
                                <span className="text-slate-500">Date: </span>
                                <strong>{docDate}</strong>
                            </p>
                            <p className="mt-0.5">
                                <span className="text-slate-500">{cfg.secondaryDateLabel}: </span>
                                <strong>{secondaryDate}</strong>
                            </p>
                            {poNumber && (
                                <p className="mt-0.5">
                                    <span className="text-slate-500">PO Ref: </span>
                                    <strong className="font-mono">{poNumber}</strong>
                                </p>
                            )}
                        </div>
                    </div>

                    {/* Buyer & Challan Metadata */}
                    <div className="mt-4 grid gap-4 border-b border-slate-200 pb-4 sm:grid-cols-2">
                        <div className="text-xs">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                {mode === "delivery_challan" ? "Consignee / Deliver To" : "Bill To"}
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-900">
                                {buyerName || "Client Name"}
                            </p>
                            <p className="text-slate-600">{buyerAddress}</p>
                            {buyerGstin && (
                                <p className="font-mono text-slate-700">GSTIN: {buyerGstin}</p>
                            )}
                        </div>
                        {cfg.showChallanFields && (
                            <div className="space-y-0.5 text-xs text-slate-700 sm:text-right">
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    Dispatch Details
                                </p>
                                {transporter && <p>Transporter: <strong>{transporter}</strong></p>}
                                {vehicleNumber && <p>Vehicle: <strong className="font-mono">{vehicleNumber}</strong></p>}
                                {ewayBill && <p>E-Way Bill: <strong className="font-mono">{ewayBill}</strong></p>}
                                <p>Reason: {supplyReason}</p>
                            </div>
                        )}
                    </div>

                    {/* Items Table */}
                    <div className="mt-4 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead>
                                <tr className="border-b border-slate-300 text-[11px] uppercase tracking-wider text-slate-500">
                                    <th className="py-2 pr-2">Description</th>
                                    <th className="py-2 pr-2">{cfg.codeLabel}</th>
                                    <th className="py-2 pr-2 text-right">Qty</th>
                                    <th className="py-2 pr-2 text-right">Rate</th>
                                    {gstEnabled && <th className="py-2 pr-2 text-right">GST</th>}
                                    <th className="py-2 text-right">Amount</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {items.map((item) => {
                                    const base = Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.rate) || 0);
                                    return (
                                        <tr key={item.id}>
                                            <td className="py-2.5 pr-2 font-medium text-slate-900">
                                                {item.name || "—"}
                                            </td>
                                            <td className="py-2.5 pr-2 font-mono text-slate-600">
                                                {item.code || "—"}
                                            </td>
                                            <td className="py-2.5 pr-2 text-right tabular-nums">
                                                {item.qty}
                                            </td>
                                            <td className="py-2.5 pr-2 text-right tabular-nums">
                                                {formatINR(item.rate)}
                                            </td>
                                            {gstEnabled && (
                                                <td className="py-2.5 pr-2 text-right tabular-nums text-slate-600">
                                                    {item.gstPct}%
                                                </td>
                                            )}
                                            <td className="py-2.5 text-right font-medium tabular-nums text-slate-900">
                                                {formatINR(base)}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    {/* Totals + Optional UPI QR */}
                    <div className="mt-5 flex flex-wrap items-end justify-between gap-4 border-t border-slate-200 pt-4">
                        <div className="flex items-center gap-3">
                            {upiUri && (
                                <div className="rounded-md border border-slate-200 bg-white p-1.5">
                                    <QRCodeSVG value={upiUri} size={84} level="M" />
                                    <p className="mt-1 text-center text-[9px] font-medium text-slate-500">
                                        Scan to pay via UPI
                                    </p>
                                </div>
                            )}
                            <div className="max-w-xs text-[11px] leading-relaxed text-slate-600">
                                {notes}
                            </div>
                        </div>

                        <div className="w-full max-w-[240px] space-y-1 text-xs">
                            <div className="flex justify-between text-slate-600">
                                <span>Taxable / Subtotal</span>
                                <span className="tabular-nums">{formatINR(totals.taxable)}</span>
                            </div>
                            {gstEnabled && supplyType === "intra" && (
                                <>
                                    <div className="flex justify-between text-slate-600">
                                        <span>CGST</span>
                                        <span className="tabular-nums">{formatINR(totals.cgst)}</span>
                                    </div>
                                    <div className="flex justify-between text-slate-600">
                                        <span>SGST</span>
                                        <span className="tabular-nums">{formatINR(totals.sgst)}</span>
                                    </div>
                                </>
                            )}
                            {gstEnabled && supplyType === "inter" && (
                                <div className="flex justify-between text-slate-600">
                                    <span>IGST</span>
                                    <span className="tabular-nums">{formatINR(totals.igst)}</span>
                                </div>
                            )}
                            <div className="flex justify-between border-t border-slate-900 pt-1.5 text-sm font-bold text-slate-900">
                                <span>Total</span>
                                <span className="tabular-nums">{formatINR(totals.grandTotal)}</span>
                            </div>
                            {cfg.showAdvanceField && totals.advanceDue > 0 && (
                                <div className="flex justify-between rounded bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-900">
                                    <span>Advance Due ({Math.max(0, Math.min(100, Number(advancePct) || 0))}%)</span>
                                    <span className="tabular-nums">
                                        {formatINR(totals.advanceDue)}
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Subtle Free Footer Watermark */}
                    <div className="mt-8 flex items-center justify-between border-t border-slate-100 pt-3 text-[10px] text-slate-400">
                        <span>Made with BillMint (Free Plan) — {SITE_HOST}</span>
                        <span className="font-medium text-slate-500">Authorised Signatory</span>
                    </div>
                </div>
            </div>
        </div>
    );
}
