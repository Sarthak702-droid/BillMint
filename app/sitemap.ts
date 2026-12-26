import type { MetadataRoute } from "next";

import { languageAlternates, localePath } from "@/lib/seo";
import { TOOL_CATALOG } from "@/lib/tools/catalog";
import { BASE_URL, LOCALES } from "@/lib/variables";

/**
 * Full SEO sitemap generated from the single source of truth (`TOOL_CATALOG`),
 * covering the main builder, pricing, guide, all zero-login /tools/* SEO
 * magnets, and Razorpay KYC / DPDP legal pages — with full hreflang alternates.
 */
export default function sitemap(): MetadataRoute.Sitemap {
    const languages = languageAlternates();
    const lastModified = new Date();

    const entry = (
        path: string,
        priority: number,
        suffix = "",
        changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"] = "weekly"
    ) => ({
        url: `${BASE_URL}${path}${suffix}`,
        lastModified,
        changeFrequency,
        priority,
        alternates: {
            languages: Object.fromEntries(
                Object.entries(languages).map(([lang, p]) => [
                    lang,
                    `${BASE_URL}${p}${suffix}`,
                ])
            ),
        },
    });

    return LOCALES.flatMap(({ code }) => {
        const base = localePath(code);
        const localeBoost = code === "en" ? 0 : -0.1;
        const p = (val: number) => Math.max(0.1, Number((val + localeBoost).toFixed(2)));

        return [
            entry(base, p(1.0), "", "weekly"),
            entry(base, p(0.9), "/pricing", "weekly"),
            entry(base, p(0.9), "/tools", "weekly"),
            ...TOOL_CATALOG.map((tool) =>
                entry(base, p(tool.priority), `/tools/${tool.slug}`, "monthly")
            ),
            entry(base, p(0.75), "/guide", "monthly"),
            // Legal & DPDP Rules, 2025 / Razorpay live review pages
            entry(base, p(0.5), "/privacy", "monthly"),
            entry(base, p(0.4), "/terms", "monthly"),
            entry(base, p(0.4), "/refund-policy", "monthly"),
            entry(base, p(0.5), "/contact", "monthly"),
        ];
    });
}
