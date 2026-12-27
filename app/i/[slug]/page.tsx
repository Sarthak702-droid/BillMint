import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import LiveInvoiceClient from "@/app/i/[slug]/LiveInvoiceClient";
import { formatINR, formatNumberWithCommas } from "@/lib/helpers";
import { isValidPaymentLinkSlug } from "@/lib/paymentLink";
import { getPublicPaymentLinkBySlug } from "@/lib/server/paymentLinkStore";

export const dynamic = "force-dynamic";

function formatShortMoney(amount: number, currency: string): string {
    const code = (currency || "INR").toUpperCase();
    if (code === "INR") return formatINR(amount);
    return `${code} ${formatNumberWithCommas(amount)}`;
}

export async function generateMetadata({
    params,
}: {
    params: Promise<{ slug: string }>;
}): Promise<Metadata> {
    const { slug } = await params;
    if (!isValidPaymentLinkSlug(slug)) {
        return {
            title: "Invoice Not Found — BillMint",
            robots: { index: false, follow: false },
        };
    }

    const payload = await getPublicPaymentLinkBySlug(slug);
    if (!payload) {
        return {
            title: "Invoice Link Unavailable — BillMint",
            robots: { index: false, follow: false },
        };
    }

    const seller = payload.invoiceSnapshot?.sender?.name?.trim() || "BillMint";
    const amountStr = formatShortMoney(
        payload.paymentStatus === "paid" ? payload.totalAmount : payload.balanceDue,
        payload.currency
    );
    const statusWord = payload.paymentStatus === "paid" ? "Paid" : "Due";

    return {
        title: `Invoice ${payload.invoiceNumber} · ${amountStr} (${statusWord}) — ${seller}`,
        description: `View invoice ${payload.invoiceNumber} from ${seller} and pay directly via GPay, PhonePe, Paytm, or UPI.`,
        robots: { index: false, follow: false, nocache: true },
        openGraph: {
            title: `Invoice ${payload.invoiceNumber} · ${amountStr} (${statusWord})`,
            description: `From ${seller}. Open to view the full invoice, download PDF, or pay via 1-tap UPI.`,
            type: "website",
        },
    };
}

export default async function PublicInvoiceLinkPage({
    params,
}: {
    params: Promise<{ slug: string }>;
}) {
    const { slug } = await params;
    if (!isValidPaymentLinkSlug(slug)) {
        notFound();
    }

    const payload = await getPublicPaymentLinkBySlug(slug);
    if (!payload) {
        return (
            <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-16">
                <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
                    <h1 className="text-xl font-bold text-slate-900">
                        Invoice link unavailable
                    </h1>
                    <p className="mt-2 text-sm text-slate-600">
                        This payment link may have been revoked by the sender or does
                        not exist. Please request a fresh link from the business.
                    </p>
                    <Link
                        href="/"
                        className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800"
                    >
                        Create Free GST Invoice on BillMint
                    </Link>
                </div>
            </main>
        );
    }

    return <LiveInvoiceClient payload={payload} />;
}
