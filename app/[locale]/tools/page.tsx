import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

// SEO
import { languageAlternates, ROOTKEYWORDS } from "@/lib/seo";
import { BASE_URL } from "@/lib/variables";

// Client UI
import ToolsHubClient from "./ToolsHubClient";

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

    return <ToolsHubClient locale={locale} />;
}
