"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/use-toast";
import { formatINR } from "@/lib/helpers";
import { matchesSacHsnCode, SAC_HSN_CODES } from "@/lib/tools/sacHsnCodes";
import { cn } from "@/lib/utils";
import {
    ArrowRight,
    Calculator,
    Check,
    Copy,
    Hash,
    QrCode,
    Search,
    X,
} from "lucide-react";

type ToolCategory = "all" | "tax" | "codes" | "payments";

const POPULAR_CODES = [
    {
        code: "998314",
        label: "Software Dev",
        rate: "18%",
    },
    {
        code: "998391",
        label: "UI/UX & Design",
        rate: "18%",
    },
    {
        code: "998361",
        label: "Marketing & Ads",
        rate: "18%",
    },
] as const;

const GST_QUICK_AMOUNTS = [10000, 25000, 50000] as const;
const QR_QUICK_AMOUNTS = [500, 2500, 10000] as const;
const UPI_APPS = ["GPay", "PhonePe", "Paytm", "BHIM"] as const;

const FILTER_TABS: { id: ToolCategory; label: string; count: number }[] = [
    { id: "all", label: "All Tools", count: 3 },
    { id: "tax", label: "Tax & GST", count: 1 },
    { id: "codes", label: "Codes", count: 1 },
    { id: "payments", label: "Payments", count: 1 },
];

