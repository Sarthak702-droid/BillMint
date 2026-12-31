import crypto from "node:crypto";

/**
 * Optional Telegram Bot API adapter for zero-cost notifications:
 * 1. Owner security & DPDP alerts (`lib/server/securityAlert.ts`)
 * 2. Owner daily payment-reminder cron digest (`lib/server/reminderStore.ts`)
 * 3. Opt-in client payment reminders via `/api/telegram/webhook`
 *    (`https://t.me/<TELEGRAM_BOT_USERNAME>?start=inv_<slug>`)
 *
 * Never logs or leaks the bot token. Failures are non-blocking.
 */

const REQUEST_TIMEOUT_MS = 8_000;
const MAX_MESSAGE_LENGTH = 4000;
const BOT_TOKEN_REGEX = /^\d{5,20}:[A-Za-z0-9_-]{20,}$/;
const CHAT_ID_REGEX = /^-?\d{4,20}$/;
const BOT_USERNAME_REGEX = /^[A-Za-z][A-Za-z0-9_]{4,31}$/;

export type TelegramConfig = {
    enabled: boolean;
    tokenConfigured: boolean;
    chatIdConfigured: boolean;
    botUsername: string | null;
    webhookSecretConfigured: boolean;
    botToken: string;
    chatId: string;
};

export function getTelegramConfig(): TelegramConfig {
    const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || "";
    const chatId = process.env.TELEGRAM_CHAT_ID?.trim() || "";
    const rawUsername = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "") || "";
    const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || "";

    const tokenConfigured = BOT_TOKEN_REGEX.test(botToken);
    const chatIdConfigured = CHAT_ID_REGEX.test(chatId);
    const botUsername = BOT_USERNAME_REGEX.test(rawUsername) ? rawUsername : null;
    const webhookSecretConfigured = webhookSecret.length >= 16;

    return {
        enabled: tokenConfigured && chatIdConfigured,
        tokenConfigured,
        chatIdConfigured,
        botUsername,
        webhookSecretConfigured,
        botToken,
        chatId,
    };
}

export function isTelegramConfigured(): boolean {
    return getTelegramConfig().enabled;
}

export function isTelegramBotTokenConfigured(): boolean {
    return getTelegramConfig().tokenConfigured;
}

export function isValidTelegramChatId(value: string | number | null | undefined): boolean {
    if (value === null || value === undefined) return false;
    return CHAT_ID_REGEX.test(String(value).trim());
}

/**
 * Builds an opt-in Telegram deep link for a public invoice payment link (`/i/[slug]`).
 * Returns `null` when `TELEGRAM_BOT_USERNAME` is not configured.
 */
export function buildTelegramDeepLink(slug: string): string | null {
    const cleanSlug = slug.trim();
    if (!/^[A-Za-z0-9]{8,24}$/.test(cleanSlug)) return null;
    const { botUsername } = getTelegramConfig();
    if (!botUsername) return null;
    return `https://t.me/${botUsername}?start=inv_${cleanSlug}`;
}

/**
 * Constant-time verification for Telegram's `X-Telegram-Bot-Api-Secret-Token` header.
 */
export function verifyTelegramWebhookSecret(headerValue: string | null): {
    configured: boolean;
    authorized: boolean;
} {
    const expected = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || "";
    if (expected.length < 16) {
        return { configured: false, authorized: false };
    }
    const supplied = headerValue?.trim() || "";
    if (!supplied) {
        return { configured: true, authorized: false };
    }
    const a = crypto.createHash("sha256").update(supplied, "utf8").digest();
    const b = crypto.createHash("sha256").update(expected, "utf8").digest();
    return {
        configured: true,
        authorized: crypto.timingSafeEqual(a, b),
    };
}

export type TelegramSendResult =
    | { ok: true; messageId: number | null }
    | { ok: false; unconfigured?: boolean; error: string };

export async function sendTelegramMessage(
    text: string,
    options?: { chatId?: string; disableLinkPreview?: boolean; timeoutMs?: number }
): Promise<TelegramSendResult> {
    const config = getTelegramConfig();
    const targetChatId = options?.chatId?.trim() || config.chatId;

    if (!config.tokenConfigured || !isValidTelegramChatId(targetChatId)) {
        return {
            ok: false,
            unconfigured: true,
            error: "Telegram bot is not configured on this server.",
        };
    }

    const safeText = text.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!safeText) {
        return { ok: false, error: "Telegram message text is empty." };
    }

    const timeoutMs = Math.max(1_500, Math.min(15_000, options?.timeoutMs ?? REQUEST_TIMEOUT_MS));
    const url = `https://api.telegram.org/bot${config.botToken}/sendMessage`;

    try {
        const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                chat_id: targetChatId,
                text: safeText,
                link_preview_options: {
                    is_disabled: options?.disableLinkPreview ?? true,
                },
            }),
            signal: AbortSignal.timeout(timeoutMs),
            cache: "no-store",
        });

        if (!res.ok) {
            return {
                ok: false,
                error: `Telegram API error (${res.status})`,
            };
        }

        const data = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            result?: { message_id?: number };
        };
        if (!data.ok) {
            return { ok: false, error: "Telegram API returned ok=false." };
        }
        return {
            ok: true,
            messageId: typeof data.result?.message_id === "number" ? data.result.message_id : null,
        };
    } catch {
        // Never include error details that might embed the bot token URL.
        return { ok: false, error: "Telegram API request failed." };
    }
}

export async function sendTelegramReminderViaBot(params: {
    chatId: string;
    invoiceNumber: string;
    sellerName: string;
    amountDueText: string;
    dueDateText: string;
    messageText: string;
    paymentUrl?: string | null;
    timeoutMs?: number;
}): Promise<TelegramSendResult> {
    const lines = [
        `Payment Reminder — Invoice #${params.invoiceNumber}`,
        `From: ${params.sellerName}`,
        `Amount Due: ${params.amountDueText}`,
        `Due Date: ${params.dueDateText}`,
        "",
        params.messageText.trim(),
    ];
    if (params.paymentUrl && /^https?:\/\//i.test(params.paymentUrl)) {
        lines.push("", `Pay / View Invoice: ${params.paymentUrl}`);
    }
    lines.push("", `To stop alerts for this invoice, reply: /stop`);

    return sendTelegramMessage(lines.join("\n"), {
        chatId: params.chatId,
        disableLinkPreview: true,
        timeoutMs: params.timeoutMs,
    });
}
