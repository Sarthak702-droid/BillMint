import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";
import { ShieldCheck } from "lucide-react";

import DataPrivacyLoader from "@/app/components/modals/account/DataPrivacyLoader";
import { Link } from "@/i18n/navigation";
import {
    DATA_INVENTORY,
    DATA_PROCESSORS,
    getGrievanceContact,
    PRIVACY_LAST_UPDATED,
    PRIVACY_NOTICE_VERSION,
} from "@/lib/legal";

export async function generateMetadata(props: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await props.params;
    return buildPageMetadata({
        locale,
        pathSuffix: "/privacy",
        title: "Privacy Notice (DPDP Rules, 2025) — BillMint",
        description: "Standalone, plain-language Privacy Notice explaining what personal data BillMint collects, why, local AES-256 storage, processors, retention, and Grievance Officer contact.",
    });
}

export default function PrivacyPage() {
    const grievance = getGrievanceContact();

    return (
        <main className="min-h-[calc(100dvh-8rem)] bg-background py-10 md:py-14">
            <div className="container max-w-4xl space-y-10">
                <header className="space-y-3 border-b border-border pb-6">
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Standalone DPDP Rules, 2025 Privacy Notice
                    </div>
                    <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                        Privacy Notice
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Version <strong>{PRIVACY_NOTICE_VERSION}</strong> · Last updated{" "}
                        {PRIVACY_LAST_UPDATED} · Entity:{" "}
                        <strong className="text-foreground">{grievance.entityName}</strong>
                    </p>
                    <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
                        This notice is separate from our{" "}
                        <Link
                            href="/terms"
                            className="font-medium text-foreground underline underline-offset-2"
                        >
                            Terms of Service
                        </Link>
                        . It explains in plain language what personal data BillMint
                        collects, why we collect it, where it is stored, and how you can
                        export or permanently delete it under India&apos;s Digital Personal
                        Data Protection Act, 2023 and DPDP Rules, 2025.
                    </p>
                </header>

                {/* Key highlight: Zero-login Free tier */}
                <section className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-5 dark:border-emerald-900/70 dark:bg-emerald-950/30">
                    <h2 className="text-base font-semibold text-foreground">
                        1. Free Tier Advantage — Local-First, Zero Server Storage
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        When you use BillMint&apos;s Free invoice builder without signing
                        in, your invoices, business profiles, client address book, logos,
                        and UPI details stay exclusively inside your browser&apos;s
                        IndexedDB encrypted with a non-extractable{" "}
                        <strong>AES-256-GCM</strong> key. BillMint servers do not store
                        your Free-tier drafts or client contact books.
                    </p>
                </section>

                {/* Rule 3: What, Why, Storage, Retention */}
                <section className="space-y-3">
                    <h2 className="text-xl font-semibold text-foreground">
                        2. What Data We Collect, Why &amp; Retention
                    </h2>
                    <p className="text-sm text-muted-foreground">
                        Server-side personal data is processed only when you opt into
                        Google Sign-In, the early-access waitlist, Pro/Agency Cloud Sync,
                        automated reminders, or Razorpay billing:
                    </p>
                    <div className="overflow-x-auto rounded-lg border border-border">
                        <table className="w-full min-w-[640px] text-left text-xs">
                            <thead className="bg-muted/60 text-foreground">
                                <tr>
                                    <th className="px-4 py-3 font-semibold">Category</th>
                                    <th className="px-4 py-3 font-semibold">Data Collected</th>
                                    <th className="px-4 py-3 font-semibold">Purpose</th>
                                    <th className="px-4 py-3 font-semibold">Storage</th>
                                    <th className="px-4 py-3 font-semibold">Retention</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border text-muted-foreground">
                                {DATA_INVENTORY.map((row) => (
                                    <tr key={row.category}>
                                        <td className="px-4 py-3 font-medium text-foreground">
                                            {row.category}
                                        </td>
                                        <td className="px-4 py-3">{row.fields}</td>
                                        <td className="px-4 py-3">{row.purpose}</td>
                                        <td className="px-4 py-3">{row.storage}</td>
                                        <td className="px-4 py-3">{row.retention}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>

                {/* Consent & Withdrawal */}
                <section className="space-y-2 text-sm leading-relaxed text-muted-foreground">
                    <h2 className="text-xl font-semibold text-foreground">
                        3. Consent &amp; How to Withdraw (Rule 3)
                    </h2>
                    <ul className="list-disc space-y-1.5 pl-5">
                        <li>
                            We never use pre-ticked checkboxes. Sign-in, waitlist updates,
                            and automated payment reminders each collect separate,
                            explicit opt-in consent.
                        </li>
                        <li>
                            We record verifiable, append-only consent proof (notice
                            version, purpose, timestamp, and salted SHA-256 IP/email
                            hashes — never raw IPs) in <code>consent_logs</code>.
                        </li>
                        <li>
                            You may withdraw consent anytime by toggling off reminders,
                            deleting your account below, or emailing{" "}
                            <a
                                href={`mailto:${grievance.email}`}
                                className="font-medium text-foreground underline underline-offset-2"
                            >
                                {grievance.email}
                            </a>
                            .
                        </li>
                    </ul>
                </section>

                {/* Interactive Self-Serve Rights (Rule 11) */}
                <DataPrivacyLoader />

                {/* Security Safeguards & Breach Reporting */}
                <section className="space-y-2 text-sm leading-relaxed text-muted-foreground">
                    <h2 className="text-xl font-semibold text-foreground">
                        4. Security Safeguards &amp; Breach Notification (Rules 6, 7 &amp; 8)
                    </h2>
                    <ul className="list-disc space-y-1.5 pl-5">
                        <li>
                            All traffic uses HTTPS/TLS. Database tables enforce Row-Level
                            Security (RLS) with zero public/anon access; all backend reads
                            and writes use server-only credentials isolated from the
                            browser.
                        </li>
                        <li>
                            Sensitive brand fields (bank account, UPI ID, IFSC, contact
                            email/phone) support application-layer AES-256-GCM encryption
                            in addition to database encryption at rest.
                        </li>
                        <li>
                            Security and RBAC access logs (<code>saas_audit_logs</code>)
                            are append-only and retained for at least{" "}
                            <strong>12 months</strong> (exceeding CERT-In&apos;s 180-day
                            requirement) with PII scrubbed from metadata.
                        </li>
                        <li>
                            In the event of a personal data breach, we will notify the
                            Data Protection Board of India and affected users without
                            delay, with a detailed report within{" "}
                            <strong>72 hours</strong> (DPDP Rule 7), and report listed
                            cyber incidents to CERT-In within <strong>6 hours</strong>.
                        </li>
                    </ul>
                </section>

                {/* Data Processors */}
                <section className="space-y-3">
                    <h2 className="text-xl font-semibold text-foreground">
                        5. Data Processors (Sub-processors)
                    </h2>
                    <p className="text-sm text-muted-foreground">
                        BillMint acts as the Data Fiduciary for your account data and uses
                        the following vetted Data Processors under contractual safeguards:
                    </p>
                    <div className="overflow-x-auto rounded-lg border border-border">
                        <table className="w-full min-w-[600px] text-left text-xs">
                            <thead className="bg-muted/60 text-foreground">
                                <tr>
                                    <th className="px-4 py-3 font-semibold">Processor</th>
                                    <th className="px-4 py-3 font-semibold">Role</th>
                                    <th className="px-4 py-3 font-semibold">Data Shared</th>
                                    <th className="px-4 py-3 font-semibold">Region</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border text-muted-foreground">
                                {DATA_PROCESSORS.map((p) => (
                                    <tr key={p.vendor}>
                                        <td className="px-4 py-3 font-medium text-foreground">
                                            {p.vendor}
                                        </td>
                                        <td className="px-4 py-3">{p.role}</td>
                                        <td className="px-4 py-3">{p.dataShared}</td>
                                        <td className="px-4 py-3">{p.region}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>

                {/* Rule 9: Grievance Officer */}
                <section className="rounded-lg border border-border bg-card p-6 text-sm">
                    <h2 className="text-lg font-semibold text-foreground">
                        6. Grievance Contact Person (DPDP Rule 9)
                    </h2>
                    <dl className="mt-3 grid gap-2 text-muted-foreground sm:grid-cols-2">
                        <div>
                            <dt className="text-xs uppercase tracking-wider">Officer</dt>
                            <dd className="font-medium text-foreground">
                                {grievance.officerName}
                            </dd>
                        </div>
                        <div>
                            <dt className="text-xs uppercase tracking-wider">Email</dt>
                            <dd>
                                <a
                                    href={`mailto:${grievance.email}`}
                                    className="font-medium text-emerald-700 underline underline-offset-2 dark:text-emerald-400"
                                >
                                    {grievance.email}
                                </a>
                            </dd>
                        </div>
                        <div className="sm:col-span-2">
                            <dt className="text-xs uppercase tracking-wider">Address</dt>
                            <dd className="text-foreground">{grievance.address}</dd>
                        </div>
                        <div className="sm:col-span-2">
                            <dt className="text-xs uppercase tracking-wider">
                                Response Timeline
                            </dt>
                            <dd>{grievance.responseSla}</dd>
                        </div>
                    </dl>
                    <p className="mt-4 text-xs text-muted-foreground">
                        If your concern remains unresolved after contacting our Grievance
                        Officer, you may escalate to the Data Protection Board of India.
                        See also our{" "}
                        <Link
                            href="/contact"
                            className="underline underline-offset-2 hover:text-foreground"
                        >
                            Contact page
                        </Link>
                        ,{" "}
                        <Link
                            href="/terms"
                            className="underline underline-offset-2 hover:text-foreground"
                        >
                            Terms of Service
                        </Link>
                        , and{" "}
                        <Link
                            href="/refund-policy"
                            className="underline underline-offset-2 hover:text-foreground"
                        >
                            Refund Policy
                        </Link>
                        .
                    </p>
                </section>
            </div>
        </main>
    );
}
