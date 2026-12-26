import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

import { Link } from "@/i18n/navigation";
import { getGrievanceContact, TERMS_LAST_UPDATED } from "@/lib/legal";

export async function generateMetadata(props: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await props.params;
    return buildPageMetadata({
        locale,
        pathSuffix: "/terms",
        title: "Terms of Service — BillMint",
        description: "Terms governing the use of BillMint free local-first GST invoicing tools and optional Pro and Agency cloud plans.",
    });
}

export default function TermsPage() {
    const grievance = getGrievanceContact();

    return (
        <main className="min-h-[calc(100dvh-8rem)] bg-background py-10 md:py-14">
            <div className="container max-w-3xl space-y-8 text-sm leading-relaxed text-muted-foreground">
                <header className="space-y-2 border-b border-border pb-6">
                    <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                        Terms of Service
                    </h1>
                    <p>
                        Last updated {TERMS_LAST_UPDATED} · Operated by{" "}
                        <strong className="text-foreground">{grievance.entityName}</strong>
                    </p>
                </header>

                <section className="space-y-2">
                    <h2 className="text-lg font-semibold text-foreground">
                        1. Service Description
                    </h2>
                    <p>
                        BillMint provides a free, browser-based GST Tax Invoice, Bill of
                        Supply, and UPI QR generator along with optional paid tiers (Pro
                        and Agency) offering Cloud Sync, recurring invoices, automated
                        payment reminders, multi-brand profiles, and team seat management.
                    </p>
                </section>

                <section className="space-y-2">
                    <h2 className="text-lg font-semibold text-foreground">
                        2. Privacy Notice
                    </h2>
                    <p>
                        Our collection and processing of personal data are governed by our
                        standalone{" "}
                        <Link
                            href="/privacy"
                            className="font-medium text-foreground underline underline-offset-2"
                        >
                            Privacy Notice
                        </Link>
                        , published separately in accordance with DPDP Rules, 2025.
                    </p>
                </section>

                <section className="space-y-2">
                    <h2 className="text-lg font-semibold text-foreground">
                        3. User Responsibilities &amp; Client Data Authority
                    </h2>
                    <ul className="list-disc space-y-1.5 pl-5">
                        <li>
                            You are responsible for verifying GSTINs, HSN/SAC codes, CGST /
                            SGST / IGST rates, and tax calculations on every invoice before
                            issuing it to a client or filing returns. BillMint is a
                            software tool, not a chartered accountant or tax advisor.
                        </li>
                        <li>
                            When uploading client names, emails, or phone numbers to Cloud
                            Sync or enabling automated payment reminders, you represent
                            that you have lawful authority and required notices/consent to
                            contact those recipients.
                        </li>
                        <li>
                            Do not abuse APIs, attempt to bypass RBAC/plan entitlements, or
                            use BillMint for fraudulent invoicing or spam.
                        </li>
                    </ul>
                </section>

                <section className="space-y-2">
                    <h2 className="text-lg font-semibold text-foreground">
                        4. Subscriptions, Billing &amp; Grace Period
                    </h2>
                    <p>
                        Paid plans are billed in INR via Razorpay. Time-bound plans
                        include a 7-day read-only grace window after expiry so you can
                        view and export your records before downgrading to Free.
                        Cancellations and refunds are detailed in our{" "}
                        <Link
                            href="/refund-policy"
                            className="font-medium text-foreground underline underline-offset-2"
                        >
                            Cancellation &amp; Refund Policy
                        </Link>
                        .
                    </p>
                </section>

                <section className="space-y-2">
                    <h2 className="text-lg font-semibold text-foreground">
                        5. Intellectual Property &amp; Data Ownership
                    </h2>
                    <p>
                        You retain full ownership of all invoices, logos, signatures, and
                        client records you create or store in BillMint. BillMint retains
                        all rights to the application code, templates, and branding.
                    </p>
                </section>

                <section className="space-y-2">
                    <h2 className="text-lg font-semibold text-foreground">
                        6. Limitation of Liability &amp; Governing Law
                    </h2>
                    <p>
                        To the maximum extent permitted by applicable law, BillMint is
                        provided &ldquo;as is&rdquo; without warranties of uninterrupted
                        availability. Total liability for paid plans is limited to the
                        fees paid by you in the preceding 12 months. These terms are
                        governed by the laws of India.
                    </p>
                </section>

                <section className="space-y-2">
                    <h2 className="text-lg font-semibold text-foreground">7. Contact</h2>
                    <p>
                        Questions regarding these terms may be sent to{" "}
                        <a
                            href={`mailto:${grievance.email}`}
                            className="font-medium text-foreground underline underline-offset-2"
                        >
                            {grievance.email}
                        </a>{" "}
                        or via our{" "}
                        <Link
                            href="/contact"
                            className="font-medium text-foreground underline underline-offset-2"
                        >
                            Contact page
                        </Link>
                        .
                    </p>
                </section>
            </div>
        </main>
    );
}
