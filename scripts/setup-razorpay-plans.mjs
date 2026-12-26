#!/usr/bin/env node
/**
 * Idempotently creates BillMint's 4 recurring Razorpay Plans (UPI AutoPay / eMandate)
 * matching `lib/pricing.ts`, and optionally syncs the resulting Plan IDs to Vercel.
 *
 * Usage:
 *   node scripts/setup-razorpay-plans.mjs
 *   node scripts/setup-razorpay-plans.mjs --sync-vercel --env production
 *   node scripts/setup-razorpay-plans.mjs --env-file .env.live --sync-vercel --env production
 *
 * Note: Requires Razorpay "Subscriptions" to be enabled in the Razorpay Dashboard
 * (Test mode or Live mode matching RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET).
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const PLAN_SPECS = [
    {
        envVar: "RAZORPAY_PLAN_ID_PRO_MONTHLY",
        period: "monthly",
        interval: 1,
        amount: 19900,
        currency: "INR",
        name: "BillMint Pro (Monthly)",
        description:
            "Pro tier access billed monthly — Cloud Sync, Recurring, CA Pack & watermark-free PDFs.",
        notes: { app: "billmint", plan: "pro_monthly", billing_cycle: "monthly" },
    },
    {
        envVar: "RAZORPAY_PLAN_ID_PRO_YEARLY",
        period: "yearly",
        interval: 1,
        amount: 149900,
        currency: "INR",
        name: "BillMint Pro (Yearly)",
        description:
            "Pro tier access billed yearly (save 37%) — Cloud Sync, Recurring, CA Pack & watermark-free PDFs.",
        notes: { app: "billmint", plan: "pro_yearly", billing_cycle: "yearly" },
    },
    {
        envVar: "RAZORPAY_PLAN_ID_AGENCY_MONTHLY",
        period: "monthly",
        interval: 1,
        amount: 49900,
        currency: "INR",
        name: "BillMint Agency / Studio (Monthly)",
        description:
            "Agency tier access billed monthly — everything in Pro plus multi-brand & studio workflows.",
        notes: { app: "billmint", plan: "agency", billing_cycle: "monthly" },
    },
    {
        envVar: "RAZORPAY_PLAN_ID_AGENCY_YEARLY",
        period: "yearly",
        interval: 1,
        amount: 399900,
        currency: "INR",
        name: "BillMint Agency / Studio (Yearly)",
        description:
            "Agency tier access billed yearly — everything in Pro plus multi-brand & studio workflows.",
        notes: { app: "billmint", plan: "agency", billing_cycle: "yearly" },
    },
];

function parseArgs(argv) {
    const args = {
        envFile: ".env.local",
        syncVercel: false,
        vercelEnvs: ["production"],
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "--sync-vercel") {
            args.syncVercel = true;
        } else if (arg === "--env-file" && argv[i + 1]) {
            args.envFile = argv[++i];
        } else if (arg === "--env" && argv[i + 1]) {
            args.vercelEnvs = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
        }
    }
    return args;
}

function loadEnvFile(filePath) {
    const resolved = path.resolve(process.cwd(), filePath);
    if (!fs.existsSync(resolved)) return {};
    const out = {};
    for (const rawLine of fs.readFileSync(resolved, "utf8").split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#") || !line.includes("=")) continue;
        const idx = line.indexOf("=");
        const key = line.slice(0, idx).trim();
        const val = line
            .slice(idx + 1)
            .trim()
            .replace(/^["']|["']$/g, "");
        out[key] = val;
    }
    return out;
}

async function rzpFetch(authHeader, endpoint, init = {}) {
    const res = await fetch(`https://api.razorpay.com/v1${endpoint}`, {
        ...init,
        headers: {
            Authorization: authHeader,
            "Content-Type": "application/json",
            ...(init.headers ?? {}),
        },
    });
    const body = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, body };
}

function syncToVercel(envVar, value, targets) {
    for (const target of targets) {
        console.log(`Syncing ${envVar} -> Vercel (${target})...`);
        const res = spawnSync(
            "vercel",
            ["env", "add", envVar, target, "--force", "--yes"],
            {
                input: value,
                encoding: "utf8",
                stdio: ["pipe", "inherit", "inherit"],
            }
        );
        if (res.status !== 0) {
            throw new Error(`vercel env add failed for ${envVar} (${target})`);
        }
    }
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const fileEnv = loadEnvFile(args.envFile);
    const keyId = process.env.RAZORPAY_KEY_ID || fileEnv.RAZORPAY_KEY_ID || "";
    const keySecret =
        process.env.RAZORPAY_KEY_SECRET || fileEnv.RAZORPAY_KEY_SECRET || "";

    if (!keyId || !keySecret) {
        console.error(
            `Missing RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET (checked env and ${args.envFile}).`
        );
        process.exit(1);
    }

    const mode = keyId.startsWith("rzp_live_") ? "LIVE" : "TEST";
    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`, "utf8").toString("base64")}`;
    console.log(`Using Razorpay ${mode} mode.`);

    const existingRes = await rzpFetch(authHeader, "/plans?count=100");
    if (!existingRes.ok) {
        const desc =
            existingRes.body?.error?.description ||
            (typeof existingRes.body?.error === "string"
                ? existingRes.body.error
                : `HTTP ${existingRes.status}`);
        console.error(`Failed to list Razorpay Plans: HTTP ${existingRes.status} (${desc})`);
        if (existingRes.status === 401) {
            console.error(
                "Hint: If /v1/orders works with these keys, enable the 'Subscriptions' product in your Razorpay Dashboard (Account & Settings / Subscriptions) and retry."
            );
        }
        process.exit(1);
    }

    const existing = Array.isArray(existingRes.body?.items)
        ? existingRes.body.items
        : [];
    const resolved = {};

    for (const spec of PLAN_SPECS) {
        const match = existing.find(
            (p) =>
                p.period === spec.period &&
                p.interval === spec.interval &&
                p.item?.amount === spec.amount &&
                p.item?.currency === spec.currency &&
                p.item?.name === spec.name
        );

        if (match) {
            console.log(`Reusing existing ${spec.envVar}=${match.id}`);
            resolved[spec.envVar] = match.id;
            continue;
        }

        const createRes = await rzpFetch(authHeader, "/plans", {
            method: "POST",
            body: JSON.stringify({
                period: spec.period,
                interval: spec.interval,
                item: {
                    name: spec.name,
                    amount: spec.amount,
                    currency: spec.currency,
                    description: spec.description,
                },
                notes: spec.notes,
            }),
        });

        if (!createRes.ok || !createRes.body?.id) {
            console.error(
                `Failed to create ${spec.envVar}: HTTP ${createRes.status}`,
                JSON.stringify(createRes.body)
            );
            process.exit(1);
        }

        console.log(`Created ${spec.envVar}=${createRes.body.id}`);
        resolved[spec.envVar] = createRes.body.id;
    }

    console.log("\nPlan IDs:");
    for (const [k, v] of Object.entries(resolved)) {
        console.log(`${k}=${v}`);
    }

    if (args.syncVercel) {
        console.log("");
        for (const [k, v] of Object.entries(resolved)) {
            syncToVercel(k, v, args.vercelEnvs);
        }
        console.log("\nSynced all Razorpay Plan IDs to Vercel.");
    }
}

main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
});
