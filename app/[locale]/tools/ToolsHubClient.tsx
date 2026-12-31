"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import {
    ArrowRight,
    Calculator,
    Check,
    Clock,
    Copy,
    FileCheck2,
    FileSpreadsheet,
    FileText,
    Hash,
    Home,
    Percent,
    QrCode,
    Receipt,
    Search,
    Truck,
    X,
} from "lucide-react";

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
import {
    TOOL_CATALOG,
    TOOL_CATEGORIES,
    type ToolCategory,
} from "@/lib/tools/catalog";
import { matchesSacHsnCode, SAC_HSN_CODES } from "@/lib/tools/sacHsnCodes";
import { cn } from "@/lib/utils";

type FilterCategory = "all" | ToolCategory;

const POPULAR_CODES = [
    { code: "998314", label: "Software Dev", rate: "18%" },
    { code: "998391", label: "UI/UX & Design", rate: "18%" },
    { code: "998361", label: "Marketing & Ads", rate: "18%" },
] as const;

const GST_QUICK_AMOUNTS = [10000, 25000, 50000] as const;
const QR_QUICK_AMOUNTS = [500, 2500, 10000] as const;
const UPI_APPS = ["GPay", "PhonePe", "Paytm", "BHIM"] as const;

const ICON_BY_SLUG: Record<string, React.ComponentType<{ className?: string }>> = {
    "gst-invoice-generator": FileText,
    "bill-of-supply": FileCheck2,
    "quotation-maker": FileSpreadsheet,
    "proforma-invoice": Receipt,
    "delivery-challan": Truck,
    "rent-receipt-generator": Home,
    "freelance-receipt": Receipt,
    "gst-calculator": Calculator,
    "tds-calculator": Percent,
    "gst-late-fee-calculator": Clock,
    "sac-code-finder": Hash,
    "upi-qr-generator": QrCode,
};

