import type { MetadataRoute } from "next";

import { BASE_URL } from "@/lib/variables";

/**
 * Replaces the static app/robots.txt, which allowed everything and named no
 * sitemap.
 *
 * The API routes are disallowed because they are JSON/PDF endpoints — nothing
 * a crawler should spend budget on.
 * Public live invoice payment links (/i/*) are intentionally NOT disallowed so
 * search engines can read their page-level `noindex, nofollow` directive if an
 * invoice URL is ever linked externally.
 */
export default function robots(): MetadataRoute.Robots {
    return {
        rules: {
            userAgent: "*",
            allow: "/",
            disallow: ["/api/"],
        },
        sitemap: `${BASE_URL}/sitemap.xml`,
        host: BASE_URL,
    };
}
