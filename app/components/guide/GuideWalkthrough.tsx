"use client";

import React, { useId, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
    ArrowRight,
    Check,
    Download,
    FileSpreadsheet,
    MessageCircle,
    Printer,
} from "lucide-react";

import { Link } from "@/i18n/navigation";

export type GuideStepItem = {
    title: string;
    body: string;
};

type TemplateKey = "classic" | "modern" | "sidebar" | "minimal";
type OutputChannel = "pdf" | "whatsapp" | "csv";

const STEP_TARGETS = [
    { href: "/?step=from-and-to", label: "Try Step 1 in Builder" },
    { href: "/?step=payment", label: "Try Step 2 in Builder" },
    { href: "/?step=summary", label: "Open Builder Summary" },
] as const;

const MINI_TEMPLATES: { id: TemplateKey; name: string }[] = [
    { id: "classic", name: "Classic" },
    { id: "modern", name: "Modern" },
    { id: "sidebar", name: "Sidebar" },
    { id: "minimal", name: "Minimal" },
];

const ACCENTS = [
    { label: "Emerald", hex: "#047857" },
    { label: "Cobalt", hex: "#1d4ed8" },
    { label: "Slate", hex: "#0f172a" },
] as const;



export default function GuideWalkthrough({
    steps,
}: {
    steps: GuideStepItem[];
}) {
    const [activeStep, setActiveStep] = useState(0);
    const tabsBaseId = useId();
    const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

    const handleTabKeyDown = (
        e: React.KeyboardEvent<HTMLButtonElement>,
        index: number
    ) => {
        if (steps.length === 0) return;
        let nextIndex: number | null = null;
        if (e.key === "ArrowDown" || e.key === "ArrowRight") {
            nextIndex = (index + 1) % steps.length;
        } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
            nextIndex = (index - 1 + steps.length) % steps.length;
        } else if (e.key === "Home") {
            nextIndex = 0;
        } else if (e.key === "End") {
            nextIndex = steps.length - 1;
        }
        if (nextIndex !== null) {
            e.preventDefault();
            setActiveStep(nextIndex);
            tabRefs.current[nextIndex]?.focus();
        }
    };

    // Step 1 interactive state
    const [docType, setDocType] = useState<"tax_invoice" | "bill_of_supply">(
        "tax_invoice"
    );
    const [supplyRoute, setSupplyRoute] = useState<"intra" | "inter">("intra");

    // Step 2 interactive state
    const [miniTemplate, setMiniTemplate] = useState<TemplateKey>("classic");
    const [accentHex, setAccentHex] = useState<string>(ACCENTS[0].hex);

    // Step 3 interactive state
    const [outputChannel, setOutputChannel] = useState<OutputChannel>("pdf");

    const isGst = docType === "tax_invoice";
    const subtotal = 20000;
    const taxTotal = isGst ? 3600 : 0;
    const grandTotal = subtotal + taxTotal;
    const formattedGrandTotal = grandTotal.toLocaleString("en-IN");
    const formattedGrandTotalDecimals = `${formattedGrandTotal}.00`;
    const sampleUpiUri = `upi://pay?pa=arjun@okicici&pn=Arjun%20Studio&am=${grandTotal.toFixed(2)}&cu=INR&tn=INV-2026-041`;

    const activeTarget = STEP_TARGETS[activeStep] ?? STEP_TARGETS[0];

    return (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.15fr)] lg:items-start lg:gap-8">
            {/* Interactive step selector */}
            <div
                className="divide-y divide-border rounded-xl border border-border bg-card"
                role="tablist"
                aria-label="BillMint workflow steps"
                aria-orientation="vertical"
            >
                {steps.map((step, index) => {
                    const isSelected = activeStep === index;
                    const tabId = `${tabsBaseId}-tab-${index}`;
                    const panelId = `${tabsBaseId}-panel`;
                    return (
                        <button
                            key={step.title}
                            ref={(el) => {
                                tabRefs.current[index] = el;
                            }}
                            id={tabId}
                            type="button"
                            role="tab"
                            aria-selected={isSelected}
                            aria-controls={panelId}
                            tabIndex={isSelected ? 0 : -1}
                            onClick={() => setActiveStep(index)}
                            onKeyDown={(e) => handleTabKeyDown(e, index)}
                            className={`group relative flex w-full items-start gap-3.5 px-4 py-4 text-start transition-colors first:rounded-t-xl last:rounded-b-xl sm:px-5 sm:py-5 ${
                                isSelected
                                    ? "bg-muted/50"
                                    : "hover:bg-muted/30"
                            }`}
                        >
                            {isSelected && (
                                <span
                                    aria-hidden="true"
                                    className="absolute inset-y-3 start-0 w-[3px] rounded-e-full bg-emerald-600 dark:bg-emerald-400"
                                />
                            )}
                            <span
                                className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-xs font-semibold tabular-nums transition-colors ${
                                    isSelected
                                        ? "bg-emerald-700 text-white dark:bg-emerald-500 dark:text-slate-950"
                                        : "border border-border bg-background text-muted-foreground group-hover:text-foreground"
                                }`}
                            >
                                0{index + 1}
                            </span>
                            <div className="min-w-0 flex-1">
                                <p
                                    className={`text-sm font-semibold tracking-tight sm:text-base ${
                                        isSelected
                                            ? "text-foreground"
                                            : "text-foreground/85 group-hover:text-foreground"
                                    }`}
                                >
                                    {step.title}
                                </p>
                                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                                    {step.body}
                                </p>
                            </div>
                        </button>
                    );
                })}
            </div>

            {/* Tactile interactive product canvas */}
            <div className="overflow-hidden rounded-xl border border-border bg-ground">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/80 px-4 py-2.5">
                    <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        Interactive Preview · Step 0{activeStep + 1}
                    </span>
                    <Link
                        href={activeTarget.href}
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 transition-colors hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
                    >
                        {activeTarget.label}
                        <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                </div>

                <div
                    id={`${tabsBaseId}-panel`}
                    role="tabpanel"
                    aria-labelledby={`${tabsBaseId}-tab-${activeStep}`}
                    tabIndex={0}
                    className="p-4 sm:p-5"
                >
                    {activeStep === 0 && (
                        <div className="space-y-4">
                            {/* Mini controls mirroring BillMint's top mode toggle */}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div
                                    className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs font-medium"
                                    role="group"
                                    aria-label="Document type simulation"
                                >
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setDocType("tax_invoice")
                                        }
                                        aria-pressed={isGst}
                                        className={`rounded-md px-2.5 py-1 transition-colors ${
                                            isGst
                                                ? "bg-emerald-700 text-white dark:bg-emerald-600"
                                                : "text-muted-foreground hover:text-foreground"
                                        }`}
                                    >
                                        Tax Invoice (GST)
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setDocType("bill_of_supply")
                                        }
                                        aria-pressed={!isGst}
                                        className={`rounded-md px-2.5 py-1 transition-colors ${
                                            !isGst
                                                ? "bg-foreground text-background"
                                                : "text-muted-foreground hover:text-foreground"
                                        }`}
                                    >
                                        Bill of Supply
                                    </button>
                                </div>

                                {isGst && (
                                    <div
                                        className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs font-medium"
                                        role="group"
                                        aria-label="Place of supply simulation"
                                    >
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setSupplyRoute("intra")
                                            }
                                            aria-pressed={
                                                supplyRoute === "intra"
                                            }
                                            className={`rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors ${
                                                supplyRoute === "intra"
                                                    ? "bg-muted text-foreground"
                                                    : "text-muted-foreground hover:text-foreground"
                                            }`}
                                        >
                                            27 → 27 Intra
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setSupplyRoute("inter")
                                            }
                                            aria-pressed={
                                                supplyRoute === "inter"
                                            }
                                            className={`rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors ${
                                                supplyRoute === "inter"
                                                    ? "bg-muted text-foreground"
                                                    : "text-muted-foreground hover:text-foreground"
                                            }`}
                                        >
                                            27 → 29 Inter
                                        </button>
                                    </div>
                                )}
                            </div>

                            {/* Crisp A4-like light preview */}
                            <div className="rounded-lg border border-border/70 bg-white p-4 text-slate-900 paper-shadow sm:p-5">
                                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                                    <div>
                                        <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                                            {isGst
                                                ? "Tax Invoice"
                                                : "Bill of Supply"}
                                        </p>
                                        <p className="mt-0.5 text-sm font-bold text-slate-900">
                                            Arjun Design Studio
                                        </p>
                                        <p className="mt-0.5 font-mono text-[11px] text-slate-600">
                                            {isGst
                                                ? "GSTIN 27AABCU9603R1ZM · 27 Maharashtra"
                                                : "Unregistered / Composition · Non-GST"}
                                        </p>
                                    </div>
                                    <div className="text-end">
                                        <p className="font-mono text-xs font-semibold text-slate-800">
                                            INV-2026-041
                                        </p>
                                        <p className="mt-0.5 text-[11px] text-slate-500">
                                            Place of Supply:{" "}
                                            <span className="font-medium text-slate-700">
                                                {isGst &&
                                                supplyRoute === "inter"
                                                    ? "29 Karnataka"
                                                    : "27 Maharashtra"}
                                            </span>
                                        </p>
                                    </div>
                                </div>

                                <div className="mt-3 space-y-2 text-xs">
                                    <div className="flex items-center justify-between text-slate-600">
                                        <span>
                                            Product UI Architecture
                                            {isGst && (
                                                <span className="ms-1.5 font-mono text-[10px] text-slate-400">
                                                    SAC 998314
                                                </span>
                                            )}
                                        </span>
                                        <span className="font-mono tabular-nums text-slate-900">
                                            ₹20,000.00
                                        </span>
                                    </div>

                                    {isGst ? (
                                        supplyRoute === "intra" ? (
                                            <>
                                                <div className="flex items-center justify-between text-slate-600">
                                                    <span>
                                                        CGST @ 9% (Intra-state)
                                                    </span>
                                                    <span className="font-mono tabular-nums">
                                                        ₹1,800.00
                                                    </span>
                                                </div>
                                                <div className="flex items-center justify-between text-slate-600">
                                                    <span>
                                                        SGST @ 9% (Intra-state)
                                                    </span>
                                                    <span className="font-mono tabular-nums">
                                                        ₹1,800.00
                                                    </span>
                                                </div>
                                            </>
                                        ) : (
                                            <div className="flex items-center justify-between text-slate-600">
                                                <span>
                                                    IGST @ 18% (Inter-state)
                                                </span>
                                                <span className="font-mono tabular-nums">
                                                    ₹3,600.00
                                                </span>
                                            </div>
                                        )
                                    ) : (
                                        <div className="flex items-center justify-between text-slate-500">
                                            <span>
                                                GST (hidden in Bill of Supply)
                                            </span>
                                            <span className="font-mono tabular-nums">
                                                —
                                            </span>
                                        </div>
                                    )}

                                    <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                                        <span>Grand Total</span>
                                        <span className="font-mono tabular-nums">
                                            ₹
                                            {grandTotal.toLocaleString("en-IN", {
                                                minimumFractionDigits: 2,
                                            })}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {activeStep === 1 && (
                        <div className="space-y-4">
                            {/* Template + Accent controls */}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1">
                                    {MINI_TEMPLATES.map((tpl) => {
                                        const selected =
                                            miniTemplate === tpl.id;
                                        return (
                                            <button
                                                key={tpl.id}
                                                type="button"
                                                onClick={() =>
                                                    setMiniTemplate(tpl.id)
                                                }
                                                aria-pressed={selected}
                                                className={`rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                                                    selected
                                                        ? "border-foreground bg-foreground text-background"
                                                        : "border-border bg-card text-muted-foreground hover:text-foreground"
                                                }`}
                                            >
                                                {tpl.name}
                                            </button>
                                        );
                                    })}
                                    <span className="px-1.5 font-mono text-[11px] text-muted-foreground">
                                        +9 more
                                    </span>
                                </div>

                                <div
                                    className="flex items-center gap-1.5"
                                    aria-label="Accent colour"
                                >
                                    {ACCENTS.map((c) => (
                                        <button
                                            key={c.hex}
                                            type="button"
                                            onClick={() => setAccentHex(c.hex)}
                                            aria-label={`Accent ${c.label}`}
                                            aria-pressed={accentHex === c.hex}
                                            className={`flex h-5 w-5 items-center justify-center rounded-full border transition-transform ${
                                                accentHex === c.hex
                                                    ? "scale-110 border-foreground ring-2 ring-ring ring-offset-1 ring-offset-ground"
                                                    : "border-border/80"
                                            }`}
                                            style={{ backgroundColor: c.hex }}
                                        >
                                            {accentHex === c.hex && (
                                                <Check className="h-3 w-3 text-white" />
                                            )}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Live miniature A4 invoice + scannable NPCI UPI QR */}
                            <div className="relative overflow-hidden rounded-lg border border-border/70 bg-white text-slate-900 paper-shadow">
                                {miniTemplate === "modern" && (
                                    <div
                                        className="h-1.5 w-full"
                                        style={{ backgroundColor: accentHex }}
                                    />
                                )}
                                {miniTemplate === "sidebar" && (
                                    <div
                                        className="absolute inset-y-0 start-0 w-2"
                                        style={{ backgroundColor: accentHex }}
                                    />
                                )}

                                <div
                                    className={`p-4 sm:p-5 ${
                                        miniTemplate === "sidebar" ? "ps-6" : ""
                                    }`}
                                >
                                    <div className="flex items-start justify-between gap-4">
                                        <div>
                                            <p
                                                className="text-[10px] font-semibold uppercase tracking-wider"
                                                style={{
                                                    color:
                                                        miniTemplate ===
                                                        "minimal"
                                                            ? "#475569"
                                                            : accentHex,
                                                }}
                                            >
                                                {miniTemplate === "minimal"
                                                    ? "Invoice"
                                                    : isGst
                                                      ? "Tax Invoice"
                                                      : "Bill of Supply"}
                                            </p>
                                            <p className="mt-0.5 text-sm font-bold text-slate-900">
                                                Arjun Design Studio
                                            </p>
                                            <p className="text-[11px] text-slate-500">
                                                Bill To: Acme Retail Pvt Ltd
                                            </p>
                                        </div>

                                        <div className="text-end">
                                            <p className="font-mono text-xs font-semibold text-slate-900">
                                                INV-2026-041
                                            </p>
                                            <p className="mt-0.5 font-mono text-xs font-bold tabular-nums text-slate-900">
                                                ₹{formattedGrandTotalDecimals}
                                            </p>
                                        </div>
                                    </div>

                                    <div className="mt-4 flex flex-col items-start justify-between gap-4 border-t border-slate-200 pt-3 sm:flex-row sm:items-center">
                                        <div className="space-y-1 text-[11px] text-slate-600">
                                            <p className="font-semibold text-slate-800">
                                                Bank &amp; UPI Details
                                            </p>
                                            <p className="font-mono">
                                                UPI: arjun@okicici
                                            </p>
                                            <p className="font-mono">
                                                IFSC: ICIC0000412 · HDFC/ICICI
                                            </p>
                                            <p className="pt-1 text-[10px] text-slate-500">
                                                Tip: Click any block on the
                                                live preview to edit its field.
                                            </p>
                                        </div>

                                        <div className="flex shrink-0 items-center gap-3 rounded-md border border-slate-200 bg-slate-50/70 p-2">
                                            <div className="rounded bg-white p-1">
                                                <QRCodeSVG
                                                    value={sampleUpiUri}
                                                    size={64}
                                                    level="M"
                                                    includeMargin={false}
                                                />
                                            </div>
                                            <div className="text-start">
                                                <p
                                                    className="text-[10px] font-semibold uppercase tracking-wider"
                                                    style={{
                                                        color: accentHex,
                                                    }}
                                                >
                                                    Scan &amp; Pay
                                                </p>
                                                <p className="mt-0.5 font-mono text-xs font-bold tabular-nums text-slate-900">
                                                    ₹{formattedGrandTotal}
                                                </p>
                                                <p className="text-[10px] text-slate-500">
                                                    GPay · PhonePe
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {activeStep === 2 && (
                        <div className="space-y-4">
                            <div
                                className="inline-flex flex-wrap rounded-lg border border-border bg-card p-0.5 text-xs font-medium"
                                role="group"
                                aria-label="Output format preview"
                            >
                                <button
                                    type="button"
                                    onClick={() => setOutputChannel("pdf")}
                                    aria-pressed={outputChannel === "pdf"}
                                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors ${
                                        outputChannel === "pdf"
                                            ? "bg-foreground text-background"
                                            : "text-muted-foreground hover:text-foreground"
                                    }`}
                                >
                                    <Download className="h-3.5 w-3.5" />
                                    A4 PDF &amp; Print
                                </button>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setOutputChannel("whatsapp")
                                    }
                                    aria-pressed={outputChannel === "whatsapp"}
                                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors ${
                                        outputChannel === "whatsapp"
                                            ? "bg-emerald-700 text-white dark:bg-emerald-600"
                                            : "text-muted-foreground hover:text-foreground"
                                    }`}
                                >
                                    <MessageCircle className="h-3.5 w-3.5" />
                                    WhatsApp Share
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setOutputChannel("csv")}
                                    aria-pressed={outputChannel === "csv"}
                                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors ${
                                        outputChannel === "csv"
                                            ? "bg-foreground text-background"
                                            : "text-muted-foreground hover:text-foreground"
                                    }`}
                                >
                                    <FileSpreadsheet className="h-3.5 w-3.5" />
                                    CA CSV Export
                                </button>
                            </div>

                            {outputChannel === "pdf" && (
                                <div className="space-y-3 rounded-lg border border-border bg-card p-4">
                                    <div className="flex items-center justify-between gap-3">
                                        <div>
                                            <p className="text-sm font-semibold text-foreground">
                                                INV-2026-041.pdf
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                210 × 297 mm A4 · Embedded
                                                fonts · Vector UPI QR
                                            </p>
                                        </div>
                                        <span className="rounded-md bg-accent px-2 py-1 font-mono text-[11px] font-medium text-accent-foreground">
                                            Ready
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-1 gap-2 border-t border-border pt-3 text-xs text-muted-foreground sm:grid-cols-2">
                                        <div className="flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2">
                                            <Download className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                            <span>1-Click Server PDF</span>
                                        </div>
                                        <div className="flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2">
                                            <Printer className="h-3.5 w-3.5 text-foreground" />
                                            <span>
                                                Browser Print / Save PDF
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {outputChannel === "whatsapp" && (
                                <div className="rounded-lg border border-border bg-card p-4">
                                    <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                                        Pre-filled WhatsApp message
                                    </p>
                                    <div className="mt-2.5 rounded-lg border border-emerald-500/30 bg-accent/40 p-3 text-xs leading-relaxed text-foreground">
                                        <p className="font-medium">
                                            Hi Acme Retail,
                                        </p>
                                        <p className="mt-1">
                                            Sharing invoice{" "}
                                            <span className="font-mono font-semibold">
                                                INV-2026-041
                                            </span>{" "}
                                            from{" "}
                                            <span className="font-semibold">
                                                Arjun Design Studio
                                            </span>{" "}
                                            for{" "}
                                            <span className="font-mono font-semibold">
                                                ₹{formattedGrandTotalDecimals}
                                            </span>
                                            .
                                        </p>
                                        <p className="mt-1 text-muted-foreground">
                                            Pay via UPI: arjun@okicici (or scan
                                            QR on the attached PDF).
                                        </p>
                                    </div>
                                </div>
                            )}

                            {outputChannel === "csv" && (
                                <div className="overflow-x-auto rounded-lg border border-border bg-card">
                                    <table className="w-full text-start text-xs">
                                        <thead className="border-b border-border bg-muted/50 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                                            <tr>
                                                <th className="px-3 py-2 text-start">
                                                    Invoice
                                                </th>
                                                <th className="px-3 py-2 text-start">
                                                    GSTIN
                                                </th>
                                                <th className="px-3 py-2 text-end">
                                                    Taxable
                                                </th>
                                                <th className="px-3 py-2 text-end">
                                                    {isGst
                                                        ? supplyRoute === "intra"
                                                            ? "CGST+SGST"
                                                            : "IGST"
                                                        : "Tax"}
                                                </th>
                                                <th className="px-3 py-2 text-end">
                                                    Total
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-border font-mono text-[11px] tabular-nums text-foreground">
                                            <tr>
                                                <td className="px-3 py-2.5">
                                                    INV-2026-041
                                                </td>
                                                <td className="px-3 py-2.5 text-muted-foreground">
                                                    27AABCU9603R1ZM
                                                </td>
                                                <td className="px-3 py-2.5 text-end">
                                                    20,000
                                                </td>
                                                <td className="px-3 py-2.5 text-end">
                                                    {taxTotal.toLocaleString("en-IN")}
                                                </td>
                                                <td className="px-3 py-2.5 text-end font-semibold">
                                                    {formattedGrandTotal}
                                                </td>
                                            </tr>
                                            <tr>
                                                <td className="px-3 py-2.5">
                                                    INV-2026-040
                                                </td>
                                                <td className="px-3 py-2.5 text-muted-foreground">
                                                    29AAACB1234F1Z2
                                                </td>
                                                <td className="px-3 py-2.5 text-end">
                                                    15,000
                                                </td>
                                                <td className="px-3 py-2.5 text-end">
                                                    2,700 (IGST)
                                                </td>
                                                <td className="px-3 py-2.5 text-end font-semibold">
                                                    17,700
                                                </td>
                                            </tr>
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
