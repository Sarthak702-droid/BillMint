import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import PricingClient from "./PricingClient";
import { buildPageMetadata, buildPricingJsonLd } from "@/lib/seo";

export async function generateMetadata(props: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await props.params;

    return buildPageMetadata({
        locale,
        pathSuffix: "/pricing",
        title: "Pricing — BillMint GST & UPI Invoice Generator",
        description:
            "Free forever for instant GST & Non-GST PDF invoices with UPI QR codes. Upgrade to Pro (₹1,499/yr or ₹199/mo via UPI AutoPay) for Watermark Removal, Monthly CA GST Pack, Cloud Sync, and Auto Reminders.",
    });
}

export default async function PricingPage(props: {
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await props.params;
    setRequestLocale(locale);
    const jsonLd = buildPricingJsonLd(locale);

    return (
        <>
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
                }}
            />
            <PricingClient />
        </>
    );
}
