import { ArrowRight, QrCode, ShieldCheck, Zap } from "lucide-react";

import GuideView from "@/app/components/guide/GuideView";
import { getMessages } from "@/i18n/messages";
import { Link } from "@/i18n/navigation";
import { buildFaqJsonLd } from "@/lib/seo";

type Feature = { title: string; body: string };
type Faq = { q: string; a: string };

/*
 * The lists are objects keyed "1", "2", "3" rather than arrays: next-intl's
 * AbstractIntlMessages does not permit arrays in a message file, so a JSON
 * array here fails to typecheck the moment the messages are loaded.
 */
type Landing = {
    h1: string;
    intro: string;
    /** The guide's own heading and lede, so the two pages are not duplicates. */
    guideH1?: string;
    guideIntro?: string;
    featuresHeading: string;
    features: Record<string, Feature>;
    howHeading: string;
    how: Record<string, Feature>;
    faqHeading: string;
    faq: Record<string, Faq>;
};

/**
 * The page's indexable content.
 *
 * Before this, `app/[locale]/page.tsx` was twelve lines that rendered the
 * builder and nothing else: no prose at all, and its only `<h1>` was a form
 * label reading "Invoice". A crawler arriving at a free invoice generator
 * found no sentence explaining that that is what it was.
 *
 * A server component on purpose — this is the half of the page that must exist
 * in the HTML rather than after hydration, and it keeps the builder's client
 * bundle unchanged.
 *
 * It sits *below* the app shell. The shell is viewport-height and its panes
 * scroll internally, so nothing here competes with the builder or pushes it
 * around; you only meet it if you scroll past the tool.
 */
type Variant = "home" | "guide";

/**
 * `home` keeps the page rankable without burying the builder: the heading, the
 * intro and the FAQ, whose schema is the part that earns a rich result.
 * `guide` renders the dedicated interactive product guide at `/guide`.
 *
 * One component and one set of message keys serve both, so the two cannot
 * drift apart.
 */
export default async function LandingContent({
    locale,
    variant = "home",
}: {
    locale: string;
    variant?: Variant;
}) {
    const messages = await getMessages(locale);
    const landing = (messages as Record<string, unknown>)?.landing as
        | Landing
        | undefined;

    if (!landing) return null;

    if (variant === "guide") {
        return <GuideView landing={landing} />;
    }

    const faqs = Object.values(landing.faq);

    return (
        <section className="border-t border-border bg-background">
            <div className="container py-14 md:py-20">
                <div>
                    {/*
                     * The page's real h1. The builder's heading was demoted to
                     * a paragraph — see InvoiceForm — because an invoice
                     * template also renders headings inside the live preview,
                     * which meant the document had several competing h1s made
                     * of the user's own data.
                     */}
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground md:text-4xl">
                        {landing.h1}
                    </h1>
                    <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground md:text-lg">
                        {landing.intro}
                    </p>

                    <div className="mt-7 flex flex-wrap items-center gap-2.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground">
                            <Zap className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            No OTP or spam calls
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground">
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            AES-256 local-first privacy
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground">
                            <QrCode className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            Dynamic UPI QR inside PDF
                        </span>
                    </div>

                    <div className="mt-6 flex flex-wrap items-center gap-3">
                        <Link
                            href="/pricing"
                            className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                        >
                            View Pricing
                            <ArrowRight className="h-4 w-4" />
                        </Link>
                        <Link
                            href="/tools"
                            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                        >
                            Free GST Tools
                            <ArrowRight className="h-4 w-4 text-muted-foreground" />
                        </Link>
                        <Link
                            href="/guide"
                            className="inline-flex h-10 items-center px-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                        >
                            How BillMint works
                        </Link>
                    </div>
                </div>

                {/*
                 * The FAQ, and its schema, live on the homepage only. Emitting
                 * the same FAQPage from two URLs makes them compete for the
                 * same rich result rather than reinforcing each other.
                 */}
                <div className="mt-14 max-w-4xl border-t border-border pt-12">
                    <h2 className="text-xl font-semibold tracking-tight text-foreground">
                        {landing.faqHeading}
                    </h2>
                    <dl className="mt-6 divide-y divide-border border-y border-border">
                        {faqs.map((item, idx) => (
                            <div
                                key={item.q}
                                className="grid grid-cols-1 gap-2 py-5 sm:grid-cols-[36px_minmax(0,1fr)] sm:gap-4"
                            >
                                <span className="font-mono text-xs tabular-nums text-muted-foreground sm:pt-0.5">
                                    0{idx + 1}
                                </span>
                                <div>
                                    <dt className="text-base font-medium text-foreground">
                                        {item.q}
                                    </dt>
                                    <dd className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                                        {item.a}
                                    </dd>
                                </div>
                            </div>
                        ))}
                    </dl>
                </div>
            </div>

            {/*
             * FAQPage structured data, built from the same array that renders
             * above — so the markup and the schema can never disagree, which is
             * what Google's rich-results guidance actually requires.
             */}
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify(buildFaqJsonLd(faqs)).replace(
                        /</g,
                        "\\u003c"
                    ),
                }}
            />
        </section>
    );
}
