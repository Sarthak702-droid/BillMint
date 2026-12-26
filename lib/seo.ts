import type { Metadata } from "next";

import { BASE_URL, DEFAULT_LOCALE, LOCALES } from "@/lib/variables";
import type { ToolCatalogItem } from "@/lib/tools/catalog";

export const ROOTKEYWORDS = [
    "BillMint",
    "GST invoice generator",
    "Indian invoice generator",
    "UPI QR invoice",
    "free GST billing software",
    "tax invoice template India",
    "bill of supply generator",
    "CGST SGST IGST invoice",
    "HSN SAC invoice",
    "PDF invoice India",
];

/** Path for a locale, always prefixed — routing uses localePrefix "always". */
export const localePath = (locale: string) => `/${locale}`;

/**
 * `alternates.languages` for Next's metadata.
 */
export function languageAlternates(suffix = ""): Record<string, string> {
    const languages: Record<string, string> = {};
    for (const { code } of LOCALES) {
        languages[code] = `${localePath(code)}${suffix}`;
    }
    languages["x-default"] = `${localePath(DEFAULT_LOCALE)}${suffix}`;
    return languages;
}

/**
 * Consistent Metadata helper for indexed sub-pages (legal, pricing, guide, tools).
 */
export function buildPageMetadata(params: {
    locale: string;
    pathSuffix: string;
    title: string;
    description: string;
    keywords?: string[];
}): Metadata {
    const { locale, pathSuffix, title, description, keywords = ROOTKEYWORDS } = params;
    const canonical = `${localePath(locale)}${pathSuffix}`;
    return {
        metadataBase: new URL(BASE_URL),
        title,
        description,
        keywords,
        robots: { index: true, follow: true },
        alternates: {
            canonical,
            languages: languageAlternates(pathSuffix),
        },
        openGraph: {
            type: "website",
            siteName: "BillMint",
            title,
            description,
            url: canonical,
            locale,
        },
        twitter: {
            card: "summary_large_image",
            title,
            description,
        },
    };
}

export function buildToolMetadata(
    locale: string,
    tool: ToolCatalogItem
): Metadata {
    return buildPageMetadata({
        locale,
        pathSuffix: `/tools/${tool.slug}`,
        title: tool.metaTitle,
        description: tool.metaDescription,
        keywords: [...ROOTKEYWORDS, ...tool.keywords],
    });
}

/**
 * Structured data for BillMint root app.
 */
export function buildJsonLd(locale: string) {
    const url = `${BASE_URL}${localePath(locale)}`;

    return {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        "@id": `${BASE_URL}/#app`,
        name: "BillMint",
        url,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Any",
        description:
            "Free, private GST & UPI invoice generator for India. Build Tax Invoices and Bills of Supply with CGST/SGST/IGST splits, HSN/SAC codes, and scannable UPI QR codes.",
        inLanguage: locale,
        keywords: ROOTKEYWORDS,
        image: `${BASE_URL}${localePath(locale)}/opengraph-image`,
        offers: {
            "@type": "Offer",
            price: "0",
            priceCurrency: "INR",
        },
    };
}

/** WebApplication JSON-LD for each free utility page. */
export function buildToolJsonLd(locale: string, tool: ToolCatalogItem) {
    const url = `${BASE_URL}${localePath(locale)}/tools/${tool.slug}`;
    return {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: `${tool.title} — BillMint`,
        url,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Any",
        description: tool.metaDescription,
        inLanguage: locale,
        isAccessibleForFree: true,
        keywords: tool.keywords,
        offers: {
            "@type": "Offer",
            price: "0",
            priceCurrency: "INR",
        },
        publisher: {
            "@type": "Organization",
            name: "BillMint",
            url: BASE_URL,
        },
    };
}

/** BreadcrumbList JSON-LD for rich SERP breadcrumbs. */
export function buildBreadcrumbJsonLd(
    items: { name: string; url: string }[]
) {
    return {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: items.map((item, idx) => ({
            "@type": "ListItem",
            position: idx + 1,
            name: item.name,
            item: item.url,
        })),
    };
}

/** ItemList JSON-LD for the `/tools` hub page. */
export function buildToolsItemListJsonLd(
    locale: string,
    tools: ToolCatalogItem[]
) {
    return {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: "BillMint Free GST, Billing & UPI Tools for India",
        itemListElement: tools.map((tool, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name: tool.title,
            url: `${BASE_URL}${localePath(locale)}/tools/${tool.slug}`,
        })),
    };
}

/** SoftwareApplication + Offer catalog JSON-LD for `/pricing`. */
export function buildPricingJsonLd(locale: string) {
    const url = `${BASE_URL}${localePath(locale)}/pricing`;
    return {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: "BillMint",
        url,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Any",
        offers: [
            {
                "@type": "Offer",
                name: "Free",
                price: "0",
                priceCurrency: "INR",
            },
            {
                "@type": "Offer",
                name: "Pro Monthly",
                price: "199",
                priceCurrency: "INR",
            },
            {
                "@type": "Offer",
                name: "Pro Yearly",
                price: "1499",
                priceCurrency: "INR",
            },
            {
                "@type": "Offer",
                name: "Agency / Studio Yearly",
                price: "3999",
                priceCurrency: "INR",
            },
            {
                "@type": "Offer",
                name: "Founding Lifetime (Capped)",
                price: "2499",
                priceCurrency: "INR",
            },
        ],
    };
}

/** FAQPage structured data, paired with the FAQ rendered on the page. */
export function buildFaqJsonLd(faqs: { q: string; a: string }[]) {
    return {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: faqs.map(({ q, a }) => ({
            "@type": "Question",
            name: q,
            acceptedAnswer: { "@type": "Answer", text: a },
        })),
    };
}
