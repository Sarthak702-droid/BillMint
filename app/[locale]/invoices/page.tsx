import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import InvoicesTrackerClient from "./InvoicesTrackerClient";
import { languageAlternates, ROOTKEYWORDS } from "@/lib/seo";
import { BASE_URL } from "@/lib/variables";

export async function generateMetadata(props: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await props.params;
    const title = "Invoice Tracker (Paid / Unpaid / Overdue) — BillMint";
    const description =
        "Track Paid, Unpaid, Partial, and Overdue GST & UPI invoices locally with AES-256 encryption, outstanding balance summaries, and 1-click WhatsApp follow-ups.";

    const languages = Object.fromEntries(
        Object.entries(languageAlternates()).map(([lang, path]) => [
            lang,
            `${path}/invoices`,
        ])
    );

    return {
        metadataBase: new URL(BASE_URL),
        title,
        description,
        keywords: [
            ...ROOTKEYWORDS,
            "invoice payment tracker india",
            "paid unpaid overdue invoice tracker",
        ],
        alternates: {
            canonical: `/${locale}/invoices`,
            languages,
        },
        openGraph: {
            title,
            description,
            url: `/${locale}/invoices`,
            type: "website",
        },
    };
}

export default async function InvoicesPage(props: {
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await props.params;
    setRequestLocale(locale);

    return <InvoicesTrackerClient />;
}
