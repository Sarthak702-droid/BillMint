"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";

import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/use-toast";
import { matchesSacHsnCode, SAC_HSN_CODES } from "@/lib/tools/sacHsnCodes";
import { formatINR } from "@/lib/helpers";
import { cn } from "@/lib/utils";
import {
    ArrowRight,
    ArrowUpRight,
    Calculator,
    Check,
    Copy,
    Hash,
    QrCode,
    Search,
    ShieldCheck,
    Sparkles,
    X,
    Zap,
} from "lucide-react";

type ToolCategory = "all" | "tax" | "codes" | "payments";

const POPULAR_CODES = [
    {
        code: "998314",
        label: "Software Dev",
        rate: "18%",
        category: "IT & Software",
    },
    {
        code: "998391",
        label: "UI/UX & Design",
        rate: "18%",
        category: "Design & Creative",
    },
    {
        code: "998361",
        label: "Marketing & Ads",
        rate: "18%",
        category: "Marketing & Content",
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
        <main className="relative min-h-[calc(100dvh-8rem)] overflow-x-clip bg-background py-10 pb-24 sm:py-14">
            {/* Ambient background glow + subtle dot grid */}
            <div
                aria-hidden="true"
                className="tools-dot-grid pointer-events-none absolute inset-x-0 top-0 h-[28rem]"
            />
            <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-28 left-1/2 h-80 w-[min(94vw,64rem)] -translate-x-1/2 rounded-full bg-emerald-500/[0.08] blur-3xl dark:bg-emerald-400/[0.09]"
            />

            <div className="container relative max-w-6xl space-y-8">
                {/* Hero Header */}
                <header
                    className="tracker-enter mx-auto max-w-2xl text-center"
                    style={{ animationDelay: "0ms" }}
                >
                    <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 shadow-sm dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-300">
                        <span className="tracker-live-dot h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        <span>Free Utilities</span>
                        <span className="text-emerald-600/50 dark:text-emerald-300/40">
                            ·
                        </span>
                        <span>Zero Login · 100% Local</span>
                    </div>

                    <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-5xl">
                        GST &amp; UPI{" "}
                        <span className="bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 bg-clip-text text-transparent dark:from-emerald-400 dark:via-emerald-300 dark:to-teal-300">
                            Tools
                        </span>
                    </h1>
                    <p className="mx-auto mt-3.5 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                        Fast, browser-based utilities built for Indian
                        freelancers and agencies. Preview splits, copy codes,
                        and generate payment QRs — nothing ever leaves your
                        device.
                    </p>

                    <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-border/75 bg-card/75 px-2.5 py-1 text-[11px] font-medium text-muted-foreground backdrop-blur-sm">
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            Runs privately in browser
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-border/75 bg-card/75 px-2.5 py-1 text-[11px] font-medium text-muted-foreground backdrop-blur-sm">
                            <Zap className="h-3.5 w-3.5 text-amber-500" />
                            37+ SAC &amp; HSN codes
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-border/75 bg-card/75 px-2.5 py-1 text-[11px] font-medium text-muted-foreground backdrop-blur-sm">
                            <Sparkles className="h-3.5 w-3.5 text-sky-500" />
                            CGST · SGST · IGST ready
                        </span>
                    </div>
                </header>

                {/* Filter & Search Bar */}
                <div
                    className="tracker-enter flex flex-col gap-3 rounded-2xl border border-border/80 bg-card/75 p-3 shadow-card backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between"
                    style={{ animationDelay: "70ms" }}
                >
                    <div className="flex flex-wrap items-center gap-1.5">
                        {FILTER_TABS.map((tab) => {
                            const active = activeCategory === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setActiveCategory(tab.id)}
                                    className={cn(
                                        "tracker-press inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium",
                                        active
                                            ? "border-emerald-600 bg-emerald-600 text-white shadow-sm shadow-emerald-600/25"
                                            : "border-border/80 bg-background/60 text-muted-foreground hover:border-border hover:bg-muted/60 hover:text-foreground"
                                    )}
                                >
                                    <span>{tab.label}</span>
                                    <span
                                        className={cn(
                                            "rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums",
                                            active
                                                ? "bg-white/20 text-white"
                                                : "bg-muted text-foreground/85"
                                        )}
                                    >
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
                            className="h-9 rounded-lg border-border/80 bg-background/70 pl-8 pr-8 text-sm focus-visible:border-emerald-500/60"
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

                {/* Interactive Bento Grid */}
                {visibleCount === 0 ? (
                    <div className="tracker-enter flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/80 bg-card/60 px-4 py-14 text-center">
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-border/80 bg-muted/60 text-muted-foreground">
                            <Search className="h-5 w-5" />
                        </div>
                        <p className="mt-3 text-sm font-semibold text-foreground">
                            No tools match &ldquo;{search}&rdquo;
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                            Try searching for GST, SAC, HSN, QR, or reset filters.
                        </p>
                        <button
                            type="button"
                            onClick={() => {
                                setActiveCategory("all");
                                setSearch("");
                            }}
                            className="tracker-press mt-4 inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                        >
                            Reset filters
                        </button>
                    </div>
                ) : (
                    <div
                        className={cn(
                            "grid grid-cols-1 gap-5",
                            visibleCount === 1
                                ? "mx-auto max-w-xl"
                                : visibleCount === 2
                                  ? "md:grid-cols-2"
                                  : "lg:grid-cols-3"
                        )}
                    >
                        {/* 01 · GST Calculator */}
                        {showGst && (
                            <article
                                className="tracker-enter tools-card-lift group relative flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-card/90 p-5 shadow-card hover:border-emerald-500/45 hover:shadow-card-hover sm:p-6"
                                style={{ animationDelay: "120ms" }}
                            >
                                <div
                                    aria-hidden="true"
                                    className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-emerald-500/10 opacity-70 blur-2xl transition-opacity duration-300 group-hover:opacity-100"
                                />

                                <div className="relative flex items-start justify-between gap-3">
                                    <div className="flex items-center gap-3">
                                        <span className="tools-float-hover flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                                            <Calculator className="h-5 w-5" />
                                        </span>
                                        <div>
                                            <span className="font-mono text-[11px] font-medium tabular-nums text-muted-foreground">
                                                01 · TAX &amp; GST
                                            </span>
                                            <h2 className="text-lg font-semibold tracking-tight text-foreground">
                                                <Link
                                                    href={gstHref}
                                                    className="transition-colors hover:text-emerald-700 dark:hover:text-emerald-400"
                                                >
                                                    GST Calculator
                                                </Link>
                                            </h2>
                                        </div>
                                    </div>
                                    <Link
                                        href={gstHref}
                                        aria-label="Open GST Calculator"
                                        className="rounded-lg p-1.5 text-muted-foreground transition-all hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-400"
                                    >
                                        <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                                    </Link>
                                </div>

                                <p className="relative mt-3 text-sm leading-relaxed text-muted-foreground">
                                    Add or remove GST with intra-state
                                    (CGST + SGST) or inter-state (IGST) split
                                    and amount in words.
                                </p>

                                {/* Interactive Mini GST Preview */}
                                <div className="relative mt-4 flex-1 space-y-3 rounded-xl border border-border/75 bg-background/70 p-3.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="inline-flex rounded-lg border border-border/70 bg-muted/50 p-0.5 text-[11px]">
                                            {(
                                                [
                                                    "exclusive",
                                                    "inclusive",
                                                ] as const
                                            ).map((m) => (
                                                <button
                                                    key={m}
                                                    type="button"
                                                    onClick={() => setGstMode(m)}
                                                    className={cn(
                                                        "tracker-press rounded-md px-2 py-0.5 font-medium capitalize",
                                                        gstMode === m
                                                            ? "bg-emerald-600 text-white shadow-sm"
                                                            : "text-muted-foreground hover:text-foreground"
                                                    )}
                                                >
                                                    {m === "exclusive"
                                                        ? "Excl."
                                                        : "Incl."}
                                                </button>
                                            ))}
                                        </div>
                                        <span className="rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                            {gstRate}% GST
                                        </span>
                                    </div>

                                    <div className="flex items-center gap-1.5">
                                        {GST_QUICK_AMOUNTS.map((amt) => (
                                            <button
                                                key={amt}
                                                type="button"
                                                onClick={() =>
                                                    setGstAmount(amt)
                                                }
                                                className={cn(
                                                    "tracker-press flex-1 rounded-md border py-1 text-[11px] font-medium tabular-nums",
                                                    gstAmount === amt
                                                        ? "border-emerald-500/50 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                                        : "border-border/70 bg-card/60 text-muted-foreground hover:text-foreground"
                                                )}
                                            >
                                                ₹{amt / 1000}k
                                            </button>
                                        ))}
                                    </div>

                                    <div className="space-y-1.5 pt-0.5">
                                        <div className="flex items-baseline justify-between">
                                            <span className="text-[11px] text-muted-foreground">
                                                {gstMode === "exclusive"
                                                    ? "Final Total"
                                                    : "Base Amount"}
                                            </span>
                                            <span className="text-base font-bold tabular-nums text-foreground">
                                                {formatINR(
                                                    gstMode === "exclusive"
                                                        ? gstPreview.total
                                                        : gstPreview.taxable
                                                )}
                                            </span>
                                        </div>
                                        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted/80">
                                            <div
                                                className="h-full bg-emerald-500 transition-all duration-300 ease-out"
                                                style={{
                                                    width: `${gstPreview.basePct}%`,
                                                }}
                                            />
                                            <div
                                                className="h-full bg-amber-400 transition-all duration-300 ease-out"
                                                style={{
                                                    width: `${gstPreview.taxPct}%`,
                                                }}
                                            />
                                        </div>
                                        <div className="flex items-center justify-between text-[11px] tabular-nums text-muted-foreground">
                                            <span>
                                                CGST 9%:{" "}
                                                <strong className="font-medium text-foreground/90">
                                                    {formatINR(
                                                        gstPreview.halfTax
                                                    )}
                                                </strong>
                                            </span>
                                            <span>
                                                SGST 9%:{" "}
                                                <strong className="font-medium text-foreground/90">
                                                    {formatINR(
                                                        gstPreview.halfTax
                                                    )}
                                                </strong>
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className="relative mt-4 pt-1">
                                    <Link
                                        href={gstHref}
                                        className="tracker-press tracker-cta-shimmer inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 hover:bg-emerald-600 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                                    >
                                        Open Calculator
                                        <ArrowRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                                    </Link>
                                </div>
                            </article>
                        )}

                        {/* 02 · SAC & HSN Code Finder */}
                        {showSac && (
                            <article
                                className="tracker-enter tools-card-lift group relative flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-card/90 p-5 shadow-card hover:border-sky-500/45 hover:shadow-card-hover sm:p-6"
                                style={{ animationDelay: "180ms" }}
                            >
                                <div
                                    aria-hidden="true"
                                    className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-sky-500/10 opacity-70 blur-2xl transition-opacity duration-300 group-hover:opacity-100"
                                />

                                <div className="relative flex items-start justify-between gap-3">
                                    <div className="flex items-center gap-3">
                                        <span className="tools-float-hover flex h-10 w-10 items-center justify-center rounded-xl border border-sky-500/25 bg-sky-500/12 text-sky-600 dark:text-sky-400">
                                            <Hash className="h-5 w-5" />
                                        </span>
                                        <div>
                                            <span className="font-mono text-[11px] font-medium tabular-nums text-muted-foreground">
                                                02 · CODES
                                            </span>
                                            <h2 className="text-lg font-semibold tracking-tight text-foreground">
                                                <Link
                                                    href={sacHref}
                                                    className="transition-colors hover:text-sky-700 dark:hover:text-sky-400"
                                                >
                                                    SAC &amp; HSN Finder
                                                </Link>
                                            </h2>
                                        </div>
                                    </div>
                                    <Link
                                        href={sacHref}
                                        aria-label="Open SAC and HSN Code Finder"
                                        className="rounded-lg p-1.5 text-muted-foreground transition-all hover:bg-sky-500/10 hover:text-sky-600 dark:hover:text-sky-400"
                                    >
                                        <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                                    </Link>
                                </div>

                                <p className="relative mt-3 text-sm leading-relaxed text-muted-foreground">
                                    Search 37+ curated Indian service &amp;
                                    goods codes with GST rates and 1-click copy.
                                </p>

                                {/* Interactive Quick Copy Code List */}
                                <div className="relative mt-4 flex-1 space-y-2 rounded-xl border border-border/75 bg-background/70 p-3">
                                    <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                                        Quick copy popular codes
                                    </p>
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
                                                className={cn(
                                                    "tracker-press flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left",
                                                    isCopied
                                                        ? "border-emerald-500/45 bg-emerald-500/10"
                                                        : "border-border/70 bg-card/70 hover:border-sky-500/40 hover:bg-sky-500/[0.06]"
                                                )}
                                            >
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                                                            {item.code}
                                                        </span>
                                                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                                            {item.rate}
                                                        </span>
                                                    </div>
                                                    <p className="truncate text-[11px] text-muted-foreground">
                                                        {item.label}
                                                    </p>
                                                </div>
                                                <span
                                                    className={cn(
                                                        "flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs transition-colors",
                                                        isCopied
                                                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                                            : "border-border/70 bg-background/60 text-muted-foreground"
                                                    )}
                                                >
                                                    {isCopied ? (
                                                        <Check className="h-3.5 w-3.5" />
                                                    ) : (
                                                        <Copy className="h-3 w-3" />
                                                    )}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>

                                <div className="relative mt-4 pt-1">
                                    <Link
                                        href={sacHref}
                                        className="tracker-press inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-sky-500/35 bg-sky-500/10 px-4 text-sm font-semibold text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
                                    >
                                        Browse All 37 Codes
                                        <ArrowRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                                    </Link>
                                </div>
                            </article>
                        )}

                        {/* 03 · UPI QR Code Generator */}
                        {showUpi && (
                            <article
                                className="tracker-enter tools-card-lift group relative flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-card/90 p-5 shadow-card hover:border-violet-500/45 hover:shadow-card-hover sm:p-6"
                                style={{ animationDelay: "240ms" }}
                            >
                                <div
                                    aria-hidden="true"
                                    className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-violet-500/10 opacity-70 blur-2xl transition-opacity duration-300 group-hover:opacity-100"
                                />

                                <div className="relative flex items-start justify-between gap-3">
                                    <div className="flex items-center gap-3">
                                        <span className="tools-float-hover flex h-10 w-10 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/12 text-violet-600 dark:text-violet-400">
                                            <QrCode className="h-5 w-5" />
                                        </span>
                                        <div>
                                            <span className="font-mono text-[11px] font-medium tabular-nums text-muted-foreground">
                                                03 · PAYMENTS
                                            </span>
                                            <h2 className="text-lg font-semibold tracking-tight text-foreground">
                                                <Link
                                                    href={upiHref}
                                                    className="transition-colors hover:text-violet-700 dark:hover:text-violet-400"
                                                >
                                                    UPI QR Generator
                                                </Link>
                                            </h2>
                                        </div>
                                    </div>
                                    <Link
                                        href={upiHref}
                                        aria-label="Open UPI QR Code Generator"
                                        className="rounded-lg p-1.5 text-muted-foreground transition-all hover:bg-violet-500/10 hover:text-violet-600 dark:hover:text-violet-400"
                                    >
                                        <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                                    </Link>
                                </div>

                                <p className="relative mt-3 text-sm leading-relaxed text-muted-foreground">
                                    Create NPCI-compatible payment QRs. Download
                                    SVG or copy the{" "}
                                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                                        upi://pay
                                    </code>{" "}
                                    link.
                                </p>

                                {/* Interactive Live Mini QR Preview */}
                                <div className="relative mt-4 flex-1 space-y-3 rounded-xl border border-border/75 bg-background/70 p-3.5">
                                    <div className="flex items-center gap-3.5">
                                        <div className="relative shrink-0 overflow-hidden rounded-xl border border-border/60 bg-white p-2 shadow-sm">
                                            <QRCodeSVG
                                                value={previewUpiUri}
                                                size={68}
                                                level="M"
                                                includeMargin={false}
                                                aria-hidden="true"
                                            />
                                            <span
                                                aria-hidden="true"
                                                className="tools-scan-line"
                                            />
                                        </div>
                                        <div className="min-w-0 flex-1 space-y-2">
                                            <div>
                                                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                                                    Live preview
                                                </p>
                                                <p className="text-base font-bold tabular-nums text-foreground">
                                                    {formatINR(qrAmount)}
                                                </p>
                                            </div>
                                            <div className="flex flex-wrap gap-1">
                                                {UPI_APPS.map((app) => (
                                                    <span
                                                        key={app}
                                                        className="rounded border border-border/70 bg-card/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                                                    >
                                                        {app}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-1.5">
                                        {QR_QUICK_AMOUNTS.map((amt) => (
                                            <button
                                                key={amt}
                                                type="button"
                                                onClick={() => setQrAmount(amt)}
                                                className={cn(
                                                    "tracker-press flex-1 rounded-md border py-1 text-[11px] font-medium tabular-nums",
                                                    qrAmount === amt
                                                        ? "border-violet-500/50 bg-violet-500/12 text-violet-700 dark:text-violet-300"
                                                        : "border-border/70 bg-card/60 text-muted-foreground hover:text-foreground"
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

                                <div className="relative mt-4 pt-1">
                                    <Link
                                        href={upiHref}
                                        className="tracker-press inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-violet-500/35 bg-violet-500/10 px-4 text-sm font-semibold text-violet-700 hover:bg-violet-500/20 dark:text-violet-300"
                                    >
                                        Generate QR Code
                                        <ArrowRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                                    </Link>
                                </div>
                            </article>
                        )}
                    </div>
                )}

                {/* Quick 3-Step Workflow Strip */}
                <section
                    className="tracker-enter rounded-2xl border border-border/80 bg-card/70 p-5 shadow-card backdrop-blur-sm"
                    style={{ animationDelay: "300ms" }}
                >
                    <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Quick invoicing workflow
                        </h2>
                        <span className="text-[11px] text-muted-foreground">
                            Everything connects seamlessly
                        </span>
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                        <Link
                            href={`/${locale}/tools/sac-code-finder`}
                            className="tracker-press group flex items-center gap-3 rounded-xl border border-border/70 bg-background/60 p-3.5 hover:border-sky-500/40 hover:bg-sky-500/[0.04]"
                        >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/12 font-mono text-xs font-bold text-sky-700 dark:text-sky-300">
                                1
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-foreground">
                                    Pick SAC / HSN code
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                    1-click copy with typical GST rate
                                </p>
                            </div>
                            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-sky-600" />
                        </Link>

                        <Link
                            href={gstHref}
                            className="tracker-press group flex items-center gap-3 rounded-xl border border-border/70 bg-background/60 p-3.5 hover:border-emerald-500/40 hover:bg-emerald-500/[0.04]"
                        >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/12 font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300">
                                2
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-foreground">
                                    Verify GST split
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                    CGST + SGST or IGST in seconds
                                </p>
                            </div>
                            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-600" />
                        </Link>

                        <Link
                            href={upiHref}
                            className="tracker-press group flex items-center gap-3 rounded-xl border border-border/70 bg-background/60 p-3.5 hover:border-violet-500/40 hover:bg-violet-500/[0.04]"
                        >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-500/12 font-mono text-xs font-bold text-violet-700 dark:text-violet-300">
                                3
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-foreground">
                                    Attach UPI QR &amp; send
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                    Get paid faster via any UPI app
                                </p>
                            </div>
                            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-violet-600" />
                        </Link>
                    </div>
                </section>

                {/* Bottom CTA Banner */}
                <section
                    className="tracker-enter relative overflow-hidden rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/[0.08] via-card/95 to-card/95 p-6 shadow-card sm:p-7"
                    style={{ animationDelay: "360ms" }}
                >
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -bottom-16 -right-12 h-48 w-48 rounded-full bg-emerald-500/15 blur-3xl"
                    />
                    <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <h2 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                                Need a full Tax Invoice or Bill of Supply?
                            </h2>
                            <p className="mt-1 text-sm text-muted-foreground">
                                Combine GST splits, SAC codes, and dynamic UPI
                                QR codes in one A4 PDF — free, private, and
                                instant.
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5">
                            <Link
                                href={`/${locale}/invoices`}
                                className="tracker-press inline-flex h-10 items-center justify-center rounded-xl border border-border/80 bg-background/80 px-4 text-sm font-medium text-foreground hover:bg-muted"
                            >
                                View Invoices
                            </Link>
                            <Link
                                href={`/${locale}`}
                                className="tracker-press tracker-cta-shimmer inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 text-sm font-semibold text-white shadow-sm shadow-emerald-600/25 hover:bg-emerald-600 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                            >
                                Open Invoice Builder
                                <ArrowRight className="h-4 w-4" />
                            </Link>
                        </div>
                    </div>
                </section>
            </div>
        </main>
    );
}
