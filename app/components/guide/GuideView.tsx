import {
    ArrowLeft,
    ArrowRight,
    ArrowUpRight,
    FileText,
    Lock,
    QrCode,
    ShieldCheck,
} from "lucide-react";

import GuideWalkthrough, {
    type GuideStepItem,
} from "@/app/components/guide/GuideWalkthrough";
import { Link } from "@/i18n/navigation";

export type GuideFeatureItem = {
    title: string;
    body: string;
};

export type GuideLandingData = {
    h1: string;
    intro: string;
    guideH1?: string;
    guideIntro?: string;
    featuresHeading: string;
    features: Record<string, GuideFeatureItem>;
    howHeading: string;
    how: Record<string, GuideStepItem>;
};

const SECTIONS = [
    { id: "workflow", index: "01", label: "3-Step Workflow" },
    { id: "gst-rules", index: "02", label: "Tax & GST Rules" },
    { id: "capabilities", index: "03", label: "Core Capabilities" },
    { id: "privacy", index: "04", label: "Privacy & Pro" },
] as const;

const FEATURE_LINKS = [
    { href: "/", label: "Open Invoice Builder" },
    { href: "/tools/upi-qr-generator", label: "Try Standalone UPI QR" },
    { href: "/invoices", label: "Open Invoice Tracker" },
] as const;

