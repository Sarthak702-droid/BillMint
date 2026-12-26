import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import ToolShell from "@/app/components/tools/ToolShell";
import QuickDocumentBuilder from "@/app/components/tools/QuickDocumentBuilder";
import { buildToolMetadata } from "@/lib/seo";
import { getToolBySlug } from "@/lib/tools/catalog";

const SLUG = "delivery-challan";

export async function generateMetadata(props: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await props.params;
    const tool = getToolBySlug(SLUG);
    if (!tool) return {};
    return buildToolMetadata(locale, tool);
}

export default async function ToolPage(props: {
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await props.params;
    setRequestLocale(locale);
    const tool = getToolBySlug(SLUG);
    if (!tool) notFound();

    return (
        <ToolShell locale={locale} tool={tool}>
            <QuickDocumentBuilder mode="delivery_challan" locale={locale} />
        </ToolShell>
    );
}
