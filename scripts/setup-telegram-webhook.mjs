#!/usr/bin/env node
/**
 * Registers, inspects, or deletes the Telegram Bot webhook for BillMint.
 * Never prints TELEGRAM_BOT_TOKEN or TELEGRAM_WEBHOOK_SECRET.
 *
 * Usage:
 *   node scripts/setup-telegram-webhook.mjs --url https://your-domain.com
 *   node scripts/setup-telegram-webhook.mjs --info
 *   node scripts/setup-telegram-webhook.mjs --delete
 *   node scripts/setup-telegram-webhook.mjs --env-file .env.production --url https://your-domain.com
 */

import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
let envFile = ".env.local";
let siteUrl = "";
let mode = "set";

for (let i = 0; i < args.length; i++) {
    if (args[i] === "--env-file" && args[i + 1]) envFile = args[++i];
    else if (args[i] === "--url" && args[i + 1]) siteUrl = args[++i];
    else if (args[i] === "--info") mode = "info";
    else if (args[i] === "--delete") mode = "delete";
}

const fullPath = path.resolve(process.cwd(), envFile);
const env = {};
if (fs.existsSync(fullPath)) {
    for (const line of fs.readFileSync(fullPath, "utf8").split(/\r?\n/)) {
        const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
        if (m) env[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, "$2").trim();
    }
}

const token = (process.env.TELEGRAM_BOT_TOKEN || env.TELEGRAM_BOT_TOKEN || "").trim();
const secret = (process.env.TELEGRAM_WEBHOOK_SECRET || env.TELEGRAM_WEBHOOK_SECRET || "").trim();
const resolvedBase = (siteUrl || process.env.NEXT_PUBLIC_SITE_URL || env.NEXT_PUBLIC_SITE_URL || "")
    .trim()
    .replace(/\/+$/, "");

if (!token) {
    console.error("Missing TELEGRAM_BOT_TOKEN.");
    process.exit(1);
}

const api = async (method, body) => {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body ?? {}),
        signal: AbortSignal.timeout(10_000),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
        console.error(`Telegram ${method} failed:`, data.error_code ?? res.status, data.description ?? "");
        process.exit(1);
    }
    return data.result;
};

if (mode === "info") {
    const info = await api("getWebhookInfo");
    console.log(
        JSON.stringify(
            {
                url: info.url || null,
                pendingUpdateCount: info.pending_update_count ?? 0,
                lastErrorMessage: info.last_error_message ?? null,
                maxConnections: info.max_connections ?? null,
            },
            null,
            2
        )
    );
} else if (mode === "delete") {
    await api("deleteWebhook", { drop_pending_updates: false });
    console.log("Webhook deleted.");
} else {
    if (!/^https:\/\//i.test(resolvedBase)) {
        console.error("Provide an HTTPS base URL via --url https://your-domain.com");
        process.exit(1);
    }
    if (!/^[A-Za-z0-9_-]{16,256}$/.test(secret)) {
        console.error("TELEGRAM_WEBHOOK_SECRET must be 16-256 chars using only A-Z, a-z, 0-9, _, or -.");
        process.exit(1);
    }
    const webhookUrl = `${resolvedBase}/api/telegram/webhook`;
    await api("setWebhook", {
        url: webhookUrl,
        secret_token: secret,
        allowed_updates: ["message"],
    });
    console.log(`Webhook registered -> ${webhookUrl}`);
}
