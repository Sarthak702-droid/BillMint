import type { Metadata } from "next";

// Client component
import GstCalculatorClient from "./GstCalculatorClient";
import { ToolJsonLd } from "@/app/components/tools/ToolShell";
import { getToolBySlug } from "@/lib/tools/catalog";

// SEO
import { languageAlternates, ROOTKEYWORDS } from "@/lib/seo";
import { BASE_URL } from "@/lib/variables";

export async function generateMetadata(props: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await props.params;
    const title = "Free GST Calculator India (CGST, SGST & IGST) — BillMint";
    const description =
        "Calculate GST exclusive or inclusive amounts in ₹ with automatic CGST + SGST (intra-state) or IGST (inter-state) breakdown and Lakhs/Crores words.";

    const languages = Object.fromEntries(
        Object.entries(languageAlternates()).map(([lang, path]) => [
            lang,
            `${path}/tools/gst-calculator`,
        ])
    );

    return {
        metadataBase: new URL(BASE_URL),
        title,
        description,
        keywords: [
            ...ROOTKEYWORDS,
            "gst calculator india",
            "cgst sgst calculator",
            "igst calculator",
            "gst inclusive exclusive calculator",
        ],
        robots: { index: true, follow: true },
        alternates: { canonical: `/${locale}/tools/gst-calculator`, languages },
        openGraph: {
            type: "website",
            siteName: "BillMint",
            title,
            description,
            url: `/${locale}/tools/gst-calculator`,
            locale,
        },
        twitter: { card: "summary_large_image", title, description },
    };
}

import { setRequestLocale } from "next-intl/server";

export default async function GstCalculatorPage(props: {
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await props.params;
    setRequestLocale(locale);
    const tool = getToolBySlug("gst-calculator");
    return (
        <>
            {tool && <ToolJsonLd locale={locale} tool={tool} />}
            <GstCalculatorClient locale={locale} />
        </>
    );
}
