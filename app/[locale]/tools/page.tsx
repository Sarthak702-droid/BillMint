import type { Metadata } from "next";
import Link from "next/link";

// SEO
import { languageAlternates, ROOTKEYWORDS } from "@/lib/seo";
import { BASE_URL } from "@/lib/variables";

// Icons
import {
    ArrowRight,
    Calculator,
    QrCode,
    Search,
    ShieldCheck,
} from "lucide-react";

const TOOLS = [
    {
        slug: "gst-calculator",
        title: "GST Calculator",
        description:
            "Instantly add or remove GST from any amount in ₹. Automatic CGST + SGST (intra-state) or IGST (inter-state) split with Lakhs/Crores words.",
        badge: "Exclusive & Inclusive",
        icon: Calculator,
    },
    {
        slug: "sac-code-finder",
        title: "SAC & HSN Code Finder",
        description:
            "Search 35+ curated Indian freelancer, IT, design, consulting, media, and D2C SAC/HSN codes with typical GST rates and 1-click copy.",
        badge: "35+ Curated Codes",
        icon: Search,
    },
    {
        slug: "upi-qr-generator",
        title: "UPI QR Code Generator",
        description:
            "Generate a crisp NPCI-compatible UPI payment QR code for GPay, PhonePe, Paytm, and BHIM. Download SVG or copy the upi://pay link.",
        badge: "Free SVG Download",
        icon: QrCode,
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

    return (
        <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
            <div className="mb-10 max-w-2xl">
                <span className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    100% Free · No Login · Runs in Browser
                </span>
                <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                    Free GST &amp; UPI Tools
                </h1>
                <p className="mt-3 text-base text-muted-foreground sm:text-lg">
                    Quick, zero-signup utilities built for Indian freelancers,
                    consultants, studios, and small businesses.
                </p>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {TOOLS.map((tool) => {
                    const Icon = tool.icon;
                    return (
                        <Link
                            key={tool.slug}
                            href={`/${locale}/tools/${tool.slug}`}
                            className="group flex flex-col justify-between rounded-2xl border border-border bg-card p-6 transition-all hover:border-emerald-500/50 hover:shadow-md"
                        >
                            <div>
                                <div className="mb-4 flex items-center justify-between gap-2">
                                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                                        <Icon className="h-5 w-5" />
                                    </span>
                                    <span className="rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                        {tool.badge}
                                    </span>
                                </div>
                                <h2 className="text-lg font-semibold text-foreground group-hover:text-emerald-700 dark:group-hover:text-emerald-400">
                                    {tool.title}
                                </h2>
                                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                                    {tool.description}
                                </p>
                            </div>

                            <div className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                                Open tool
                                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                            </div>
                        </Link>
                    );
                })}
            </div>

            <div className="mt-12 flex flex-col items-start justify-between gap-4 rounded-2xl border border-border bg-card p-6 sm:flex-row sm:items-center sm:p-8">
                <div>
                    <h2 className="text-lg font-semibold text-foreground">
                        Ready to send a GST invoice?
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                        Create a GST Tax Invoice or Bill of Supply with a
                        dynamic UPI QR code in under 30 seconds.
                    </p>
                </div>
                <Link
                    href={`/${locale}`}
                    className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                >
                    Create Free Invoice
                    <ArrowRight className="h-4 w-4" />
                </Link>
            </div>
        </main>
    );
}
