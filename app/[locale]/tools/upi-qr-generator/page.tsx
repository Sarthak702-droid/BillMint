import type { Metadata } from "next";

// Client component
import UpiQrGeneratorClient from "./UpiQrGeneratorClient";
import { ToolJsonLd } from "@/app/components/tools/ToolShell";
import { getToolBySlug } from "@/lib/tools/catalog";

// SEO
import { languageAlternates, ROOTKEYWORDS } from "@/lib/seo";
import { BASE_URL } from "@/lib/variables";

export async function generateMetadata(props: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await props.params;
    const title = "Free UPI QR Code Generator (Download SVG) — BillMint";
    const description =
        "Create a scannable NPCI UPI payment QR code for GPay, PhonePe, Paytm, and BHIM. Optional fixed amount in ₹, instant SVG download, and upi://pay link copy.";

    const languages = Object.fromEntries(
        Object.entries(languageAlternates()).map(([lang, path]) => [
            lang,
            `${path}/tools/upi-qr-generator`,
        ])
    );

    return {
        metadataBase: new URL(BASE_URL),
        title,
        description,
        keywords: [
            ...ROOTKEYWORDS,
            "upi qr code generator",
            "upi qr svg download",
            "gpay phonepe paytm qr generator",
            "upi payment link generator",
        ],
        robots: { index: true, follow: true },
        alternates: {
            canonical: `/${locale}/tools/upi-qr-generator`,
            languages,
        },
        openGraph: {
            type: "website",
            siteName: "BillMint",
            title,
            description,
            url: `/${locale}/tools/upi-qr-generator`,
            locale,
        },
        twitter: { card: "summary_large_image", title, description },
    };
}

import { setRequestLocale } from "next-intl/server";

export default async function UpiQrGeneratorPage(props: {
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await props.params;
    setRequestLocale(locale);
    const tool = getToolBySlug("upi-qr-generator");
    return (
        <>
            {tool && <ToolJsonLd locale={locale} tool={tool} />}
            <UpiQrGeneratorClient locale={locale} />
        </>
    );
}
