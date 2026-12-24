import type { Metadata } from "next";
import Link from "next/link";
import { setRequestLocale } from "next-intl/server";

// SEO
import { languageAlternates, ROOTKEYWORDS } from "@/lib/seo";
import { BASE_URL } from "@/lib/variables";

// Icons
import { ArrowRight, ArrowUpRight } from "lucide-react";

const TOOLS = [
    {
        index: "01",
        slug: "gst-calculator",
        title: "GST Calculator",
        description:
            "Add or remove GST from any rupee amount with intra-state (CGST + SGST) or inter-state (IGST) split and amount in words.",
        meta: "Exclusive & inclusive · Lakhs/Crores",
    },
    {
        index: "02",
        slug: "sac-code-finder",
        title: "SAC & HSN Code Finder",
        description:
            "Look up curated Indian service and goods codes with typical GST rates and copy them directly into your invoice.",
        meta: "35+ codes · 1-click copy",
    },
    {
        index: "03",
        slug: "upi-qr-generator",
        title: "UPI QR Code Generator",
        description:
            "Create an NPCI-compatible payment QR code for GPay, PhonePe, Paytm, and BHIM. Download SVG or copy the upi://pay link.",
        meta: "SVG download · Local only",
    },
] as const;

export async function generateMetadata(props: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await props.params;
    const title = "Free GST & UPI Tools for Indian Freelancers — BillMint";
    const description =
        "Zero-login browser tools for Indian freelancers and agencies: GST Calculator (CGST/SGST/IGST), SAC/HSN Code Finder, and UPI QR Code Generator.";

    const languages = Object.fromEntries(
        Object.entries(languageAlternates()).map(([lang, path]) => [
            lang,
            `${path}/tools`,
        ])
    );

    return {
        metadataBase: new URL(BASE_URL),
        title,
        description,
        keywords: [
            ...ROOTKEYWORDS,
            "free gst calculator india",
            "sac code finder",
            "upi qr code generator",
        ],
        robots: { index: true, follow: true },
        alternates: { canonical: `/${locale}/tools`, languages },
        openGraph: {
            type: "website",
            siteName: "BillMint",
            title,
            description,
            url: `/${locale}/tools`,
            locale,
        },
        twitter: { card: "summary_large_image", title, description },
    };
}

export default async function ToolsHubPage(props: {
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await props.params;
    setRequestLocale(locale);

    return (
        <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 sm:py-20">
            <header className="mb-10">
                <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                    GST &amp; UPI Tools
                </h1>
                <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground sm:text-base">
                    Browser-based utilities for Indian invoicing. No account
                    required, nothing leaves your device.
                </p>
            </header>

            <div className="divide-y divide-border border-y border-border">
                {TOOLS.map((tool) => (
                    <Link
                        key={tool.slug}
                        href={`/${locale}/tools/${tool.slug}`}
                        className="group -mx-3 flex items-start justify-between gap-4 px-3 py-6 transition-colors hover:bg-muted/40 sm:-mx-4 sm:items-center sm:px-4 sm:py-7"
                    >
                        <div className="flex min-w-0 items-baseline gap-4 sm:gap-6">
                            <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                                {tool.index}
                            </span>
                            <div className="min-w-0">
                                <h2 className="text-base font-semibold tracking-tight text-foreground transition-colors group-hover:text-emerald-700 dark:group-hover:text-emerald-400 sm:text-lg">
                                    {tool.title}
                                </h2>
                                <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">
                                    {tool.description}
                                </p>
                                <p className="mt-2 text-xs text-muted-foreground/80">
                                    {tool.meta}
                                </p>
                            </div>
                        </div>

                        <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground sm:mt-0" />
                    </Link>
                ))}
            </div>

            <div className="mt-10 flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-muted-foreground">
                    Need a full Tax Invoice or Bill of Supply?
                </p>
                <Link
                    href={`/${locale}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                >
                    Open Invoice Builder
                    <ArrowRight className="h-3.5 w-3.5" />
                </Link>
            </div>
        </main>
    );
}
