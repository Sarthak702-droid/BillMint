import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import PricingClient from "./PricingClient";
import { languageAlternates, ROOTKEYWORDS } from "@/lib/seo";
import { BASE_URL } from "@/lib/variables";

export async function generateMetadata(props: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await props.params;

    const title = "Pricing — BillMint GST & UPI Invoice Generator";
    const description =
        "Free forever for unlimited GST & Non-GST PDF invoices with dynamic UPI QR codes. Upgrade to Pro for Cloud Sync, Auto Reminders, and Monthly CA Packs.";

    const languages = Object.fromEntries(
        Object.entries(languageAlternates()).map(([lang, path]) => [
            lang,
            `${path}/pricing`,
        ])
    );

    return {
        metadataBase: new URL(BASE_URL),
        title,
        description,
        keywords: ROOTKEYWORDS,
        robots: { index: true, follow: true },
        alternates: { canonical: `/${locale}/pricing`, languages },
        openGraph: {
            type: "website",
            siteName: "BillMint",
            title,
            description,
            url: `/${locale}/pricing`,
            locale,
        },
        twitter: { card: "summary_large_image", title, description },
    };
}

export default async function PricingPage(props: {
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await props.params;
    setRequestLocale(locale);
    return <PricingClient />;
}
