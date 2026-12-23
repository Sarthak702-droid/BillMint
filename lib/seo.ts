import { BASE_URL, DEFAULT_LOCALE, LOCALES } from "@/lib/variables";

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
export function languageAlternates(): Record<string, string> {
    const languages: Record<string, string> = {};
    for (const { code } of LOCALES) {
        languages[code] = localePath(code);
    }
    languages["x-default"] = localePath(DEFAULT_LOCALE);
    return languages;
}

/**
 * Structured data for BillMint.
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