export default function ToolsHubClient({ locale }: { locale: string }) {
    const [activeCategory, setActiveCategory] = useState<FilterCategory>("all");
    const [search, setSearch] = useState("");

    // Live interactive previews for the flagship 3 utilities
    const [gstMode, setGstMode] = useState<"exclusive" | "inclusive">("exclusive");
    const [gstAmount, setGstAmount] = useState<number>(10000);
    const gstRate = 18;
    const [copiedCode, setCopiedCode] = useState<string | null>(null);
    const [qrAmount, setQrAmount] = useState<number>(2500);

    const gstPreview = useMemo(() => {
        if (gstMode === "exclusive") {
            const taxable = gstAmount;
            const tax = (taxable * gstRate) / 100;
            const total = taxable + tax;
            return { taxable, tax, total, halfTax: tax / 2 };
        }
        const total = gstAmount;
        const taxable = total / (1 + gstRate / 100);
        const tax = total - taxable;
        return { taxable, tax, total, halfTax: tax / 2 };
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

    const filteredTools = useMemo(() => {
        return TOOL_CATALOG.filter((tool) => {
            if (activeCategory !== "all" && tool.category !== activeCategory) {
                return false;
            }
            if (!q) return true;
            if (
                tool.slug === "sac-code-finder" &&
                SAC_HSN_CODES.some((item) => matchesSacHsnCode(item, q))
            ) {
                return true;
            }
            const haystack = [
                tool.title,
                tool.description,
                tool.badge,
                ...tool.keywords,
            ]
                .join(" ")
                .toLowerCase();
            return haystack.includes(q);
        });
    }, [activeCategory, q]);

    const categoryCounts = useMemo(() => {
        const counts: Record<FilterCategory, number> = {
            all: TOOL_CATALOG.length,
            documents: 0,
            tax: 0,
            payments: 0,
        };
        for (const t of TOOL_CATALOG) {
            counts[t.category] += 1;
        }
        return counts;
    }, []);

    const showFeaturedStrip = activeCategory === "all" && !q;

    return (
        <main className="min-h-[calc(100dvh-8rem)] bg-background py-8 pb-24 sm:py-10">
            <div className="container space-y-6">
                {/* Header */}
                <header className="flex flex-col gap-4 border-b border-border pb-6 lg:flex-row lg:items-end lg:justify-between">
                    <div className="max-w-2xl space-y-1.5">
                        <p className="text-xs font-medium uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                            {TOOL_CATALOG.length} Free Utilities · Zero Login
                        </p>
                        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                            Free Indian Billing, GST &amp; UPI Tools
                        </h1>
                        <p className="text-sm leading-relaxed text-muted-foreground">
                            Generate GST Tax Invoices, Bills of Supply, Quotations, Proformas,
                            Delivery Challans, HRA Rent Receipts, Freelance Receipts, TDS &amp;
                            GST calculations, SAC/HSN codes, and UPI QR codes — all directly in
                            your browser.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Badge variant="secondary" className="font-normal">
                            Zero login
                        </Badge>
                        <Badge variant="secondary" className="font-normal">
                            {SAC_HSN_CODES.length}+ SAC &amp; HSN codes
                        </Badge>
                        <Badge variant="secondary" className="font-normal">
                            Instant A4 PDF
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
                        {TOOL_CATEGORIES.map((tab) => {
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
                                        {categoryCounts[tab.id]}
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
                            placeholder="Search rent receipt, TDS, 998314…"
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

                {/* Live Quick Widgets Strip (Default View) */}
                {showFeaturedStrip && (
                    <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                        {/* Quick GST Preview */}
                        <Card className="bg-muted/30">
                            <CardHeader className="pb-2">
                                <div className="flex items-center justify-between">
                                    <CardTitle as="h2" className="flex items-center gap-2 text-sm">
                                        <Calculator className="h-4 w-4 text-emerald-600" />
                                        Quick GST Check ({gstRate}%)
                                    </CardTitle>
                                    <div className="inline-flex rounded border border-border bg-background p-0.5 text-[10px]">
                                        {(["exclusive", "inclusive"] as const).map((m) => (
                                            <button
                                                key={m}
                                                type="button"
                                                onClick={() => setGstMode(m)}
                                                className={cn(
                                                    "rounded px-1.5 py-0.5 capitalize",
                                                    gstMode === m
                                                        ? "bg-primary text-primary-foreground"
                                                        : "text-muted-foreground"
                                                )}
                                            >
                                                {m === "exclusive" ? "Excl." : "Incl."}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </CardHeader>
                            <CardContent className="space-y-2">
                                <div className="grid grid-cols-3 gap-1">
                                    {GST_QUICK_AMOUNTS.map((amt) => (
                                        <button
                                            key={amt}
                                            type="button"
                                            onClick={() => setGstAmount(amt)}
                                            className={cn(
                                                "rounded border py-1 text-xs font-medium tabular-nums",
                                                gstAmount === amt
                                                    ? "border-foreground bg-background text-foreground"
                                                    : "border-border bg-background/60 text-muted-foreground"
                                            )}
                                        >
                                            ₹{amt / 1000}k
                                        </button>
                                    ))}
                                </div>
                                <div className="flex items-baseline justify-between text-xs">
                                    <span className="text-muted-foreground">
                                        {gstMode === "exclusive" ? "Total incl. GST" : "Base value"}
                                    </span>
                                    <span className="text-sm font-semibold tabular-nums">
                                        {formatINR(
                                            gstMode === "exclusive"
                                                ? gstPreview.total
                                                : gstPreview.taxable
                                        )}
                                    </span>
                                </div>
                            </CardContent>
                        </Card>

                        {/* Quick SAC Copy */}
                        <Card className="bg-muted/30">
                            <CardHeader className="pb-2">
                                <CardTitle as="h2" className="flex items-center gap-2 text-sm">
                                    <Hash className="h-4 w-4 text-emerald-600" />
                                    Popular SAC Codes
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-1">
                                {POPULAR_CODES.map((item) => (
                                    <button
                                        key={item.code}
                                        type="button"
                                        onClick={() => void handleCopyCode(item.code, item.label)}
                                        className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs hover:bg-background"
                                    >
                                        <span className="truncate">
                                            <strong className="font-mono">{item.code}</strong> ·{" "}
                                            <span className="text-muted-foreground">{item.label}</span>
                                        </span>
                                        {copiedCode === item.code ? (
                                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                                        ) : (
                                            <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                                        )}
                                    </button>
                                ))}
                            </CardContent>
                        </Card>

                        {/* Quick UPI QR */}
                        <Card className="bg-muted/30">
                            <CardHeader className="pb-2">
                                <CardTitle as="h2" className="flex items-center gap-2 text-sm">
                                    <QrCode className="h-4 w-4 text-emerald-600" />
                                    Instant UPI QR Preview
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="flex items-center gap-3">
                                <div className="shrink-0 rounded border border-border bg-white p-1">
                                    <QRCodeSVG value={previewUpiUri} size={56} level="M" />
                                </div>
                                <div className="flex-1 space-y-1.5">
                                    <div className="flex flex-wrap gap-1">
                                        {QR_QUICK_AMOUNTS.map((amt) => (
                                            <button
                                                key={amt}
                                                type="button"
                                                onClick={() => setQrAmount(amt)}
                                                className={cn(
                                                    "rounded border px-1.5 py-0.5 text-[10px] font-medium tabular-nums",
                                                    qrAmount === amt
                                                        ? "border-foreground bg-background text-foreground"
                                                        : "border-border bg-background/60 text-muted-foreground"
                                                )}
                                            >
                                                ₹{amt}
                                            </button>
                                        ))}
                                    </div>
                                    <p className="text-[10px] text-muted-foreground">
                                        {UPI_APPS.join(" · ")}
                                    </p>
                                </div>
                            </CardContent>
                        </Card>
                    </section>
                )}

                {/* All 12 Tools Grid */}
                {filteredTools.length === 0 ? (
                    <Card className="border-dashed shadow-none">
                        <CardContent className="flex flex-col items-center justify-center py-14 text-center">
                            <Search className="h-6 w-6 text-muted-foreground" />
                            <p className="mt-3 text-sm font-medium text-foreground">
                                No tools match &ldquo;{search}&rdquo;
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                                Try searching for GST, rent receipt, challan, TDS, SAC, or QR.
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
                    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {filteredTools.map((tool, index) => {
                            const Icon = ICON_BY_SLUG[tool.slug] ?? FileText;
                            const href = `/${locale}/tools/${tool.slug}`;
                            return (
                                <Card
                                    key={tool.slug}
                                    className="flex flex-col transition-colors hover:border-emerald-500/60"
                                >
                                    <CardHeader className="pb-3">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="flex items-center gap-2 text-muted-foreground">
                                                <Icon className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                                <span className="font-mono text-[11px]">
                                                    {String(index + 1).padStart(2, "0")}
                                                </span>
                                            </div>
                                            <Badge
                                                variant="outline"
                                                className="font-mono text-[10px] font-normal"
                                            >
                                                {tool.badge}
                                            </Badge>
                                        </div>
                                        <CardTitle as="h2" className="mt-2 text-base">
                                            <Link
                                                href={href}
                                                className="underline-offset-4 hover:underline"
                                            >
                                                {tool.title}
                                            </Link>
                                        </CardTitle>
                                        <CardDescription className="text-xs leading-relaxed">
                                            {tool.description}
                                        </CardDescription>
                                    </CardHeader>
                                    <CardFooter className="mt-auto pt-2">
                                        <Button asChild variant="outline" size="sm" className="w-full">
                                            <Link href={href}>
                                                Open Free Tool
                                                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                                            </Link>
                                        </Button>
                                    </CardFooter>
                                </Card>
                            );
                        })}
                    </section>
                )}

                {/* Bottom CTA — 3-Layer Conversion Ladder */}
                <Card>
                    <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <h2 className="text-base font-semibold text-foreground sm:text-lg">
                                Want all your invoices, GSTIN &amp; CA packs in one place?
                            </h2>
                            <p className="mt-1 text-sm text-muted-foreground">
                                Free account saves your logo &amp; last 10 invoices. Upgrade to Pro
                                (₹1,499/yr) for watermark-free PDFs, Monthly CA Zip Pack &amp; Cloud Sync.
                            </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                            <Button asChild variant="outline">
                                <Link href={`/${locale}/pricing`}>See Pricing</Link>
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
