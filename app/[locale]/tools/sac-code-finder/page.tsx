import type { Metadata } from "next";

// Client component
import SacCodeFinderClient from "./SacCodeFinderClient";
import { ToolJsonLd } from "@/app/components/tools/ToolShell";
import { getToolBySlug } from "@/lib/tools/catalog";

// SEO
import { languageAlternates, ROOTKEYWORDS } from "@/lib/seo";
import { BASE_URL } from "@/lib/variables";

export async function generateMetadata(props: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await props.params;
    const title =
        "SAC & HSN Code Finder for Indian Freelancers & Agencies — BillMint";
    const description =
        "Search 35+ curated Indian SAC & HSN codes for IT/software, UI/UX design, consulting, marketing, video/photo, tutoring, legal/CA, and D2C with GST rates.";

    const languages = Object.fromEntries(
        Object.entries(languageAlternates()).map(([lang, path]) => [
            lang,
            `${path}/tools/sac-code-finder`,
        ])
    );

    return {
        metadataBase: new URL(BASE_URL),
        title,
        description,
        keywords: [
            ...ROOTKEYWORDS,
            "sac code finder",
            "hsn code finder india",
            "sac code for freelancers",
            "gst rate for services india",
        ],
        robots: { index: true, follow: true },
        alternates: { canonical: `/${locale}/tools/sac-code-finder`, languages },
        openGraph: {
            type: "website",
            siteName: "BillMint",
            title,
            description,
            url: `/${locale}/tools/sac-code-finder`,
            locale,
        },
        twitter: { card: "summary_large_image", title, description },
    };
}

import { setRequestLocale } from "next-intl/server";

export default async function SacCodeFinderPage(props: {
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await props.params;
    setRequestLocale(locale);
    const tool = getToolBySlug("sac-code-finder");
    return (
        <>
            {tool && <ToolJsonLd locale={locale} tool={tool} />}
            <SacCodeFinderClient locale={locale} />
        </>
    );
}
