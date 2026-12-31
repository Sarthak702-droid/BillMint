#!/usr/bin/env node
/**
 * Safe BillMint SaaS launch-readiness env checker.
 * Prints ONLY key statuses (OK / PLACEHOLDER / MISSING / TEST_MODE / LIVE_MODE) —
 * NEVER prints secret values.
 *
 * Usage:
 *   node scripts/check-readiness.mjs
 *   node scripts/check-readiness.mjs --env-file .env.production
 *   node scripts/check-readiness.mjs --strict
 */

import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
let envFile = ".env.local";
let strict = false;

for (let i = 0; i < args.length; i++) {
    if (args[i] === "--env-file" && args[i + 1]) {
        envFile = args[++i];
    } else if (args[i] === "--strict") {
        strict = true;
    }
}

const fullPath = path.resolve(process.cwd(), envFile);
if (!fs.existsSync(fullPath)) {
    console.error(`Env file not found: ${fullPath}`);
    process.exit(1);
}

const env = {};
for (const line of fs.readFileSync(fullPath, "utf8").split(/\r?\n/)) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
    if (!match) continue;
    env[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, "$2").trim();
}

const isPlaceholder = (val, key) => {
    if (!val) return true;
    if (/(REPLACE|YOUR_|CHANGEME|CHANGE_ME|example\.com|placeholder|\.\.\.|TODO)/i.test(val)) {
        return true;
    }
    if (key === "RESEND_FROM_EMAIL") {
        // Allow valid Resend format: "Display Name <sender@domain.com>"
        return !/^([^<>]+<[^<>@\s]+@[^<>@\s]+\.[^<>@\s]+>|[^<>@\s]+@[^<>@\s]+\.[^<>@\s]+)$/.test(val);
    }
    return /[<>]/.test(val);
};

function statusOf(key) {
    const val = env[key];
    if (!val) return "MISSING";
    if (isPlaceholder(val, key)) return "PLACEHOLDER";
    if (key === "RAZORPAY_KEY_ID") {
        if (val.startsWith("rzp_live_")) return "LIVE_MODE";
        if (val.startsWith("rzp_test_")) return "TEST_MODE";
    }
    if (key.includes("URL") && /localhost|127\.0\.0\.1/.test(val)) return "LOCALHOST";
    return "OK";
}

const groups = [
    {
        title: "Core Auth & Site",
        keys: [
            "NEXT_PUBLIC_SITE_URL",
            "BETTER_AUTH_URL",
            "BETTER_AUTH_SECRET",
            "GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_SECRET",
        ],
    },
    {
        title: "Database & Rate Limiting",
        keys: [
            "SUPABASE_URL",
            "SUPABASE_SERVICE_ROLE_KEY",
            "UPSTASH_REDIS_REST_URL",
            "UPSTASH_REDIS_REST_TOKEN",
        ],
    },
    {
        title: "Payments (Razorpay)",
        keys: [
            "RAZORPAY_KEY_ID",
            "RAZORPAY_KEY_SECRET",
            "RAZORPAY_WEBHOOK_SECRET",
            "RAZORPAY_PLAN_ID_PRO_MONTHLY",
            "RAZORPAY_PLAN_ID_PRO_YEARLY",
            "RAZORPAY_PLAN_ID_AGENCY_MONTHLY",
            "RAZORPAY_PLAN_ID_AGENCY_YEARLY",
            "FOUNDING_LIFETIME_CAP",
        ],
    },
    {
        title: "Security, Cron & DPDP Compliance",
        keys: [
            "CRON_SECRET",
            "BILLMINT_DATA_ENCRYPTION_KEY",
            "SECURITY_ALERT_WEBHOOK_URL",
            "NEXT_PUBLIC_LEGAL_ENTITY_NAME",
            "NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME",
            "NEXT_PUBLIC_GRIEVANCE_EMAIL",
            "NEXT_PUBLIC_BUSINESS_ADDRESS",
        ],
    },
    {
        title: "Optional: WhatsApp Cloud API (falls back to wa.me links)",
        optional: true,
        keys: [
            "WHATSAPP_ACCESS_TOKEN",
            "WHATSAPP_PHONE_NUMBER_ID",
            "WHATSAPP_REMINDER_TEMPLATE_NAME",
        ],
    },
    {
        title: "Optional: Telegram Bot (owner security alerts & daily cron digest)",
        optional: true,
        keys: [
            "TELEGRAM_BOT_TOKEN",
            "TELEGRAM_CHAT_ID",
            "TELEGRAM_BOT_USERNAME",
            "TELEGRAM_WEBHOOK_SECRET",
        ],
    },
];

let blockers = 0;

console.log(`BillMint Readiness Check (${envFile})\n`);
for (const group of groups) {
    console.log(`[${group.title}]`);
    for (const key of group.keys) {
        const st = statusOf(key);
        const icon =
            st === "OK" || st === "LIVE_MODE"
                ? "✓"
                : st === "TEST_MODE" || st === "LOCALHOST"
                  ? "!"
                  : group.optional
                    ? "○"
                    : "✗";
        console.log(`  ${icon} ${key}: ${st}`);
        if (!group.optional && st !== "OK" && st !== "LIVE_MODE") {
            blockers += 1;
        }
    }
    console.log("");
}

// Email provider (either Resend OR Gmail SMTP satisfies this requirement)
const resendReady = statusOf("RESEND_API_KEY") === "OK" && statusOf("RESEND_FROM_EMAIL") === "OK";
const smtpReady = statusOf("NODEMAILER_EMAIL") === "OK" && statusOf("NODEMAILER_PW") === "OK";
console.log("[Email Transport (Resend HTTPS OR Gmail SMTP)]");
console.log(`  ${resendReady ? "✓" : "○"} Resend (RESEND_API_KEY + RESEND_FROM_EMAIL): ${resendReady ? "OK" : "NOT_CONFIGURED"}`);
console.log(`  ${smtpReady ? "✓" : "○"} SMTP (NODEMAILER_EMAIL + NODEMAILER_PW): ${smtpReady ? "OK" : "NOT_CONFIGURED"}`);
if (!resendReady && !smtpReady) {
    blockers += 1;
}

console.log(`\nSummary: ${blockers === 0 ? "READY FOR LIVE LAUNCH" : `${blockers} launch blocker(s) found`}`);
if (strict && blockers > 0) {
    process.exit(1);
}