export default function ToolsHubClient({ locale }: { locale: string }) {
    const [activeCategory, setActiveCategory] = useState<ToolCategory>("all");
    const [search, setSearch] = useState("");

    // Mini GST Calculator preview state
    const [gstMode, setGstMode] = useState<"exclusive" | "inclusive">(
        "exclusive"
    );
    const [gstAmount, setGstAmount] = useState<number>(10000);
    const gstRate = 18;

    // Quick copy state for SAC codes
    const [copiedCode, setCopiedCode] = useState<string | null>(null);

    // Mini UPI QR preview state
    const [qrAmount, setQrAmount] = useState<number>(2500);

    const gstPreview = useMemo(() => {
        if (gstMode === "exclusive") {
            const taxable = gstAmount;
            const tax = (taxable * gstRate) / 100;
            const total = taxable + tax;
            return {
                taxable,
                tax,
                total,
                halfTax: tax / 2,
                basePct: total > 0 ? (taxable / total) * 100 : 100,
                taxPct: total > 0 ? (tax / total) * 100 : 0,
            };
        }
        const total = gstAmount;
        const taxable = total / (1 + gstRate / 100);
        const tax = total - taxable;
        return {
            taxable,
            tax,
            total,
            halfTax: tax / 2,
            basePct: total > 0 ? (taxable / total) * 100 : 100,
            taxPct: total > 0 ? (tax / total) * 100 : 0,
        };
    }, [gstAmount, gstMode]);

    const previewUpiUri = useMemo(() => {
        const params = new URLSearchParams({
            pa: "studio@okaxis",
            pn: "BillMint Studio",
            am: qrAmount.toFixed(2),
            cu: "INR",
            tn: "Invoice payment",
        });
        return `upi://pay?${params.toString()}`;
    }, [qrAmount]);

    const handleCopyCode = async (code: string, label: string) => {
        try {
            await navigator.clipboard.writeText(code);
            setCopiedCode(code);
            toast({
                title: `Copied ${code}`,
                description: `${label} SAC code ready to paste in your invoice.`,
            });
            window.setTimeout(() => {
                setCopiedCode((prev) => (prev === code ? null : prev));
            }, 1600);
        } catch {
            toast({
                variant: "destructive",
                title: "Copy failed",
                description: "Please copy the code manually.",
            });
        }
    };

    const q = search.trim().toLowerCase();

    const matchesTool = (
        cat: Exclude<ToolCategory, "all">,
        keywords: string
    ) => {
        if (activeCategory !== "all" && activeCategory !== cat) return false;
        if (!q) return true;
        return keywords.includes(q);
    };

    const showGst = matchesTool(
        "tax",
        "gst calculator cgst sgst igst tax exclusive inclusive lakhs crores words rate split 18%"
    );
    const hasSacRecordMatch =
        Boolean(q) && SAC_HSN_CODES.some((item) => matchesSacHsnCode(item, q));
    const showSac =
        (activeCategory === "all" || activeCategory === "codes") &&
        (!q ||
            hasSacRecordMatch ||
            "sac hsn code finder gst rate copy".includes(q));
    const showUpi = matchesTool(
        "payments",
        "upi qr code generator npci gpay phonepe paytm bhim svg link payment pay"
    );

    const visibleCount = [showGst, showSac, showUpi].filter(Boolean).length;
    const gstHref = `/${locale}/tools/gst-calculator?mode=${gstMode}&amount=${gstAmount}&rate=${gstRate}`;
    const sacHref = hasSacRecordMatch
        ? `/${locale}/tools/sac-code-finder?q=${encodeURIComponent(search.trim())}`
        : `/${locale}/tools/sac-code-finder`;
    const upiHref = `/${locale}/tools/upi-qr-generator?amount=${qrAmount}`;

    return (
        <main className="min-h-[calc(100dvh-8rem)] bg-background py-8 pb-24 sm:py-10">
            <div className="container space-y-6">
                {/* Clean Page Header */}
                <header className="flex flex-col gap-4 border-b border-border pb-6 lg:flex-row lg:items-end lg:justify-between">
                    <div className="max-w-2xl space-y-1.5">
                        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            Free Utilities · Browser-Only
                        </p>
                        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                            GST &amp; UPI Tools
                        </h1>
                        <p className="text-sm leading-relaxed text-muted-foreground">
                            Browser-based utilities for Indian freelancers and
                            agencies. Preview tax splits, copy SAC/HSN codes,
                            and generate payment QRs without signing in.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Badge variant="secondary" className="font-normal">
                            Zero login
                        </Badge>
                        <Badge variant="secondary" className="font-normal">
                            {SAC_HSN_CODES.length}+ SAC &amp; HSN codes
                        </Badge>
                        <Badge variant="secondary" className="font-normal">
                            CGST · SGST · IGST
                        </Badge>
                    </div>
                </header>

                {/* Filter & Search Bar */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div
                        role="tablist"
                        aria-label="Filter tools by category"
                        className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-muted/60 p-1"
                    >
                        {FILTER_TABS.map((tab) => {
                            const active = activeCategory === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    onClick={() => setActiveCategory(tab.id)}
                                    className={cn(
                                        "inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium transition-colors",
                                        active
                                            ? "bg-background text-foreground shadow-sm"
                                            : "text-muted-foreground hover:text-foreground"
                                    )}
                                >
                                    <span>{tab.label}</span>
                                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                                        {tab.count}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    <div className="relative w-full sm:w-72">
                        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search tools, 998314, QR…"
                            aria-label="Search tools or SAC codes"
                            className="h-9 pl-8 pr-8 text-sm"
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={() => setSearch("")}
                                aria-label="Clear search"
                                className="absolute right-2 top-2 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        )}
                    </div>
                </div>

                {/* Tools Grid */}
                {visibleCount === 0 ? (
                    <Card className="border-dashed shadow-none">
                        <CardContent className="flex flex-col items-center justify-center py-14 text-center">
                            <Search className="h-6 w-6 text-muted-foreground" />
                            <p className="mt-3 text-sm font-medium text-foreground">
                                No tools match &ldquo;{search}&rdquo;
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                                Try searching for GST, SAC, HSN, QR, or reset
                                filters.
                            </p>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="mt-4"
                                onClick={() => {
                                    setActiveCategory("all");
                                    setSearch("");
                                }}
                            >
                                Reset filters
                            </Button>
                        </CardContent>
                    </Card>
                ) : (
                    <div
                        className={cn(
                            "grid grid-cols-1 gap-5",
                            visibleCount === 1
                                ? "max-w-lg"
                                : visibleCount === 2
                                  ? "md:grid-cols-2"
                                  : "lg:grid-cols-3"
                        )}
                    >
                        {/* 01 · GST Calculator */}
                        {showGst && (
                            <Card className="flex flex-col">
                                <CardHeader className="pb-4">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-center gap-2.5">
                                            <Calculator className="h-4 w-4 text-muted-foreground" />
                                            <span className="font-mono text-xs text-muted-foreground">
                                                01 · Tax &amp; GST
                                            </span>
                                        </div>
                                        <Badge variant="outline" className="font-mono text-[11px] font-normal">
                                            {gstRate}% default
                                        </Badge>
                                    </div>
                                    <CardTitle className="mt-2 text-lg">
                                        <Link
                                            href={gstHref}
                                            className="hover:underline underline-offset-4"
                                        >
                                            GST Calculator
                                        </Link>
                                    </CardTitle>
                                    <CardDescription className="leading-relaxed">
                                        Add or extract GST with intra-state
                                        (CGST + SGST) or inter-state (IGST)
                                        splits and amount in words.
                                    </CardDescription>
                                </CardHeader>

                                <CardContent className="flex-1 space-y-3">
                                    <div className="space-y-3 rounded-md border border-border bg-muted/40 p-3.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="inline-flex rounded-sm border border-border bg-background p-0.5 text-xs">
                                                {(
                                                    [
                                                        "exclusive",
                                                        "inclusive",
                                                    ] as const
                                                ).map((m) => (
                                                    <button
                                                        key={m}
                                                        type="button"
                                                        onClick={() =>
                                                            setGstMode(m)
                                                        }
                                                        className={cn(
                                                            "rounded-sm px-2.5 py-1 font-medium capitalize transition-colors",
                                                            gstMode === m
                                                                ? "bg-primary text-primary-foreground"
                                                                : "text-muted-foreground hover:text-foreground"
                                                        )}
                                                    >
                                                        {m === "exclusive"
                                                            ? "Excl."
                                                            : "Incl."}
                                                    </button>
                                                ))}
                                            </div>
                                            <span className="text-xs font-medium text-muted-foreground tabular-nums">
                                                {gstRate}% GST
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-3 gap-1.5">
                                            {GST_QUICK_AMOUNTS.map((amt) => (
                                                <button
                                                    key={amt}
                                                    type="button"
                                                    onClick={() =>
                                                        setGstAmount(amt)
                                                    }
                                                    className={cn(
                                                        "rounded-sm border py-1.5 text-xs font-medium tabular-nums transition-colors",
                                                        gstAmount === amt
                                                            ? "border-foreground bg-background text-foreground"
                                                            : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                                                    )}
                                                >
                                                    ₹{amt / 1000}k
                                                </button>
                                            ))}
                                        </div>

                                        <div className="space-y-1.5 pt-1">
                                            <div className="flex items-baseline justify-between">
                                                <span className="text-xs text-muted-foreground">
                                                    {gstMode === "exclusive"
                                                        ? "Final Total"
                                                        : "Base Amount"}
                                                </span>
                                                <span className="text-base font-semibold tabular-nums text-foreground">
                                                    {formatINR(
                                                        gstMode === "exclusive"
                                                            ? gstPreview.total
                                                            : gstPreview.taxable
                                                    )}
                                                </span>
                                            </div>
                                            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-border">
                                                <div
                                                    className="h-full bg-emerald-600 transition-all duration-200"
                                                    style={{
                                                        width: `${gstPreview.basePct}%`,
                                                    }}
                                                />
                                                <div
                                                    className="h-full bg-amber-500 transition-all duration-200"
                                                    style={{
                                                        width: `${gstPreview.taxPct}%`,
                                                    }}
                                                />
                                            </div>
                                            <div className="flex items-center justify-between text-xs tabular-nums text-muted-foreground">
                                                <span>
                                                    CGST 9%:{" "}
                                                    <strong className="font-medium text-foreground">
                                                        {formatINR(
                                                            gstPreview.halfTax
                                                        )}
                                                    </strong>
                                                </span>
                                                <span>
                                                    SGST 9%:{" "}
                                                    <strong className="font-medium text-foreground">
                                                        {formatINR(
                                                            gstPreview.halfTax
                                                        )}
                                                    </strong>
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </CardContent>

                                <CardFooter>
                                    <Button asChild variant="brand" className="w-full">
                                        <Link href={gstHref}>
                                            Open Calculator
                                            <ArrowRight className="ml-1.5 h-4 w-4" />
                                        </Link>
                                    </Button>
                                </CardFooter>
                            </Card>
                        )}

                        {/* 02 · SAC & HSN Code Finder */}
                        {showSac && (
                            <Card className="flex flex-col">
                                <CardHeader className="pb-4">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-center gap-2.5">
                                            <Hash className="h-4 w-4 text-muted-foreground" />
                                            <span className="font-mono text-xs text-muted-foreground">
                                                02 · Codes
                                            </span>
                                        </div>
                                        <Badge variant="outline" className="font-mono text-[11px] font-normal">
                                            {SAC_HSN_CODES.length}+ entries
                                        </Badge>
                                    </div>
                                    <CardTitle className="mt-2 text-lg">
                                        <Link
                                            href={sacHref}
                                            className="hover:underline underline-offset-4"
                                        >
                                            SAC &amp; HSN Finder
                                        </Link>
                                    </CardTitle>
                                    <CardDescription className="leading-relaxed">
                                        Search curated Indian service and goods
                                        codes with typical GST rates and 1-click
                                        copy.
                                    </CardDescription>
                                </CardHeader>

                                <CardContent className="flex-1">
                                    <div className="divide-y divide-border rounded-md border border-border bg-muted/40">
                                        {POPULAR_CODES.map((item) => {
                                            const isCopied =
                                                copiedCode === item.code;
                                            return (
                                                <button
                                                    key={item.code}
                                                    type="button"
                                                    onClick={() =>
                                                        void handleCopyCode(
                                                            item.code,
                                                            item.label
                                                        )
                                                    }
                                                    className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-background"
                                                >
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                                                                {item.code}
                                                            </span>
                                                            <Badge
                                                                variant="secondary"
                                                                className="px-1.5 py-0 font-mono text-[10px] font-normal"
                                                            >
                                                                {item.rate}
                                                            </Badge>
                                                        </div>
                                                        <p className="truncate text-xs text-muted-foreground">
                                                            {item.label}
                                                        </p>
                                                    </div>
                                                    <span className="text-muted-foreground">
                                                        {isCopied ? (
                                                            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                                        ) : (
                                                            <Copy className="h-3.5 w-3.5" />
                                                        )}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </CardContent>

                                <CardFooter>
                                    <Button asChild variant="outline" className="w-full">
                                        <Link href={sacHref}>
                                            Browse All {SAC_HSN_CODES.length} Codes
                                            <ArrowRight className="ml-1.5 h-4 w-4" />
                                        </Link>
                                    </Button>
                                </CardFooter>
                            </Card>
                        )}

                        {/* 03 · UPI QR Code Generator */}
                        {showUpi && (
                            <Card className="flex flex-col">
                                <CardHeader className="pb-4">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-center gap-2.5">
                                            <QrCode className="h-4 w-4 text-muted-foreground" />
                                            <span className="font-mono text-xs text-muted-foreground">
                                                03 · Payments
                                            </span>
                                        </div>
                                        <Badge variant="outline" className="font-mono text-[11px] font-normal">
                                            NPCI URI
                                        </Badge>
                                    </div>
                                    <CardTitle className="mt-2 text-lg">
                                        <Link
                                            href={upiHref}
                                            className="hover:underline underline-offset-4"
                                        >
                                            UPI QR Generator
                                        </Link>
                                    </CardTitle>
                                    <CardDescription className="leading-relaxed">
                                        Create scannable payment QRs. Export SVG
                                        or copy the{" "}
                                        <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                                            upi://pay
                                        </code>{" "}
                                        link.
                                    </CardDescription>
                                </CardHeader>

                                <CardContent className="flex-1">
                                    <div className="space-y-3 rounded-md border border-border bg-muted/40 p-3.5">
                                        <div className="flex items-center gap-3.5">
                                            <div className="shrink-0 rounded-md border border-border bg-white p-1.5">
                                                <QRCodeSVG
                                                    value={previewUpiUri}
                                                    size={68}
                                                    level="M"
                                                    includeMargin={false}
                                                    aria-hidden="true"
                                                />
                                            </div>
                                            <div className="min-w-0 flex-1 space-y-2">
                                                <div>
                                                    <p className="text-[11px] text-muted-foreground">
                                                        Live preview
                                                    </p>
                                                    <p className="text-base font-semibold tabular-nums text-foreground">
                                                        {formatINR(qrAmount)}
                                                    </p>
                                                </div>
                                                <div className="flex flex-wrap gap-1">
                                                    {UPI_APPS.map((app) => (
                                                        <span
                                                            key={app}
                                                            className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                                                        >
                                                            {app}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-3 gap-1.5">
                                            {QR_QUICK_AMOUNTS.map((amt) => (
                                                <button
                                                    key={amt}
                                                    type="button"
                                                    onClick={() =>
                                                        setQrAmount(amt)
                                                    }
                                                    className={cn(
                                                        "rounded-sm border py-1.5 text-xs font-medium tabular-nums transition-colors",
                                                        qrAmount === amt
                                                            ? "border-foreground bg-background text-foreground"
                                                            : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                                                    )}
                                                >
                                                    {formatINR(amt).replace(
                                                        ".00",
                                                        ""
                                                    )}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </CardContent>

                                <CardFooter>
                                    <Button asChild variant="outline" className="w-full">
                                        <Link href={upiHref}>
                                            Generate QR Code
                                            <ArrowRight className="ml-1.5 h-4 w-4" />
                                        </Link>
                                    </Button>
                                </CardFooter>
                            </Card>
                        )}
                    </div>
                )}

                {/* Workflow Strip */}
                <Card className="shadow-none">
                    <CardContent className="grid grid-cols-1 divide-y divide-border p-0 md:grid-cols-3 md:divide-x md:divide-y-0">
                        <Link
                            href={`/${locale}/tools/sac-code-finder`}
                            className="flex items-center gap-3 p-4 transition-colors hover:bg-muted/40"
                        >
                            <span className="font-mono text-xs font-medium text-muted-foreground">
                                01
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-foreground">
                                    Pick SAC / HSN code
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                    Copy code with typical GST rate
                                </p>
                            </div>
                            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                        </Link>

                        <Link
                            href={gstHref}
                            className="flex items-center gap-3 p-4 transition-colors hover:bg-muted/40"
                        >
                            <span className="font-mono text-xs font-medium text-muted-foreground">
                                02
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-foreground">
                                    Verify GST split
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                    CGST + SGST or IGST breakdown
                                </p>
                            </div>
                            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                        </Link>

                        <Link
                            href={upiHref}
                            className="flex items-center gap-3 p-4 transition-colors hover:bg-muted/40"
                        >
                            <span className="font-mono text-xs font-medium text-muted-foreground">
                                03
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-foreground">
                                    Attach UPI QR &amp; send
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                    Direct scan-to-pay for clients
                                </p>
                            </div>
                            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                        </Link>
                    </CardContent>
                </Card>

                {/* Bottom CTA */}
                <Card>
                    <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <h2 className="text-base font-semibold text-foreground sm:text-lg">
                                Need a full Tax Invoice or Bill of Supply?
                            </h2>
                            <p className="mt-1 text-sm text-muted-foreground">
                                Combine GST splits, SAC codes, and dynamic UPI
                                QR codes in one A4 PDF.
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                            <Button asChild variant="outline">
                                <Link href={`/${locale}/invoices`}>
                                    View Invoices
                                </Link>
                            </Button>
                            <Button asChild variant="brand">
                                <Link href={`/${locale}`}>
                                    Open Invoice Builder
                                    <ArrowRight className="ml-1.5 h-4 w-4" />
                                </Link>
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            </div>
        </main>
    );
}
