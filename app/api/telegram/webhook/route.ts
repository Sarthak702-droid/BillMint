import { NextRequest, NextResponse } from "next/server";

import { buildLiveLinkUrl, isValidPaymentLinkSlug } from "@/lib/paymentLink";
import {
    buildRateLimitHeaders,
    checkRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import {
    isTelegramBotTokenConfigured,
    isValidTelegramChatId,
    sendTelegramMessage,
    verifyTelegramWebhookSecret,
} from "@/lib/server/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_WEBHOOK_BYTES = 64 * 1024;
const WEBHOOK_RATE_LIMIT = 120;
const WEBHOOK_WINDOW_MS = 60_000;

type TelegramUpdate = {
    update_id?: number;
    message?: {
        message_id?: number;
        text?: string;
        chat?: {
            id?: number | string;
            type?: string;
            username?: string;
            first_name?: string;
        };
        from?: {
            id?: number | string;
            username?: string;
            first_name?: string;
            is_bot?: boolean;
        };
    };
};

function isMissingTelegramTableError(
    error: { code?: string; message?: string } | null | undefined
): boolean {
    if (!error) return false;
    const msg = (error.message ?? "").toLowerCase();
    return (
        error.code === "42P01" ||
        error.code === "PGRST205" ||
        msg.includes('relation "public.telegram_subscriptions" does not exist') ||
        msg.includes("could not find the table 'public.telegram_subscriptions'")
    );
}

async function readBoundedJson(
    req: NextRequest,
    maxBytes: number
): Promise<{ ok: true; data: TelegramUpdate } | { ok: false; status: number; error: string }> {
    const declaredLen = Number(req.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
        return { ok: false, status: 413, error: "Webhook payload too large." };
    }
    if (!req.body) {
        return { ok: false, status: 400, error: "Empty request body." };
    }

    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            total += value.byteLength;
            if (total > maxBytes) {
                await reader.cancel().catch(() => undefined);
                return { ok: false, status: 413, error: "Webhook payload too large." };
            }
            chunks.push(value);
        }
    } catch {
        return { ok: false, status: 400, error: "Could not read webhook body." };
    } finally {
        reader.releaseLock();
    }

    try {
        const bytes = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
            bytes.set(chunk, offset);
            offset += chunk.byteLength;
        }
        const parsed = JSON.parse(new TextDecoder("utf-8").decode(bytes)) as TelegramUpdate;
        return { ok: true, data: parsed };
    } catch {
        return { ok: false, status: 400, error: "Invalid JSON payload." };
    }
}

function resolvePublicOrigin(req: NextRequest): string | undefined {
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    if (siteUrl && /^https?:\/\//i.test(siteUrl)) {
        return siteUrl.replace(/\/+$/, "");
    }
    const origin = req.nextUrl.origin;
    if (origin && /^https?:\/\//i.test(origin)) {
        return origin.replace(/\/+$/, "");
    }
    return undefined;
}

/**
 * POST /api/telegram/webhook
 * Secure Telegram Bot API webhook for opt-in client invoice reminders.
 * Protected by constant-time `X-Telegram-Bot-Api-Secret-Token` validation.
 */
