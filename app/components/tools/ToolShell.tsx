import Link from "next/link";
import { ArrowRight, ChevronRight, Crown, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
    buildBreadcrumbJsonLd,
    buildFaqJsonLd,
    buildToolJsonLd,
    localePath,
} from "@/lib/seo";
import { getRelatedTools, type ToolCatalogItem } from "@/lib/tools/catalog";
import { BASE_URL } from "@/lib/variables";

export function ToolJsonLd({
    locale,
    tool,
}: {
    locale: string;
    tool: ToolCatalogItem;
}) {
    const base = `${BASE_URL}${localePath(locale)}`;
    const webApp = buildToolJsonLd(locale, tool);
    const breadcrumb = buildBreadcrumbJsonLd([
        { name: "BillMint", url: base },
        { name: "Free Tools", url: `${base}/tools` },
        { name: tool.title, url: `${base}/tools/${tool.slug}` },
    ]);
    const faq = tool.faqs.length > 0 ? buildFaqJsonLd(tool.faqs) : null;

    return (
        <>
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify(webApp).replace(/</g, "\\u003c"),
                }}
            />
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify(breadcrumb).replace(/</g, "\\u003c"),
                }}
            />
            {faq && (
                <script
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{
                        __html: JSON.stringify(faq).replace(/</g, "\\u003c"),
                    }}
                />
            )}
        </>
    );
}

export default function ToolShell({
    locale,
    tool,
    children,
}: {
    locale: string;
    tool: ToolCatalogItem;
    children: React.ReactNode;
}) {
    const related = getRelatedTools(tool.slug, 4);

    return (
        <main className="min-h-[calc(100dvh-8rem)] bg-background py-6 pb-24 sm:py-8">
            <ToolJsonLd locale={locale} tool={tool} />

            <div className="container space-y-8">
                {/* Breadcrumb & Header */}
                <header className="print-hidden space-y-3 border-b border-border pb-5">
                    <nav
                        aria-label="Breadcrumb"
                        className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
                    >
                        <Link
                            href={`/${locale}`}
                            className="hover:text-foreground transition-colors"
                        >
                            BillMint
                        </Link>
                        <ChevronRight className="h-3.5 w-3.5" />
                        <Link
                            href={`/${locale}/tools`}
                            className="hover:text-foreground transition-colors"
                        >
                            Free Tools
                        </Link>
                        <ChevronRight className="h-3.5 w-3.5" />
                        <span className="font-medium text-foreground">
                            {tool.shortTitle}
                        </span>
                    </nav>

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                        <div className="max-w-2xl space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="secondary" className="text-[11px]">
                                    {tool.badge}
                                </Badge>
                                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                    Free · No login · Browser-only
                                </span>
                            </div>
                            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                                {tool.title}
                            </h1>
                            <p className="text-sm leading-relaxed text-muted-foreground">
                                {tool.description}
                            </p>
                        </div>

                        <Button asChild variant="outline" size="sm" className="shrink-0">
                            <Link href={`/${locale}`}>
                                Open Full Invoice Builder
                                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                            </Link>
                        </Button>
                    </div>
                </header>

                {/* Interactive tool content */}
                {children}

                {/* 3-Layer Conversion Ladder CTA */}
                <Card className="print-hidden border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/60 dark:bg-emerald-950/20">
                    <CardContent className="flex flex-col gap-4 p-6 md:flex-row md:items-center md:justify-between">
                        <div className="space-y-1">
                            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                                <Crown className="h-3.5 w-3.5" />
                                Save time on your next invoice
                            </div>
                            <h2 className="text-base font-semibold text-foreground sm:text-lg">
                                Save your logo &amp; GSTIN free — unlock CA GST Packs with Pro
                            </h2>
                            <p className="text-sm text-muted-foreground">
                                Sign in free to remember your last 10 invoices and Paid/Unpaid
                                status. Upgrade to Pro (₹1,499/yr) for watermark-free PDFs,
                                Monthly CA Zip Packs, and auto reminders.
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                            <Button asChild variant="outline">
                                <Link href={`/${locale}/login`}>Save Free Account</Link>
                            </Button>
                            <Button asChild variant="brand">
                                <Link href={`/${locale}/pricing`}>
                                    See Pro — ₹1,499/yr
                                </Link>
                            </Button>
                        </div>
                    </CardContent>
                </Card>

                {/* FAQ Section */}
                {tool.faqs.length > 0 && (
                    <section className="print-hidden space-y-4">
                        <h2 className="text-lg font-semibold tracking-tight text-foreground">
                            Frequently Asked Questions
                        </h2>
                        <div className="grid gap-3 md:grid-cols-2">
                            {tool.faqs.map((item) => (
                                <div
                                    key={item.q}
                                    className="rounded-lg border border-border bg-card p-4 space-y-1.5"
                                >
                                    <h3 className="text-sm font-semibold text-foreground">
                                        {item.q}
                                    </h3>
                                    <p className="text-xs leading-relaxed text-muted-foreground">
                                        {item.a}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {/* Related Tools */}
                <section className="print-hidden space-y-4 border-t border-border pt-6">
                    <div className="flex items-center justify-between">
                        <h2 className="text-base font-semibold text-foreground">
                            More Free Indian Billing &amp; GST Tools
                        </h2>
                        <Link
                            href={`/${locale}/tools`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                        >
                            View all 12 tools
                            <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        {related.map((rel) => (
                            <Link
                                key={rel.slug}
                                href={`/${locale}/tools/${rel.slug}`}
                                className="group rounded-lg border border-border bg-card p-4 transition-colors hover:border-emerald-500/60 hover:bg-muted/40"
                            >
                                <Badge variant="outline" className="text-[10px] font-normal">
                                    {rel.badge}
                                </Badge>
                                <p className="mt-2 text-sm font-semibold text-foreground group-hover:text-emerald-700 dark:group-hover:text-emerald-400">
                                    {rel.title}
                                </p>
                                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                                    {rel.description}
                                </p>
                            </Link>
                        ))}
                    </div>
                </section>
            </div>
        </main>
    );
}
