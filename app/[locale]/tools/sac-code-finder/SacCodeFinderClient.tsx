"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

// ShadCn
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/use-toast";

// Icons
import { ArrowLeft, ArrowRight, Check, Copy, Search } from "lucide-react";

type CodeEntry = {
    code: string;
    type: "SAC" | "HSN";
    category: string;
    title: string;
    description: string;
    gstRate: string;
};

const SAC_HSN_CODES: CodeEntry[] = [
    // IT & Software
    {
        code: "998314",
        type: "SAC",
        category: "IT & Software",
        title: "Software Design & Development",
        description:
            "Custom web/mobile app development, APIs, SaaS engineering, and freelance coding services.",
        gstRate: "18%",
    },
    {
        code: "998313",
        type: "SAC",
        category: "IT & Software",
        title: "IT Consulting & Support",
        description:
            "Technical architecture, DevOps consulting, cloud migration, and IT advisory services.",
        gstRate: "18%",
    },
    {
        code: "998315",
        type: "SAC",
        category: "IT & Software",
        title: "Cloud Hosting & Infrastructure",
        description:
            "Web hosting, server management, domain/DNS management, and cloud platform services.",
        gstRate: "18%",
    },
    {
        code: "998316",
        type: "SAC",
        category: "IT & Software",
        title: "IT Infrastructure & Maintenance",
        description:
            "Ongoing software maintenance, bug fixes, SLA retainers, and system administration.",
        gstRate: "18%",
    },
    {
        code: "998319",
        type: "SAC",
        category: "IT & Software",
        title: "Other IT Services (Data / QA)",
        description:
            "QA testing, data engineering, automation scripts, and miscellaneous IT services.",
        gstRate: "18%",
    },
    {
        code: "998439",
        type: "SAC",
        category: "IT & Software",
        title: "SaaS & Online Software Access",
        description:
            "Subscription-based digital tools, templates, and online software products.",
        gstRate: "18%",
    },

    // Design & Creative
    {
        code: "998391",
        type: "SAC",
        category: "Design & Creative",
        title: "Specialty Design Services",
        description:
            "UI/UX design, brand identity, graphic design, product design, and packaging design.",
        gstRate: "18%",
    },
    {
        code: "998392",
        type: "SAC",
        category: "Design & Creative",
        title: "Industrial & Product Design",
        description:
            "3D product modelling, CAD industrial design, and hardware enclosure design.",
        gstRate: "18%",
    },
    {
        code: "998399",
        type: "SAC",
        category: "Design & Creative",
        title: "Other Creative & Design Work",
        description:
            "Motion graphics, illustrations, presentation decks, and creative direction.",
        gstRate: "18%",
    },
    {
        code: "998912",
        type: "SAC",
        category: "Design & Creative",
        title: "Printing & Visual Production",
        description:
            "Print collateral, brochures, merchandise printing, and physical brand materials.",
        gstRate: "18%",
    },

    // Marketing & Content
    {
        code: "998361",
        type: "SAC",
        category: "Marketing & Content",
        title: "Advertising & Performance Marketing",
        description:
            "Meta/Google ads management, campaign strategy, agency retainers, and ad creative.",
        gstRate: "18%",
    },
    {
        code: "998362",
        type: "SAC",
        category: "Marketing & Content",
        title: "Media Buying & Ad Space",
        description:
            "Purchasing or reselling digital, print, outdoor, or influencer ad placements.",
        gstRate: "18%",
    },
    {
        code: "998363",
        type: "SAC",
        category: "Marketing & Content",
        title: "SEO, SMM & Digital Marketing",
        description:
            "Social media management, SEO audits, email marketing, and growth consulting.",
        gstRate: "18%",
    },
    {
        code: "998371",
        type: "SAC",
        category: "Marketing & Content",
        title: "Market Research & Analytics",
        description:
            "Customer surveys, competitor research, user interviews, and analytics reporting.",
        gstRate: "18%",
    },
    {
        code: "998212",
        type: "SAC",
        category: "Marketing & Content",
        title: "Public Relations (PR) Services",
        description:
            "Press releases, media outreach, reputation management, and brand communications.",
        gstRate: "18%",
    },
    {
        code: "998911",
        type: "SAC",
        category: "Marketing & Content",
        title: "Publishing & Copywriting",
        description:
            "Ghostwriting, blog articles, website copy, newsletters, and editorial writing.",
        gstRate: "18%",
    },

    // Video & Photo
    {
        code: "998386",
        type: "SAC",
        category: "Video & Photo",
        title: "Photography & Videography",
        description:
            "Product shoots, event photography, brand films, and commercial studio shoots.",
        gstRate: "18%",
    },
    {
        code: "998387",
        type: "SAC",
        category: "Video & Photo",
        title: "Photo & Video Editing",
        description:
            "Post-production, YouTube/reel editing, colour grading, retouching, and VFX.",
        gstRate: "18%",
    },
    {
        code: "999612",
        type: "SAC",
        category: "Video & Photo",
        title: "Film, Audio & Podcast Production",
        description:
            "Short films, commercials, podcast production, voice-over, and sound design.",
        gstRate: "18%",
    },

    // Consulting & Legal/CA
    {
        code: "998311",
        type: "SAC",
        category: "Consulting & Legal",
        title: "Management & Business Consulting",
        description:
            "Strategy consulting, fractional CXO, operations advisory, and startup mentoring.",
        gstRate: "18%",
    },
    {
        code: "998312",
        type: "SAC",
        category: "Consulting & Legal",
        title: "Financial & Business Advisory",
        description:
            "Fundraising decks, financial modelling, valuation advisory, and CFO services.",
        gstRate: "18%",
    },
    {
        code: "998221",
        type: "SAC",
        category: "Consulting & Legal",
        title: "Audit & Financial Accounting",
        description:
            "CA audit services, bookkeeping, monthly reconciliations, and MIS reporting.",
        gstRate: "18%",
    },
    {
        code: "998231",
        type: "SAC",
        category: "Consulting & Legal",
        title: "Tax & GST Consultancy",
        description:
            "GST filings, income tax returns, TDS compliance, and tax planning advisory.",
        gstRate: "18%",
    },
    {
        code: "998211",
        type: "SAC",
        category: "Consulting & Legal",
        title: "Legal Advisory & Drafting",
        description:
            "Contract drafting, IP/trademark filings, startup incorporation, and legal counsel.",
        gstRate: "18%",
    },
    {
        code: "998512",
        type: "SAC",
        category: "Consulting & Legal",
        title: "HR, Recruiting & Talent Search",
        description:
            "Executive search, staffing commissions, and recruitment agency placements.",
        gstRate: "18%",
    },

    // Architecture & Engineering
    {
        code: "998321",
        type: "SAC",
        category: "Architecture",
        title: "Architectural Advisory & Design",
        description:
            "Building blueprints, urban planning, spatial design, and architectural consultancy.",
        gstRate: "18%",
    },
    {
        code: "998322",
        type: "SAC",
        category: "Architecture",
        title: "Interior Design Services",
        description:
            "Residential and commercial interior styling, 3D renders, and turnkey supervision.",
        gstRate: "18%",
    },
    {
        code: "998331",
        type: "SAC",
        category: "Architecture",
        title: "Engineering Consulting",
        description:
            "Civil, structural, mechanical, and electrical engineering design & drawings.",
        gstRate: "18%",
    },

    // Education & Coaching
    {
        code: "999293",
        type: "SAC",
        category: "Education",
        title: "Commercial Training & Coaching",
        description:
            "Corporate workshops, paid bootcamps, cohort courses, and upskilling programs.",
        gstRate: "18%",
    },
    {
        code: "999299",
        type: "SAC",
        category: "Education",
        title: "Online Tutoring & Mentorship",
        description:
            "1:1 coaching, skill training, exam prep, and independent tutoring services.",
        gstRate: "18%",
    },
    {
        code: "999294",
        type: "SAC",
        category: "Education",
        title: "Formal Educational Services",
        description:
            "Recognised degree/diploma institutions (typically exempt under GST).",
        gstRate: "0% (Exempt)",
    },

    // D2C & Goods (HSN)
    {
        code: "6109",
        type: "HSN",
        category: "D2C & Goods",
        title: "T-Shirts & Knitted Apparel",
        description:
            "Cotton and blended t-shirts, singlets, and knitted tops (check threshold for 5% vs 12%).",
        gstRate: "5% / 12%",
    },
    {
        code: "8471",
        type: "HSN",
        category: "D2C & Goods",
        title: "Laptops, Computers & Units",
        description:
            "Personal computers, servers, laptops, and automatic data processing hardware.",
        gstRate: "18%",
    },
    {
        code: "8517",
        type: "HSN",
        category: "D2C & Goods",
        title: "Smartphones & Networking Gear",
        description:
            "Mobile phones, routers, modems, and telecommunication equipment.",
        gstRate: "18%",
    },
    {
        code: "4901",
        type: "HSN",
        category: "D2C & Goods",
        title: "Printed Books & Brochures",
        description:
            "Printed educational and reading books (typically exempt from GST).",
        gstRate: "0% (Exempt)",
    },
    {
        code: "3304",
        type: "HSN",
        category: "D2C & Goods",
        title: "Skincare & Beauty Products",
        description:
            "D2C cosmetics, moisturisers, sunscreens, and personal skincare items.",
        gstRate: "18%",
    },
    {
        code: "9403",
        type: "HSN",
        category: "D2C & Goods",
        title: "Furniture & Wooden Decor",
        description:
            "Office desks, chairs, shelves, and handcrafted home furniture.",
        gstRate: "18%",
    },
];

const CATEGORIES = [
    "All",
    "IT & Software",
    "Design & Creative",
    "Marketing & Content",
    "Video & Photo",
    "Consulting & Legal",
    "Architecture",
    "Education",
    "D2C & Goods",
] as const;

export default function SacCodeFinderClient({ locale }: { locale: string }) {
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState<string>("All");
    const [copiedCode, setCopiedCode] = useState<string | null>(null);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return SAC_HSN_CODES.filter((item) => {
            if (category !== "All" && item.category !== category) return false;
            if (!q) return true;
            return (
                item.code.includes(q) ||
                item.title.toLowerCase().includes(q) ||
                item.description.toLowerCase().includes(q) ||
                item.category.toLowerCase().includes(q) ||
                item.type.toLowerCase().includes(q)
            );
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
        <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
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
            <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
                <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        type="search"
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
                <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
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

            <div className="mt-10 flex flex-col items-start justify-between gap-4 rounded-2xl border border-border bg-card p-6 sm:flex-row sm:items-center">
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
