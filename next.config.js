const withNextIntl = require("next-intl/plugin")("./i18n/request.ts");

const isDev = process.env.NODE_ENV !== "production";

const cspDirectives = [
    "default-src 'self'",
    // Next.js App Router inline hydration scripts and JSON-LD scripts require 'unsafe-inline'
    // without per-request nonce middleware; dev HMR/source maps also need 'unsafe-eval'.
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    // Inline styles are used by Next.js, Radix UI, and dynamic invoice template styling.
    "style-src 'self' 'unsafe-inline'",
    // Embedded logos, signatures, and UPI QR codes use data:/blob: URLs.
    "img-src 'self' data: blob:",
    // next/font/google self-hosts fonts under 'self'; data: supports embedded font data URLs.
    "font-src 'self' data:",
    // Same-origin API routes, Vercel Analytics, and openexchangerates.org (useCurrencies.tsx).
    "connect-src 'self' https://openexchangerates.org",
    // FinalPdf.tsx previews generated PDFs via a blob: URL inside an <iframe>.
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // Mirrors X-Frame-Options: DENY.
    "frame-ancestors 'none'",
];

const securityHeaders = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
    },
    {
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains; preload",
    },
    {
        // Roll out in Report-Only mode first; promote to Content-Security-Policy after runtime verification.
        key: "Content-Security-Policy-Report-Only",
        value: cspDirectives.join("; "),
    },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
    serverExternalPackages: ["@sparticuz/chromium", "puppeteer-core"],
    async headers() {
        return [
            {
                source: "/(.*)",
                headers: securityHeaders,
            },
        ];
    },
    webpack: (config) => {
        config.module.rules.push({
            test: /\.map$/,
            use: "ignore-loader",
        });
        return config;
    },
};

// Bundle analyzer
const withBundleAnalyzer = require("@next/bundle-analyzer")({
    enabled: process.env.ANALYZE === "true",
});

module.exports = withBundleAnalyzer(withNextIntl(nextConfig));
