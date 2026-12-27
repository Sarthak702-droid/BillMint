const path = require("node:path");
const withNextIntl = require("next-intl/plugin")("./i18n/request.ts");

const isDev = process.env.NODE_ENV !== "production";

const cspDirectives = [
    "default-src 'self'",
    // Next.js App Router inline hydration scripts and JSON-LD scripts require 'unsafe-inline'
    // without per-request nonce middleware; dev HMR/source maps also need 'unsafe-eval'.
    `script-src 'self' 'unsafe-inline' https://checkout.razorpay.com${isDev ? " 'unsafe-eval'" : ""}`,
    // Inline styles are used by Next.js, Radix UI, and dynamic invoice template styling.
    "style-src 'self' 'unsafe-inline'",
    // Embedded logos, signatures, and UPI QR codes use data:/blob: URLs.
    "img-src 'self' data: blob: https://cdn.razorpay.com",
    // next/font/google self-hosts fonts under 'self'; data: supports embedded font data URLs.
    "font-src 'self' data:",
    // Same-origin API routes, Vercel Analytics, and openexchangerates.org (useCurrencies.tsx).
    "connect-src 'self' https://openexchangerates.org https://api.razorpay.com https://lumberjack.razorpay.com",
    // FinalPdf.tsx previews generated PDFs via a blob: URL inside an <iframe>.
    "frame-src 'self' blob: https://api.razorpay.com https://checkout.razorpay.com",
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
    outputFileTracingRoot: path.join(__dirname),
    serverExternalPackages: [
        "@sparticuz/chromium",
        "puppeteer-core",
        "better-auth",
        "@better-auth/infra",
    ],
    experimental: {
        optimizePackageImports: [
            "lucide-react",
            "@radix-ui/react-alert-dialog",
            "@radix-ui/react-dialog",
            "@radix-ui/react-popover",
            "@radix-ui/react-scroll-area",
            "@radix-ui/react-select",
            "@radix-ui/react-tabs",
            "@radix-ui/react-tooltip",
        ],
    },
    async headers() {
        return [
            {
                source: "/(.*)",
                headers: securityHeaders,
            },
            // Aggressive CDN cache headers so Cloudflare Free absorbs static egress
            // and stretches Render Free's 5 GB/mo bandwidth cap.
            {
                source: "/_next/static/(.*)",
                headers: [
                    {
                        key: "Cache-Control",
                        value: "public, max-age=31536000, immutable",
                    },
                ],
            },
            {
                source: "/assets/(.*)",
                headers: [
                    {
                        key: "Cache-Control",
                        value: "public, max-age=86400, stale-while-revalidate=604800",
                    },
                ],
            },
            {
                source: "/favicon.ico",
                headers: [
                    {
                        key: "Cache-Control",
                        value: "public, max-age=86400, stale-while-revalidate=604800",
                    },
                ],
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

// Bundle analyzer is a devDependency; only load it when ANALYZE=true so
// pruned production Docker images can start without devDependencies.
const withBundleAnalyzer =
    process.env.ANALYZE === "true"
        ? require("@next/bundle-analyzer")({ enabled: true })
        : (config) => config;

module.exports = withBundleAnalyzer(withNextIntl(nextConfig));
