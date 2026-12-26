import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

import { Link } from "@/i18n/navigation";
import { getGrievanceContact, REFUND_POLICY_LAST_UPDATED } from "@/lib/legal";

export async function generateMetadata(props: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await props.params;
    return buildPageMetadata({
        locale,
        pathSuffix: "/refund-policy",
        title: "Cancellation & Refund Policy — BillMint",
        description: "Clear cancellation and refund policy for BillMint Pro, Agency, and Founding Lifetime plans billed via Razorpay.",
    });
}

export default function RefundPolicyPage() {
    const grievance = getGrievanceContact();

    return (
        <main className="min-h-[calc(100dvh-8rem)] bg-background py-10 md:py-14">
            <div className="container max-w-3xl space-y-8 text-sm leading-relaxed text-muted-foreground">
                <header className="space-y-2 border-b border-border pb-6">
                    <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                        Cancellation &amp; Refund Policy
                    </h1>
                    <p>
                        Last updated {REFUND_POLICY_LAST_UPDATED} · Entity:{" "}
                        <strong className="text-foreground">{grievance.entityName}</strong>
                    </p>
                </header>

                <section className="space-y-2">
                    <h2 className="text-lg font-semibold text-foreground">
                        1. Free Tier
                    </h2>
                    <p>
                        BillMint&apos;s local-first GST invoice builder is free forever
                        with no card required and no recurring charges.
                    </p>
                </section>

                <section className="space-y-2">
                    <h2 className="text-lg font-semibold text-foreground">
                        2. Subscription Cancellation
                    </h2>
                    <ul className="list-disc space-y-1.5 pl-5">
                        <li>
                            Workspace Admins can cancel a paid plan directly inside the{" "}
                            <Link
                                href="/admin"
                                className="font-medium text-foreground underline underline-offset-2"
                            >
                                Admin Console
                            </Link>{" "}
                            or Pro modal anytime.
                        </li>
                        <li>
                            <strong>End-of-period cancellation:</strong> You keep full
                            paid access until your current billing period ends, after
                            which no further charge is made. You can resume anytime before
                            expiry.
                        </li>
                        <li>
                            <strong>Immediate cancellation:</strong> Revokes paid access
                            immediately. Invoices stored locally on your device remain
                            accessible on the Free plan.
                        </li>
                    </ul>
                </section>

                <section className="space-y-2">
                    <h2 className="text-lg font-semibold text-foreground">
                        3. Refund Eligibility &amp; Timelines
                    </h2>
                    <ul className="list-disc space-y-1.5 pl-5">
                        <li>
                            <strong>Duplicate or failed payments:</strong> If money was
                            debited via Razorpay for a duplicate transaction or failed
                            order fulfillment, we initiate a full refund within{" "}
                            <strong>2 business days</strong>. Funds reflect in your
                            original payment method within{" "}
                            <strong>5–7 business days</strong> depending on your bank/UPI
                            provider.
                        </li>
                        <li>
                            <strong>First-time Pro / Agency purchases:</strong> You may
                            request a refund within <strong>7 days</strong> of your first
                            paid purchase if the product does not meet your needs.
                        </li>
                        <li>
                            <strong>Renewals &amp; Founding Lifetime plans:</strong>{" "}
                            Partial-period refunds are generally not issued after 7 days
                            of activation, except for duplicate billing or unresolved
                            critical service defects.
                        </li>
                    </ul>
                </section>

                <section className="space-y-2">
                    <h2 className="text-lg font-semibold text-foreground">
                        4. How to Request a Refund
                    </h2>
                    <p>
                        Email{" "}
                        <a
                            href={`mailto:${grievance.email}`}
                            className="font-medium text-foreground underline underline-offset-2"
                        >
                            {grievance.email}
                        </a>{" "}
                        with your registered Google email, Razorpay Order/Payment ID, or
                        BillMint receipt number. Refunds are processed back to the
                        original payment source only.
                    </p>
                </section>
            </div>
        </main>
    );
}
