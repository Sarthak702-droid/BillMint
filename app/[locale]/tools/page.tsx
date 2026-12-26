import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { buildPageMetadata, buildToolsItemListJsonLd } from "@/lib/seo";
import { TOOL_CATALOG } from "@/lib/tools/catalog";
import ToolsHubClient from "./ToolsHubClient";

export async function generateMetadata(props: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await props.params;
    return buildPageMetadata({
        locale,
        pathSuffix: "/tools",
        title: "12 Free GST, Billing, Rent Receipt & UPI Tools — BillMint",
        description:
            "Zero-login browser tools for Indian freelancers, businesses, and salaried taxpayers: GST Invoice, Bill of Supply, Quotation, Proforma, Delivery Challan, Rent Receipt (HRA), Freelance Receipt, TDS, GST Late Fee, GST Calculator, SAC/HSN Finder, and UPI QR Generator.",
        keywords: [
            "free gst tools india",
            "free invoice generator india",
            "rent receipt generator hra",
            "tds calculator india",
            "sac code finder",
            "upi qr code generator",
        ],
    });
}

export default async function ToolsHubPage(props: {
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await props.params;
    setRequestLocale(locale);
    const itemListJsonLd = buildToolsItemListJsonLd(locale, TOOL_CATALOG);

    return (
        <>
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify(itemListJsonLd).replace(/</g, "\\u003c"),
                }}
            />
            <ToolsHubClient locale={locale} />
        </>
    );
}