export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `telegram-webhook:${getClientKey(req)}`,
        WEBHOOK_RATE_LIMIT,
        WEBHOOK_WINDOW_MS
    );
    if (!limited.allowed) {
        return rateLimitResponse(limited, "Too many webhook requests.");
    }

    const auth = verifyTelegramWebhookSecret(
        req.headers.get("x-telegram-bot-api-secret-token")
    );
    if (!auth.configured) {
        return NextResponse.json(
            { ok: false, error: "TELEGRAM_WEBHOOK_SECRET is not configured on this server." },
            {
                status: 503,
                headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) },
            }
        );
    }
    if (!auth.authorized) {
        return NextResponse.json(
            { ok: false, error: "Invalid Telegram webhook secret." },
            {
                status: 401,
                headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) },
            }
        );
    }

    const bodyRes = await readBoundedJson(req, MAX_WEBHOOK_BYTES);
    if (!bodyRes.ok) {
        return NextResponse.json(
            { ok: false, error: bodyRes.error },
            {
                status: bodyRes.status,
                headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) },
            }
        );
    }

    const message = bodyRes.data?.message;
    const rawChatId = message?.chat?.id;
    const text = typeof message?.text === "string" ? message.text.trim() : "";
    if (!rawChatId || !isValidTelegramChatId(rawChatId) || !text) {
        return NextResponse.json(
            { ok: true, action: "ignored" },
            {
                status: 200,
                headers: { "Cache-Control": "no-store", ...buildRateLimitHeaders(limited) },
            }
        );
    }

    if (message?.from?.is_bot) {
        return NextResponse.json({ ok: true, action: "ignored_bot" }, { status: 200 });
    }

    const updateId =
        typeof bodyRes.data?.update_id === "number" &&
        Number.isSafeInteger(bodyRes.data.update_id) &&
        bodyRes.data.update_id > 0
            ? bodyRes.data.update_id
            : 0;
    const chatId = String(rawChatId).trim();
    const username =
        typeof message?.from?.username === "string"
            ? message.from.username.slice(0, 64)
            : typeof message?.chat?.username === "string"
              ? message.chat.username.slice(0, 64)
              : null;
    const firstName =
        typeof message?.from?.first_name === "string"
            ? message.from.first_name.slice(0, 80)
            : typeof message?.chat?.first_name === "string"
              ? message.chat.first_name.slice(0, 80)
              : null;

    const reply = async (msg: string) => {
        if (!isTelegramBotTokenConfigured()) return;
        await sendTelegramMessage(msg, { chatId, timeoutMs: 5000 });
    };

    const parts = text.split(/\s+/);
    const command = parts[0].split("@")[0].toLowerCase();
    const arg = (parts[1] ?? "").trim();

    const supabase = getSupabaseAdmin();

    // 1. /start inv_<slug> or bare /start
    if (command === "/start") {
        if (!arg.startsWith("inv_")) {
            await reply(
                [
                    "Welcome to BillMint Alerts!",
                    "",
                    "To get payment reminders for an invoice, open the invoice link shared by your seller and tap 'Telegram Alerts'.",
                    "",
                    "Commands:",
                    "/status — view your active invoice alerts",
                    "/stop — unsubscribe from all invoice alerts",
                ].join("\n")
            );
            return NextResponse.json(
                { ok: true, action: "welcome" },
                { status: 200, headers: { "Cache-Control": "no-store" } }
            );
        }

        const slug = arg.slice(4);
        if (!isValidPaymentLinkSlug(slug)) {
            await reply("That invoice link looks invalid. Please open the link again and retry.");
            return NextResponse.json(
                { ok: true, action: "invalid_slug" },
                { status: 200, headers: { "Cache-Control": "no-store" } }
            );
        }

        if (!supabase) {
            await reply("Reminder storage is temporarily unavailable. Please try again later.");
            return NextResponse.json(
                { ok: true, action: "db_unconfigured" },
                { status: 200, headers: { "Cache-Control": "no-store" } }
            );
        }

        const { data: linkRow, error: linkErr } = await supabase
            .from("invoice_payment_links")
            .select("id, workspace_owner_id, slug, invoice_number, payment_status, total_amount, paid_amount, currency, due_date, is_active, revoked_at")
            .eq("slug", slug)
            .eq("is_active", true)
            .is("revoked_at", null)
            .maybeSingle();

        if (linkErr || !linkRow) {
            await reply("This invoice link was not found or has been revoked by the seller.");
            return NextResponse.json(
                { ok: true, action: "link_not_found" },
                { status: 200, headers: { "Cache-Control": "no-store" } }
            );
        }

        const totalAmt = Number(linkRow.total_amount ?? 0);
        const paidAmt = Number(linkRow.paid_amount ?? 0);
        const rawStatus = String(linkRow.payment_status ?? "").toLowerCase();
        if (rawStatus === "paid" || (rawStatus !== "draft" && totalAmt > 0 && paidAmt >= totalAmt)) {
            await reply(`Invoice #${String(linkRow.invoice_number)} is already paid — no reminders needed!`);
            return NextResponse.json(
                { ok: true, action: "already_paid", invoiceNumber: String(linkRow.invoice_number) },
                { status: 200, headers: { "Cache-Control": "no-store" } }
            );
        }

        const orderedRes = await supabase.rpc("upsert_telegram_subscription_ordered", {
            p_workspace_owner_id: String(linkRow.workspace_owner_id),
            p_link_id: String(linkRow.id),
            p_invoice_number: String(linkRow.invoice_number),
            p_chat_id: chatId,
            p_username: username,
            p_first_name: firstName,
            p_update_id: updateId,
        });
        let upsertErr = orderedRes.error;
        if (!upsertErr && orderedRes.data === "stale_update_ignored") {
            return NextResponse.json(
                { ok: true, action: "stale_update_ignored" },
                { status: 200, headers: { "Cache-Control": "no-store" } }
            );
        }
        if (upsertErr && (upsertErr.code === "42883" || upsertErr.code === "PGRST202")) {
            // Fallback before migration 0019 is applied.
            const nowIso = new Date().toISOString();
            const fallbackRes = await supabase
                .from("telegram_subscriptions")
                .upsert(
                    {
                        workspace_owner_id: String(linkRow.workspace_owner_id),
                        link_id: String(linkRow.id),
                        invoice_number: String(linkRow.invoice_number),
                        chat_id: chatId,
                        username,
                        first_name: firstName,
                        is_active: true,
                        unsubscribed_at: null,
                        updated_at: nowIso,
                    },
                    { onConflict: "workspace_owner_id,invoice_number,chat_id" }
                );
            upsertErr = fallbackRes.error;
        }

        if (upsertErr) {
            if (isMissingTelegramTableError(upsertErr)) {
                await reply(
                    "Telegram invoice reminders are finishing setup (database migration 0018 pending). Please check back soon."
                );
                return NextResponse.json(
                    { ok: true, action: "migration_pending" },
                    { status: 200, headers: { "Cache-Control": "no-store" } }
                );
            }
            console.error("[billmint:telegram-webhook] upsert error:", upsertErr.message);
            await reply("Could not activate reminders right now. Please try again shortly.");
            return NextResponse.json(
                { ok: true, action: "upsert_error" },
                { status: 200, headers: { "Cache-Control": "no-store" } }
            );
        }

        const invoiceNo = String(linkRow.invoice_number);
        const currency = String(linkRow.currency || "INR").toUpperCase();
        const balance = Math.max(
            0,
            Number(linkRow.total_amount ?? 0) - Number(linkRow.paid_amount ?? 0)
        );
        const dueDate = linkRow.due_date ? String(linkRow.due_date) : "—";
        const liveUrl = buildLiveLinkUrl(String(linkRow.slug), resolvePublicOrigin(req));

        await reply(
            [
                `Subscribed to reminders for Invoice #${invoiceNo}`,
                `Balance Due: ${currency} ${balance.toFixed(2)}`,
                `Due Date: ${dueDate}`,
                `View / Pay: ${liveUrl}`,
                "",
                `Reply /stop inv_${String(linkRow.slug)} to unsubscribe from this invoice.`,
            ].join("\n")
        );
        return NextResponse.json(
            { ok: true, action: "subscribed", invoiceNumber: invoiceNo },
            { status: 200, headers: { "Cache-Control": "no-store" } }
        );
    }

    // 2. /stop [inv_<slug>]
    if (command === "/stop") {
        if (!supabase) {
            await reply("Reminder storage is temporarily unavailable.");
            return NextResponse.json({ ok: true, action: "db_unconfigured" }, { status: 200 });
        }

        let targetLinkId: string | null = null;
        if (arg.startsWith("inv_")) {
            const slug = arg.slice(4);
            if (!isValidPaymentLinkSlug(slug)) {
                await reply("That invoice link code is invalid. Send /stop to unsubscribe from all alerts.");
                return NextResponse.json(
                    { ok: true, action: "invalid_slug" },
                    { status: 200, headers: { "Cache-Control": "no-store" } }
                );
            }
            const { data: linkRow } = await supabase
                .from("invoice_payment_links")
                .select("id")
                .eq("slug", slug)
                .maybeSingle();
            if (!linkRow?.id) {
                await reply("Invoice not found. Send /stop without an invoice code to unsubscribe from all alerts.");
                return NextResponse.json(
                    { ok: true, action: "link_not_found" },
                    { status: 200, headers: { "Cache-Control": "no-store" } }
                );
            }
            targetLinkId = String(linkRow.id);
        }

        const stopRpc = await supabase.rpc("deactivate_telegram_subscriptions_ordered", {
            p_chat_id: chatId,
            p_link_id: targetLinkId,
            p_update_id: updateId,
        });
        let error = stopRpc.error;
        if (error && (error.code === "42883" || error.code === "PGRST202")) {
            // Fallback before migration 0019 is applied.
            let query = supabase
                .from("telegram_subscriptions")
                .update({
                    is_active: false,
                    unsubscribed_at: new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                })
                .eq("chat_id", chatId)
                .eq("is_active", true);
            if (targetLinkId) query = query.eq("link_id", targetLinkId);
            const fallbackStop = await query;
            error = fallbackStop.error;
        }
        if (error && !isMissingTelegramTableError(error)) {
            console.error("[billmint:telegram-webhook] stop error:", error.message);
            await reply("Could not update your alert preferences right now.");
            return NextResponse.json({ ok: true, action: "stop_error" }, { status: 200 });
        }

        await reply("You are unsubscribed from BillMint invoice reminders.");
        return NextResponse.json(
            { ok: true, action: "unsubscribed" },
            { status: 200, headers: { "Cache-Control": "no-store" } }
        );
    }

    // 3. /status
    if (command === "/status") {
        if (!supabase) {
            await reply("Reminder storage is temporarily unavailable.");
            return NextResponse.json({ ok: true, action: "db_unconfigured" }, { status: 200 });
        }
        const { data: subs, error } = await supabase
            .from("telegram_subscriptions")
            .select("invoice_number")
            .eq("chat_id", chatId)
            .eq("is_active", true)
            .order("updated_at", { ascending: false })
            .limit(10);

        if (error && !isMissingTelegramTableError(error)) {
            await reply("Could not load your active reminders right now.");
            return NextResponse.json({ ok: true, action: "status_error" }, { status: 200 });
        }

        const list = (subs ?? []).map((r) => `• Invoice #${String(r.invoice_number)}`);
        if (list.length === 0) {
            await reply("You have no active invoice reminders right now.");
        } else {
            await reply(
                [
                    "Active BillMint invoice reminders:",
                    ...list,
                    "",
                    "Reply /stop to unsubscribe from all.",
                ].join("\n")
            );
        }
        return NextResponse.json(
            { ok: true, action: "status", count: list.length },
            { status: 200, headers: { "Cache-Control": "no-store" } }
        );
    }

    await reply("Commands: /start, /status, /stop");
    return NextResponse.json(
        { ok: true, action: "help" },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}
