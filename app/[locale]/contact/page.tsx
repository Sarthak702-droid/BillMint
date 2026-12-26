import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";
import { Mail, MapPin, ShieldCheck, UserCheck } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { getGrievanceContact } from "@/lib/legal";

export async function generateMetadata(props: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await props.params;
    return buildPageMetadata({
        locale,
        pathSuffix: "/contact",
        title: "Contact & Grievance Officer — BillMint",
        description: "Contact BillMint support or our designated Grievance Contact Person under DPDP Rules, 2025 Rule 9.",
    });
}

export default function ContactPage() {
    const grievance = getGrievanceContact();

    return (
        <main className="min-h-[calc(100dvh-8rem)] bg-background py-10 md:py-14">
            <div className="container max-w-3xl space-y-8">
                <header className="space-y-2 border-b border-border pb-6">
                    <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                        Contact &amp; Grievance Redressal
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Reach us for billing questions, Razorpay support, technical help,
                        or DPDP Rules, 2025 data privacy requests.
                    </p>
                </header>

                <section className="rounded-lg border border-border bg-card p-6 space-y-5">
                    <div className="flex items-center gap-2">
                        <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                        <h2 className="text-lg font-semibold text-foreground">
                            Grievance Contact Person (DPDP Rule 9)
                        </h2>
                    </div>

                    <div className="grid gap-4 text-sm sm:grid-cols-2">
                        <div className="flex items-start gap-2.5">
                            <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            <div>
                                <p className="text-xs uppercase tracking-wider text-muted-foreground">
                                    Designated Contact
                                </p>
                                <p className="font-medium text-foreground">
                                    {grievance.officerName}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    {grievance.entityName}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-start gap-2.5">
                            <Mail className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            <div>
                                <p className="text-xs uppercase tracking-wider text-muted-foreground">
                                    Privacy &amp; Support Email
                                </p>
                                <a
                                    href={`mailto:${grievance.email}`}
                                    className="font-medium text-emerald-700 underline underline-offset-2 dark:text-emerald-400"
                                >
                                    {grievance.email}
                                </a>
                            </div>
                        </div>

                        <div className="flex items-start gap-2.5 sm:col-span-2">
                            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            <div>
                                <p className="text-xs uppercase tracking-wider text-muted-foreground">
                                    Registered Address
                                </p>
                                <p className="text-foreground">{grievance.address}</p>
                            </div>
                        </div>
                    </div>

                    <p className="border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
                        {grievance.responseSla} For self-serve data export or permanent
                        account erasure, visit{" "}
                        <Link
                            href="/privacy#your-data"
                            className="font-medium text-emerald-700 underline underline-offset-2 dark:text-emerald-400"
                        >
                            Privacy Notice → Your Data Rights
                        </Link>
                        .
                    </p>
                </section>

                <section className="flex flex-wrap gap-4 text-sm">
                    <Link
                        href="/privacy"
                        className="font-medium text-foreground underline underline-offset-4 hover:text-emerald-700 dark:hover:text-emerald-400"
                    >
                        Privacy Notice
                    </Link>
                    <Link
                        href="/terms"
                        className="font-medium text-foreground underline underline-offset-4 hover:text-emerald-700 dark:hover:text-emerald-400"
                    >
                        Terms of Service
                    </Link>
                    <Link
                        href="/refund-policy"
                        className="font-medium text-foreground underline underline-offset-4 hover:text-emerald-700 dark:hover:text-emerald-400"
                    >
                        Cancellation &amp; Refund Policy
                    </Link>
                </section>
            </div>
        </main>
    );
}
