"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

// ShadCn
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/use-toast";

// Icons
import { ArrowLeft, ArrowRight, Check, Copy, Search } from "lucide-react";

// Data
import { CATEGORIES, matchesSacHsnCode, SAC_HSN_CODES } from "@/lib/tools/sacHsnCodes";

export default function SacCodeFinderClient({ locale }: { locale: string }) {
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState<string>("All");
    const [copiedCode, setCopiedCode] = useState<string | null>(null);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const qParam = params.get("q");
        if (qParam) {
            setQuery(qParam);
        }
        const catParam = params.get("category");
        if (catParam && (CATEGORIES as readonly string[]).includes(catParam)) {
            setCategory(catParam);
        }
    }, []);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return SAC_HSN_CODES.filter((item) => {
            if (category !== "All" && item.category !== category) return false;
            if (!q) return true;
            return matchesSacHsnCode(item, q);
        });
    }, [query, category]);

    const handleCopy = async (code: string) => {
        try {
            await navigator.clipboard.writeText(code);
            setCopiedCode(code);
            toast({
                title: `Copied ${code}`,
                description: "Paste it directly into the HSN / SAC field.",
            });
            setTimeout(() => {
                setCopiedCode((prev) => (prev === code ? null : prev));
            }, 1800);
        } catch {
            toast({
                title: "Copy failed",
                description: `Select and copy ${code} manually.`,
                variant: "destructive",
            });
        }
    };

    return (
        <main className="container py-8 sm:py-10">
            <Link
                href={`/${locale}/tools`}
                className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
                <ArrowLeft className="h-4 w-4" />
                Back to Free Tools
            </Link>

            <div className="mb-7 flex flex-col gap-2">
                <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                        <Search className="h-5 w-5" />
                    </span>
                    <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                        SAC &amp; HSN Code Finder
                    </h1>
                </div>
                <p className="text-sm text-muted-foreground sm:text-base">
                    Search {SAC_HSN_CODES.length}+ common Indian service (SAC)
                    and product (HSN) codes with typical GST rates. Always
                    confirm applicability with your CA.
                </p>
            </div>

            {/* Search & Filters */}
            <div className="mb-6 flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:p-5">
                <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        type="search"
                        aria-label="Search SAC or HSN codes"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search by code (998314), service (design, SEO, CA, coaching), or D2C product..."
                        className="h-11 pl-9"
                    />
                </div>

                <div className="flex flex-wrap gap-1.5">
                    {CATEGORIES.map((cat) => {
                        const active = category === cat;
                        return (
                            <button
                                key={cat}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setCategory(cat)}
                                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                                    active
                                        ? "border-emerald-600/40 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-300"
                                        : "border-border bg-background text-muted-foreground hover:border-slate-400 hover:text-foreground dark:hover:border-slate-600"
                                }`}
                            >
                                {cat}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Results count */}
            <div className="mb-3 flex items-center justify-between text-xs text-muted-foreground">
                <span>
                    Showing{" "}
                    <strong className="font-semibold tabular-nums text-foreground">
                        {filtered.length}
                    </strong>{" "}
                    {filtered.length === 1 ? "code" : "codes"}
                </span>
                {(query || category !== "All") && (
                    <button
                        type="button"
                        onClick={() => {
                            setQuery("");
                            setCategory("All");
                        }}
                        className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                        Reset filters
                    </button>
                )}
            </div>

            {/* Cards */}
            {filtered.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border bg-card px-6 py-12 text-center">
                    <p className="text-sm font-medium text-foreground">
                        No matching SAC/HSN code found.
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                        Try a broader keyword like &ldquo;software&rdquo;,
                        &ldquo;design&rdquo;, &ldquo;consulting&rdquo;, or
                        &ldquo;marketing&rdquo;.
                    </p>
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {filtered.map((item) => {
                        const isCopied = copiedCode === item.code;
                        return (
                            <div
                                key={`${item.type}-${item.code}`}
                                className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-slate-300 dark:hover:border-slate-700"
                            >
                                <div>
                                    <div className="mb-2 flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            <span className="rounded-md bg-foreground px-2 py-0.5 text-xs font-bold tabular-nums text-background">
                                                {item.code}
                                            </span>
                                            <span className="rounded border border-border bg-muted/60 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                {item.type}
                                            </span>
                                        </div>
                                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300">
                                            GST {item.gstRate}
                                        </span>
                                    </div>
                                    <h2 className="text-sm font-semibold text-foreground">
                                        {item.title}
                                    </h2>
                                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                        {item.description}
                                    </p>
                                </div>

                                <div className="flex items-center justify-between border-t border-border/70 pt-2.5">
                                    <span className="text-[11px] text-muted-foreground">
                                        {item.category}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => handleCopy(item.code)}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:border-emerald-500/50 hover:text-emerald-700 dark:hover:text-emerald-400"
                                    >
                                        {isCopied ? (
                                            <>
                                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                                                Copied
                                            </>
                                        ) : (
                                            <>
                                                <Copy className="h-3.5 w-3.5" />
                                                Copy code
                                            </>
                                        )}
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            <div className="mt-10 flex flex-col items-start justify-between gap-4 rounded-lg border border-border bg-card p-6 sm:flex-row sm:items-center">
                <div>
                    <h2 className="text-base font-semibold text-foreground">
                        Found your SAC code?
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                        BillMint includes 1-tap SAC quick-picks right inside
                        every invoice line item.
                    </p>
                </div>
                <Link
                    href={`/${locale}`}
                    className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                >
                    Create Free Invoice
                    <ArrowRight className="h-4 w-4" />
                </Link>
            </div>
        </main>
    );
}