export default function GuideView({
    landing,
}: {
    landing: GuideLandingData;
}) {
    const howSteps = Object.values(landing.how);
    const features = Object.values(landing.features);

    return (
        <div className="bg-background">
            <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 sm:py-14 lg:py-16">
                {/* Back navigation matching Pricing & Tools */}
                <Link
                    href="/"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                    <ArrowLeft className="h-4 w-4" />
                    Back to Invoice Builder
                </Link>

                <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-12">
                    {/* Sticky editorial index rail on desktop */}
                    <aside className="hidden lg:block">
                        <div className="sticky top-24 space-y-6">
                            <nav aria-label="Guide sections">
                                <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                                    On this page
                                </p>
                                <ol className="mt-3 space-y-1 border-s border-border">
                                    {SECTIONS.map((sec) => (
                                        <li key={sec.id}>
                                            <a
                                                href={`#${sec.id}`}
                                                className="-ms-px flex items-center gap-2.5 border-s border-transparent py-1.5 ps-3 text-sm text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
                                            >
                                                <span className="font-mono text-[11px] tabular-nums text-muted-foreground/75">
                                                    {sec.index}
                                                </span>
                                                <span>{sec.label}</span>
                                            </a>
                                        </li>
                                    ))}
                                </ol>
                            </nav>

                            <div className="rounded-xl border border-border bg-card p-4">
                                <p className="text-xs font-semibold text-foreground">
                                    No account needed
                                </p>
                                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                    Start drafting a GST Tax Invoice or Bill of
                                    Supply immediately.
                                </p>
                                <Link
                                    href="/"
                                    className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                                >
                                    Open Builder
                                    <ArrowRight className="h-3.5 w-3.5" />
                                </Link>
                            </div>
                        </div>
                    </aside>

                    {/* Unified main column: hero + sections share exact left alignment */}
                    <div className="min-w-0">
                        {/* Hero */}
                        <header className="border-b border-border pb-10">
                            <p className="font-mono text-[11px] font-medium uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
                                Product Guide · India GST &amp; UPI
                            </p>
                            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                                {landing.guideH1 ?? landing.h1}
                            </h1>
                            <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                                {landing.guideIntro ?? landing.intro}
                            </p>

                            <div className="mt-7 flex flex-wrap items-center gap-3">
                                <Link
                                    href="/"
                                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                                >
                                    Create Free Invoice
                                    <ArrowRight className="h-4 w-4" />
                                </Link>
                                <Link
                                    href="/tools/gst-calculator"
                                    className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                                >
                                    GST Calculator
                                </Link>
                                <Link
                                    href="/pricing"
                                    className="inline-flex h-10 items-center px-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                                >
                                    View Pricing
                                </Link>
                            </div>

                            {/* Compact grounded spec bar */}
                            <dl className="mt-8 grid grid-cols-1 gap-4 border-t border-border pt-6 sm:grid-cols-3 sm:gap-6">
                                <div>
                                    <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                        <FileText className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                        A4 PDF Layouts
                                    </dt>
                                    <dd className="mt-1 text-sm font-semibold text-foreground">
                                        13 crisp templates
                                    </dd>
                                </div>
                                <div>
                                    <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                        <QrCode className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                        NPCI UPI Standard
                                    </dt>
                                    <dd className="mt-1 text-sm font-semibold text-foreground">
                                        GPay · PhonePe · Paytm
                                    </dd>
                                </div>
                                <div>
                                    <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                        <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                        Local-First Storage
                                    </dt>
                                    <dd className="mt-1 text-sm font-semibold text-foreground">
                                        AES-256 · Zero OTP
                                    </dd>
                                </div>
                            </dl>

                            {/* Mobile jump links */}
                            <nav
                                aria-label="Jump to section"
                                className="mt-6 flex flex-wrap gap-2 lg:hidden"
                            >
                                {SECTIONS.map((sec) => (
                                    <a
                                        key={sec.id}
                                        href={`#${sec.id}`}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                                    >
                                        <span className="font-mono text-[10px] text-muted-foreground/75">
                                            {sec.index}
                                        </span>
                                        {sec.label}
                                    </a>
                                ))}
                            </nav>
                        </header>

                        {/* 01 · Interactive 3-Step Workflow */}
                        <section
                            id="workflow"
                            className="scroll-mt-24 border-b border-border py-12"
                        >
                            <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
                                <div>
                                    <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                                        01 · Workflow
                                    </p>
                                    <h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                                        {landing.howHeading}
                                    </h2>
                                </div>
                                <span className="text-xs text-muted-foreground">
                                    Select a step to preview how it works
                                </span>
                            </div>

                            <GuideWalkthrough steps={howSteps} />
                        </section>

                        {/* 02 · Tax Invoice vs Bill of Supply + GST Split Rules */}
                        <section
                            id="gst-rules"
                            className="scroll-mt-24 border-b border-border py-12"
                        >
                            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                                02 · Indian Compliance
                            </p>
                            <h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                                Tax Invoice vs. Bill of Supply
                            </h2>
                            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                                Switch document modes anytime at the top of the
                                builder. BillMint automatically adjusts GST
                                fields, tax columns, and CSV headers.
                            </p>

                            <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-card">
                                <table className="w-full min-w-[540px] text-start text-sm">
                                    <thead className="border-b border-border bg-muted/40 text-xs font-semibold text-foreground">
                                        <tr>
                                            <th className="px-4 py-3 text-start font-medium text-muted-foreground">
                                                Attribute
                                            </th>
                                            <th className="px-4 py-3 text-start">
                                                <span className="inline-flex items-center gap-1.5">
                                                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                                                    Tax Invoice (GST)
                                                </span>
                                            </th>
                                            <th className="px-4 py-3 text-start">
                                                <span className="inline-flex items-center gap-1.5">
                                                    <span className="h-2 w-2 rounded-full bg-slate-400" />
                                                    Bill of Supply (Non-GST)
                                                </span>
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border text-xs sm:text-sm">
                                        <tr>
                                            <td className="px-4 py-3 font-medium text-foreground">
                                                Who should use it
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground">
                                                GST-registered businesses &amp;
                                                agencies charging GST
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground">
                                                Unregistered freelancers,
                                                Composition scheme, or exempt
                                                services
                                            </td>
                                        </tr>
                                        <tr>
                                            <td className="px-4 py-3 font-medium text-foreground">
                                                Tax breakdown
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground">
                                                Automatic{" "}
                                                <span className="font-mono text-xs text-foreground">
                                                    CGST + SGST
                                                </span>{" "}
                                                or{" "}
                                                <span className="font-mono text-xs text-foreground">
                                                    IGST
                                                </span>{" "}
                                                per item
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground">
                                                None — GST columns stay hidden
                                                on the PDF
                                            </td>
                                        </tr>
                                        <tr>
                                            <td className="px-4 py-3 font-medium text-foreground">
                                                Compliance fields
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground">
                                                GSTIN format validation, state
                                                code, HSN/SAC, Place of Supply,
                                                Reverse Charge
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground">
                                                Seller &amp; client details,
                                                itemized rates, subtotal &amp;
                                                grand total
                                            </td>
                                        </tr>
                                        <tr>
                                            <td className="px-4 py-3 font-medium text-foreground">
                                                UPI QR &amp; exports
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground">
                                                Dynamic UPI QR + GSTR-ready CSV
                                                export
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground">
                                                Dynamic UPI QR + clean revenue
                                                CSV export
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>

                            {/* State-code & CGST/SGST vs IGST formula callout */}
                            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div className="rounded-xl border border-border bg-card p-4">
                                    <p className="font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                        Seller State === Place of Supply
                                    </p>
                                    <p className="mt-1 text-sm font-semibold text-foreground">
                                        Intra-state → CGST + SGST (50% / 50%)
                                    </p>
                                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                        Example: An 18% service billed within
                                        Maharashtra (27) splits into 9% CGST +
                                        9% SGST.
                                    </p>
                                </div>
                                <div className="rounded-xl border border-border bg-card p-4">
                                    <p className="font-mono text-[11px] font-medium text-muted-foreground">
                                        Seller State ≠ Place of Supply
                                    </p>
                                    <p className="mt-1 text-sm font-semibold text-foreground">
                                        Inter-state → IGST (100%)
                                    </p>
                                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                        Example: Maharashtra (27) billing
                                        Karnataka (29) applies a single 18%
                                        IGST line.
                                    </p>
                                </div>
                            </div>

                            <div className="mt-4 flex flex-wrap items-center gap-4 text-xs font-medium">
                                <Link
                                    href="/tools/gst-calculator"
                                    className="inline-flex items-center gap-1 text-emerald-700 hover:underline dark:text-emerald-400"
                                >
                                    Test splits in the GST Calculator
                                    <ArrowUpRight className="h-3.5 w-3.5" />
                                </Link>
                                <Link
                                    href="/tools/sac-code-finder"
                                    className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline"
                                >
                                    Look up HSN / SAC codes
                                    <ArrowUpRight className="h-3.5 w-3.5" />
                                </Link>
                            </div>
                        </section>

                        {/* 03 · Core Capabilities (editorial hairline list) */}
                        <section
                            id="capabilities"
                            className="scroll-mt-24 border-b border-border py-12"
                        >
                            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                                03 · Capabilities
                            </p>
                            <h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                                {landing.featuresHeading}
                            </h2>

                            <div className="mt-6 divide-y divide-border border-y border-border">
                                {features.map((feature, index) => {
                                    const link =
                                        FEATURE_LINKS[index] ??
                                        FEATURE_LINKS[0];
                                    return (
                                        <div
                                            key={feature.title}
                                            className="grid grid-cols-1 gap-3 py-6 sm:grid-cols-[44px_minmax(0,1fr)_auto] sm:items-start sm:gap-6"
                                        >
                                            <span className="font-mono text-xs tabular-nums text-muted-foreground">
                                                0{index + 1}
                                            </span>
                                            <div>
                                                <h3 className="text-base font-semibold tracking-tight text-foreground">
                                                    {feature.title}
                                                </h3>
                                                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                                                    {feature.body}
                                                </p>
                                            </div>
                                            <Link
                                                href={link.href}
                                                className="inline-flex shrink-0 items-center gap-1 self-start text-xs font-medium text-emerald-700 transition-colors hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300 sm:mt-0.5"
                                            >
                                                {link.label}
                                                <ArrowUpRight className="h-3.5 w-3.5" />
                                            </Link>
                                        </div>
                                    );
                                })}
                            </div>
                        </section>

                        {/* 04 · Privacy & Optional Pro */}
                        <section
                            id="privacy"
                            className="scroll-mt-24 pt-12"
                        >
                            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                                04 · Architecture &amp; Plans
                            </p>
                            <h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                                Local-first by default. Upgrade only if you
                                want sync.
                            </h2>

                            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div className="rounded-xl border border-border bg-card p-5">
                                    <div className="flex items-center gap-2">
                                        <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                        <h3 className="text-sm font-semibold text-foreground">
                                            Free Forever (Browser-Only)
                                        </h3>
                                    </div>
                                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                                        Drafts, business profiles, and client
                                        books stay AES-256 encrypted on your
                                        device. Unlimited A4 PDFs, UPI QRs,
                                        WhatsApp share, and CSV/JSON exports
                                        with no OTP or sign-up.
                                    </p>
                                </div>

                                <div className="rounded-xl border border-border bg-card p-5">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="text-sm font-semibold text-foreground">
                                            BillMint Pro (Optional)
                                        </h3>
                                        <Link
                                            href="/pricing"
                                            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                                        >
                                            Compare plans
                                            <ArrowRight className="h-3 w-3" />
                                        </Link>
                                    </div>
                                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                                        Sign in only when you want Cloud Sync
                                        across devices, automated payment
                                        reminders, and one-click Monthly CA
                                        Packs for your accountant.
                                    </p>
                                </div>
                            </div>

                            {/* Grounded bottom CTA */}
                            <div className="mt-10 flex flex-col items-start justify-between gap-4 rounded-xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:p-6">
                                <div>
                                    <h3 className="text-base font-semibold text-foreground">
                                        Ready to send your next invoice?
                                    </h3>
                                    <p className="mt-1 text-sm text-muted-foreground">
                                        No account or OTP required to generate
                                        your first PDF.
                                    </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2.5">
                                    <Link
                                        href="/tools"
                                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                                    >
                                        Free Tools
                                    </Link>
                                    <Link
                                        href="/"
                                        className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                                    >
                                        Open Invoice Builder
                                        <ArrowRight className="h-4 w-4" />
                                    </Link>
                                </div>
                            </div>
                        </section>
                    </div>
                </div>
            </div>
        </div>
    );
}
