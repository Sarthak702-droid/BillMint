import { z } from "zod/v3";

import { getOutstandingAmount } from "@/lib/invoiceTracker";
import { hasTierAccess } from "@/lib/plans";
import { getTodayIstDateString } from "@/lib/recurring";
import {
    DEFAULT_REMINDER_SETTINGS,
    evaluateInvoiceReminder,
    formatTriggerLabel,
    isSafeWhatsappUrl,
    type ReminderChannel,
    type ReminderDashboardSummary,
    type ReminderLogEntry,
    type ReminderLogStatus,
    type ReminderSettings,
    type ReminderTriggerKind,
} from "@/lib/reminders";
import { ReminderSettingsUpdateSchema } from "@/lib/schemas";
import { getEntitlementForUser } from "@/lib/server/proLicense";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { sendPaymentReminderEmailFromServer } from "@/services/invoice/server/sendPdfToEmailService";
import {
    isTelegramBotTokenConfigured,
    isTelegramConfigured,
    sendTelegramMessage,
    sendTelegramReminderViaBot,
} from "@/lib/server/telegram";
import {
    isWhatsappCloudApiConfigured,
    sendWhatsappReminderViaCloudApi,
} from "@/lib/server/whatsapp";
import type { InvoiceType } from "@/types";

export type ReminderSettingsPayload = z.infer<typeof ReminderSettingsUpdateSchema>;

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REMINDERS_CRON_JOB_NAME = "reminders_daily";
const MAX_LOGS_RETURNED = 100;
const MAX_INVOICES_PER_USER = 1000;
const MAX_EMAIL_ATTEMPTS = 5;
const EMAIL_RETRY_BACKOFF_MINUTES = [5, 15, 60, 240, 720];
const MAX_CRON_USERS_PER_RUN = 200;
const MAX_CRON_EMAILS_PER_RUN = 60;
const CRON_USER_PAGE_SIZE = 100;
const MAX_PRO_LIMITED_RUNS_BEFORE_REVISIT = 5;
const CRON_DEFAULT_BUDGET_MS = 40_000;

export function isValidReminderLogId(id: string): boolean {
    return UUID_REGEX.test(id.trim());
}

function isMissingReminderSchemaError(error: {
    code?: string;
    message?: string;
} | null | undefined): boolean {
    if (!error) return false;
    if (error.code === "23505") return false;
    const msg = error.message ?? "";
    return (
        error.code === "42P01" ||
        error.code === "42883" ||
        error.code === "PGRST205" ||
        error.code === "PGRST202" ||
        (error.code !== "23505" &&
            (msg.includes("reminder_settings") ||
                msg.includes("reminder_logs") ||
                msg.includes("reminder_cron_cursors")))
    );
}

function mapSettingsRow(row: Record<string, unknown> | null): ReminderSettings {
    if (!row) return { ...DEFAULT_REMINDER_SETTINGS };
    return {
        enabled: Boolean(row.enabled),
        emailEnabled:
            row.email_enabled === undefined ? true : Boolean(row.email_enabled),
        whatsappEnabled:
            row.whatsapp_enabled === undefined ? true : Boolean(row.whatsapp_enabled),
        remindBeforeDays: Number(row.remind_before_days ?? 3) || 0,
        remindOnDueDate:
            row.remind_on_due_date === undefined
                ? true
                : Boolean(row.remind_on_due_date),
        overdueIntervalDays: Math.max(1, Number(row.overdue_interval_days ?? 3) || 3),
        maxRemindersPerInvoice: Math.max(
            1,
            Number(row.max_reminders_per_invoice ?? 5) || 5
        ),
        customNote: typeof row.custom_note === "string" ? row.custom_note : "",
        updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
    };
}

function mapLogRow(row: Record<string, unknown>): ReminderLogEntry {
    const rawWa = typeof row.whatsapp_url === "string" ? row.whatsapp_url : null;
    return {
        id: String(row.id ?? ""),
        userId: String(row.user_id ?? ""),
        invoiceNumber: String(row.invoice_number ?? ""),
        clientName: String(row.client_name ?? ""),
        recipientEmail:
            typeof row.recipient_email === "string" && row.recipient_email.trim()
                ? row.recipient_email.trim()
                : null,
        recipientPhone:
            typeof row.recipient_phone === "string" && row.recipient_phone.trim()
                ? row.recipient_phone.trim()
                : null,
        channel: (row.channel as ReminderChannel) ?? "whatsapp",
        triggerKind: (row.trigger_kind as ReminderTriggerKind) ?? "overdue",
        daysDelta: Number(row.days_delta ?? 0) || 0,
        amountDue: Number(row.amount_due ?? 0) || 0,
        currency: String(row.currency ?? "INR"),
        sentDateIst: String(row.sent_date_ist ?? "").slice(0, 10),
        status: (row.status as ReminderLogStatus) ?? "pending",
        messageText: String(row.message_text ?? ""),
        whatsappUrl: rawWa && isSafeWhatsappUrl(rawWa) ? rawWa : null,
        errorMessage:
            typeof row.error_message === "string" && row.error_message.trim()
                ? row.error_message.trim()
                : null,
        attempts: Number(row.attempts ?? 0) || 0,
        isPriority: Boolean(row.is_priority),
        sentAt: typeof row.sent_at === "string" ? row.sent_at : null,
        createdAt: String(row.created_at ?? ""),
        updatedAt: String(row.updated_at ?? ""),
    };
}

function formatAmountDisplay(amount: number, currency: string): string {
    const cur = (currency || "INR").trim().toUpperCase();
    const formatted = amount.toLocaleString(cur === "INR" ? "en-IN" : "en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
    return cur === "INR" ? `₹${formatted}` : `${cur} ${formatted}`;
}

async function fetchActiveUserInvoices(
    supabase: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
    userId: string,
    targetInvoiceNumber?: string
): Promise<{ ok: true; invoices: InvoiceType[] } | { ok: false; unavailable?: boolean; error: string }> {
    const invoices: InvoiceType[] = [];
    if (targetInvoiceNumber) {
        const { data, error } = await supabase
            .from("cloud_invoices")
            .select("invoice_data")
            .eq("user_id", userId)
            .eq("invoice_number", targetInvoiceNumber)
            .is("deleted_at", null)
            .maybeSingle();
        if (error) {
            if (
                error.code === "42P01" ||
                error.code === "PGRST205" ||
                (error.message ?? "").includes("cloud_invoices")
            ) {
                return {
                    ok: false,
                    unavailable: true,
                    error: "Cloud Sync database migration 0003_cloud_sync.sql has not been applied.",
                };
            }
            console.error("[billmint:reminders] fetch target invoice error:", error.message);
            return { ok: false, error: "Could not load synced invoice for reminder." };
        }
        const inv = (data as { invoice_data?: unknown } | null)?.invoice_data;
        if (inv && typeof inv === "object") {
            invoices.push(inv as InvoiceType);
        }
        return { ok: true, invoices };
    }

    let lastId: string | null = null;
    for (;;) {
        let query = supabase
            .from("cloud_invoices")
            .select("id, invoice_data")
            .eq("user_id", userId)
            .is("deleted_at", null)
            .order("id", { ascending: true })
            .limit(MAX_INVOICES_PER_USER);
        if (lastId !== null) {
            query = query.gt("id", lastId);
        }
        const { data, error } = await query;
        if (error) {
            if (
                error.code === "42P01" ||
                error.code === "PGRST205" ||
                (error.message ?? "").includes("cloud_invoices")
            ) {
                return {
                    ok: false,
                    unavailable: true,
                    error: "Cloud Sync database migration 0003_cloud_sync.sql has not been applied.",
                };
            }
            console.error("[billmint:reminders] fetch invoices error:", error.message);
            return { ok: false, error: "Could not load synced invoices for reminders." };
        }
        const page = (data ?? []) as Array<{ id?: unknown; invoice_data?: unknown }>;
        for (const row of page) {
            if (row.invoice_data && typeof row.invoice_data === "object") {
                invoices.push(row.invoice_data as InvoiceType);
            }
        }
        if (page.length < MAX_INVOICES_PER_USER) break;
        const nextCursor = page[page.length - 1]?.id;
        if (typeof nextCursor !== "string" || !nextCursor) break;
        lastId = nextCursor;
    }
    return { ok: true, invoices };
}

async function fetchAllPriorReminderLogs(
    supabase: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
    userId: string
): Promise<
    | {
          ok: true;
          rows: Array<{
              invoice_number?: unknown;
              channel?: unknown;
              sent_date_ist?: unknown;
              status?: unknown;
          }>;
      }
    | { ok: false; unavailable?: boolean; error: string }
> {
    const PAGE_SIZE = 1000;
    const rows: Array<{
        invoice_number?: unknown;
        channel?: unknown;
        sent_date_ist?: unknown;
        status?: unknown;
    }> = [];
    let lastId: string | null = null;
    for (;;) {
        let query = supabase
            .from("reminder_logs")
            .select("id, invoice_number, channel, sent_date_ist, status")
            .eq("user_id", userId)
            .order("id", { ascending: true })
            .limit(PAGE_SIZE);
        if (lastId !== null) {
            query = query.gt("id", lastId);
        }
        const { data, error } = await query;
        if (error) {
            if (isMissingReminderSchemaError(error)) {
                return {
                    ok: false,
                    unavailable: true,
                    error: "Reminders database migration 0006_payment_reminders.sql has not been applied.",
                };
            }
            return { ok: false, error: "Could not load reminder history." };
        }
        const page = (data ?? []) as Array<{
            id?: unknown;
            invoice_number?: unknown;
            channel?: unknown;
            sent_date_ist?: unknown;
            status?: unknown;
        }>;
        rows.push(...page);
        if (page.length < PAGE_SIZE) break;
        const nextCursor = page[page.length - 1]?.id;
        if (typeof nextCursor !== "string" || !nextCursor) break;
        lastId = nextCursor;
    }
    return { ok: true, rows };
}

function buildPriorLogStats(logs: Array<{
    invoice_number?: unknown;
    sent_date_ist?: unknown;
    status?: unknown;
}>): Map<string, { count: number; lastSentDateIst: string | null }> {
    const stats = new Map<string, { count: number; lastSentDateIst: string | null }>();
    for (const row of logs) {
        const invNo = String(row.invoice_number ?? "").trim();
        const status = String(row.status ?? "");
        const dateIst = String(row.sent_date_ist ?? "").slice(0, 10);
        if (!invNo || status === "dismissed" || status === "failed") continue;
        const prev = stats.get(invNo) ?? { count: 0, lastSentDateIst: null };
        prev.count += 1;
        if (dateIst && (!prev.lastSentDateIst || dateIst > prev.lastSentDateIst)) {
            prev.lastSentDateIst = dateIst;
        }
        stats.set(invNo, prev);
    }
    return stats;
}

export async function getRemindersDashboardForUser(userId: string): Promise<
    | {
          ok: true;
          settings: ReminderSettings;
          logs: ReminderLogEntry[];
          summary: ReminderDashboardSummary;
      }
    | { ok: false; unavailable?: boolean; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Reminders storage is not configured on this server.",
        };
    }

    const todayIst = getTodayIstDateString();
    const [settingsRes, logsRes, invRes] = await Promise.all([
        supabase
            .from("reminder_settings")
            .select("*")
            .eq("user_id", userId)
            .maybeSingle(),
        supabase
            .from("reminder_logs")
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .limit(MAX_LOGS_RETURNED),
        fetchActiveUserInvoices(supabase, userId),
    ]);

    if (settingsRes.error) {
        if (isMissingReminderSchemaError(settingsRes.error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Reminders database migration 0006_payment_reminders.sql has not been applied.",
            };
        }
        console.error("[billmint:reminders] get settings error:", settingsRes.error.message);
        return { ok: false, error: "Could not load reminder settings." };
    }

    if (logsRes.error) {
        if (isMissingReminderSchemaError(logsRes.error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Reminders database migration 0006_payment_reminders.sql has not been applied.",
            };
        }
        console.error("[billmint:reminders] get logs error:", logsRes.error.message);
        return { ok: false, error: "Could not load reminder history." };
    }

    const settings = mapSettingsRow(
        (settingsRes.data as Record<string, unknown> | null) ?? null
    );
    const rawLogs = (logsRes.data ?? []) as Array<Record<string, unknown>>;
    const logs = rawLogs.map(mapLogRow);

    let eligibleInvoicesCount = 0;
    if (invRes.ok) {
        const fullLogsRes = await fetchAllPriorReminderLogs(supabase, userId);
        const priorStats = buildPriorLogStats(fullLogsRes.ok ? fullLogsRes.rows : rawLogs);
        for (const inv of invRes.invoices) {
            const num = inv.details?.invoiceNumber?.trim() || "";
            const st = priorStats.get(num) ?? { count: 0, lastSentDateIst: null };
            if (
                evaluateInvoiceReminder(inv, settings, todayIst, {
                    priorSentCount: st.count,
                    lastSentDateIst: st.lastSentDateIst,
                })
            ) {
                eligibleInvoicesCount += 1;
            }
        }
    }

    const summary: ReminderDashboardSummary = {
        queuedWhatsappCount: logs.filter((l) => l.status === "queued_whatsapp").length,
        sentTodayCount: logs.filter(
            (l) => l.status === "sent" && l.sentDateIst === todayIst
        ).length,
        failedCount: logs.filter((l) => l.status === "failed").length,
        eligibleInvoicesCount,
    };

    return { ok: true, settings, logs, summary };
}

export async function updateReminderSettingsForUser(
    userId: string,
    payload: ReminderSettingsPayload
): Promise<
    | { ok: true; settings: ReminderSettings }
    | { ok: false; unavailable?: boolean; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Reminders storage is not configured on this server.",
        };
    }

    const cleanNote = payload.customNote.replace(/[\r\n]+/g, " ").trim().slice(0, 400);
    const { data, error } = await supabase
        .from("reminder_settings")
        .upsert(
            {
                user_id: userId,
                enabled: payload.enabled,
                email_enabled: payload.emailEnabled,
                whatsapp_enabled: payload.whatsappEnabled,
                remind_before_days: payload.remindBeforeDays,
                remind_on_due_date: payload.remindOnDueDate,
                overdue_interval_days: payload.overdueIntervalDays,
                max_reminders_per_invoice: payload.maxRemindersPerInvoice,
                custom_note: cleanNote,
                updated_at: new Date().toISOString(),
            },
            { onConflict: "user_id" }
        )
        .select("*")
        .single();

    if (error) {
        if (isMissingReminderSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Reminders database migration 0006_payment_reminders.sql has not been applied.",
            };
        }
        console.error("[billmint:reminders] update settings error:", error.message);
        return { ok: false, error: "Could not save reminder settings." };
    }

    return {
        ok: true,
        settings: mapSettingsRow(data as Record<string, unknown>),
    };
}

export async function updateReminderLogStatusForUser(
    userId: string,
    logId: string,
    status: "sent" | "dismissed"
): Promise<
    | { ok: true; log: ReminderLogEntry }
    | { ok: false; badRequest?: boolean; notFound?: boolean; unavailable?: boolean; error: string }
> {
    if (!isValidReminderLogId(logId)) {
        return { ok: false, badRequest: true, error: "Invalid reminder log ID." };
    }
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Reminders storage is not configured on this server.",
        };
    }

    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
        .from("reminder_logs")
        .update({
            status,
            sent_at: status === "sent" ? nowIso : null,
            error_message: status === "sent" ? null : undefined,
            updated_at: nowIso,
        })
        .eq("id", logId.trim())
        .eq("user_id", userId)
        .select("*")
        .maybeSingle();

    if (error) {
        if (isMissingReminderSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Reminders database migration 0006_payment_reminders.sql has not been applied.",
            };
        }
        console.error("[billmint:reminders] patch log error:", error.message);
        return { ok: false, error: "Could not update reminder status." };
    }
    if (!data) {
        return { ok: false, notFound: true, error: "Reminder log not found." };
    }

    return { ok: true, log: mapLogRow(data as Record<string, unknown>) };
}

export async function runRemindersForUser(
    userId: string,
    options: {
        invoiceNumber?: string;
        todayIst?: string;
        deadlineMs?: number;
        maxEmails?: number;
        respectEnabledFlag?: boolean;
        isPriority?: boolean;
    } = {}
): Promise<
    | {
          ok: true;
          createdCount: number;
          emailsSent: number;
          emailsFailed: number;
          whatsappQueued: number;
          telegramSent?: number;
          skippedCount: number;
          budgetExhausted?: boolean;
          logs: ReminderLogEntry[];
      }
    | { ok: false; unavailable?: boolean; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Reminders storage is not configured on this server.",
        };
    }

    const todayIst = options.todayIst ?? getTodayIstDateString();
    const deadlineMs = options.deadlineMs ?? Date.now() + 25_000;
    const maxEmails = Math.max(0, options.maxEmails ?? 20);
    const isPriority =
        options.isPriority !== undefined
            ? options.isPriority
            : hasTierAccess((await getEntitlementForUser(userId)).tier, "agency");

    const [settingsRes, invRes, priorLogsRes] = await Promise.all([
        supabase
            .from("reminder_settings")
            .select("*")
            .eq("user_id", userId)
            .maybeSingle(),
        fetchActiveUserInvoices(supabase, userId, options.invoiceNumber?.trim() || undefined),
        fetchAllPriorReminderLogs(supabase, userId),
    ]);

    if (settingsRes.error) {
        if (isMissingReminderSchemaError(settingsRes.error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Reminders database migration 0006_payment_reminders.sql has not been applied.",
            };
        }
        return { ok: false, error: "Could not load reminder settings." };
    }
    if (!invRes.ok) {
        return invRes;
    }
    if (!priorLogsRes.ok) {
        return priorLogsRes;
    }

    const settings = mapSettingsRow(
        (settingsRes.data as Record<string, unknown> | null) ?? null
    );
    if (options.respectEnabledFlag && !settings.enabled) {
        return {
            ok: true,
            createdCount: 0,
            emailsSent: 0,
            emailsFailed: 0,
            whatsappQueued: 0,
            skippedCount: 0,
            logs: [],
        };
    }

    const priorRows = priorLogsRes.rows as Array<{
        invoice_number?: unknown;
        channel?: unknown;
        sent_date_ist?: unknown;
        status?: unknown;
    }>;
    const priorStats = buildPriorLogStats(priorRows);
    const alreadyLoggedToday = new Set<string>();
    for (const r of priorRows) {
        const invNo = String(r.invoice_number ?? "").trim();
        const ch = String(r.channel ?? "").trim();
        const d = String(r.sent_date_ist ?? "").slice(0, 10);
        if (invNo && ch && d === todayIst) {
            alreadyLoggedToday.add(`${invNo}\0${ch}`);
        }
    }

    const targetFilter = options.invoiceNumber?.trim() || null;
    const candidates = targetFilter
        ? invRes.invoices.filter(
              (inv) => inv.details?.invoiceNumber?.trim() === targetFilter
          )
        : invRes.invoices;

    // Load active opt-in Telegram subscriptions tied strictly to ACTIVE, non-revoked links
    // (paginated past PostgREST 1,000-row cap; gracefully empty before migration 0018).
    const telegramSubsByInvoice = new Map<string, { chatIds: string[]; slug: string | null }>();
    if (isTelegramBotTokenConfigured()) {
        const TG_PAGE_SIZE = 500;
        for (let offset = 0; ; offset += TG_PAGE_SIZE) {
            const { data: tgRows, error: tgErr } = await supabase
                .from("telegram_subscriptions")
                .select("invoice_number, chat_id, invoice_payment_links!inner(slug, is_active, revoked_at)")
                .eq("workspace_owner_id", userId)
                .eq("is_active", true)
                .eq("invoice_payment_links.is_active", true)
                .is("invoice_payment_links.revoked_at", null)
                .order("id", { ascending: true })
                .range(offset, offset + TG_PAGE_SIZE - 1);
            if (tgErr || !Array.isArray(tgRows) || tgRows.length === 0) break;
            for (const row of tgRows as Array<Record<string, unknown>>) {
                const invKey = String(row.invoice_number ?? "").trim();
                const chat = String(row.chat_id ?? "").trim();
                if (!invKey || !chat) continue;
                const linkRel = row.invoice_payment_links as { slug?: unknown } | null | undefined;
                const slug = typeof linkRel?.slug === "string" ? linkRel.slug : null;
                const bucket = telegramSubsByInvoice.get(invKey) ?? { chatIds: [], slug };
                if (!bucket.chatIds.includes(chat)) bucket.chatIds.push(chat);
                if (!bucket.slug && slug) bucket.slug = slug;
                telegramSubsByInvoice.set(invKey, bucket);
            }
            if (tgRows.length < TG_PAGE_SIZE) break;
        }
    }

    let createdCount = 0;
    let emailsSent = 0;
    let emailsFailed = 0;
    let whatsappQueued = 0;
    let telegramSent = 0;
    let skippedCount = 0;
    let budgetExhausted = false;
    const createdLogs: ReminderLogEntry[] = [];

    for (const inv of candidates) {
        if (Date.now() >= deadlineMs - 1_000) {
            budgetExhausted = true;
            break;
        }
        const invNo = inv.details?.invoiceNumber?.trim() || "";
        if (!invNo) continue;

        const st = priorStats.get(invNo) ?? { count: 0, lastSentDateIst: null };
        const evaluation = evaluateInvoiceReminder(inv, settings, todayIst, {
            priorSentCount: st.count,
            lastSentDateIst: st.lastSentDateIst,
            forceManual: Boolean(targetFilter),
        });
        if (!evaluation) {
            skippedCount += 1;
            continue;
        }

        const channelsToRun: ReminderChannel[] = [];
        if (settings.whatsappEnabled) channelsToRun.push("whatsapp");
        if (settings.emailEnabled && evaluation.recipientEmail) {
            channelsToRun.push("email");
        }
        if (isTelegramBotTokenConfigured() && telegramSubsByInvoice.has(invNo)) {
            channelsToRun.push("telegram");
        }

        for (const channel of channelsToRun) {
            if (Date.now() >= deadlineMs - 1_000) {
                budgetExhausted = true;
                break;
            }
            if (alreadyLoggedToday.has(`${invNo}\0${channel}`)) {
                skippedCount += 1;
                continue;
            }
            if (channel === "email" && emailsSent + emailsFailed >= maxEmails) {
                skippedCount += 1;
                budgetExhausted = true;
                continue;
            }

            const nowIso = new Date().toISOString();
            const initialStatus: ReminderLogStatus =
                channel === "whatsapp" ? "queued_whatsapp" : "pending";
            const waUrl =
                channel === "whatsapp" && isSafeWhatsappUrl(evaluation.whatsappUrl)
                    ? evaluation.whatsappUrl
                    : null;

            const { data: inserted, error: insErr } = await supabase
                .from("reminder_logs")
                .insert({
                    user_id: userId,
                    invoice_number: evaluation.invoiceNumber,
                    client_name: evaluation.clientName,
                    recipient_email: evaluation.recipientEmail,
                    recipient_phone: evaluation.recipientPhone,
                    channel,
                    trigger_kind: evaluation.triggerKind,
                    days_delta: evaluation.daysDelta,
                    amount_due: evaluation.amountDue,
                    currency: evaluation.currency,
                    sent_date_ist: todayIst,
                    status: initialStatus,
                    message_text: evaluation.messageText,
                    whatsapp_url: waUrl,
                    attempts: channel === "email" ? 1 : 0,
                    is_priority: isPriority,
                    next_attempt_at:
                        channel === "email"
                            ? new Date(Date.now() + 5 * 60_000).toISOString()
                            : nowIso,
                    updated_at: nowIso,
                })
                .select("*")
                .single();

            if (insErr) {
                if (channel === "telegram" && insErr.code === "23514") {
                    // Pre-migration 0018 DB: reminder_logs_channel_check does not allow telegram yet.
                    continue;
                }
                if (insErr.code === "23505") {
                    alreadyLoggedToday.add(`${invNo}\0${channel}`);
                    skippedCount += 1;
                    continue;
                }
                if (isMissingReminderSchemaError(insErr)) {
                    return {
                        ok: false,
                        unavailable: true,
                        error: "Reminders database migration 0006_payment_reminders.sql has not been applied.",
                    };
                }
                console.error("[billmint:reminders] insert log error:", insErr.message);
                skippedCount += 1;
                continue;
            }

            alreadyLoggedToday.add(`${invNo}\0${channel}`);
            createdCount += 1;
            const logRow = inserted as Record<string, unknown>;

            if (channel === "telegram") {
                const subBucket = telegramSubsByInvoice.get(invNo);
                if (!subBucket || subBucket.chatIds.length === 0) {
                    continue;
                }
                const siteBase = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
                const paymentUrl =
                    subBucket.slug && siteBase && /^https?:\/\//i.test(siteBase)
                        ? `${siteBase}/i/${encodeURIComponent(subBucket.slug)}`
                        : null;
                let anySent = false;
                let lastErr: string | null = null;
                for (const chatId of subBucket.chatIds) {
                    const remainingMs = deadlineMs - Date.now();
                    if (remainingMs < 1_000) {
                        budgetExhausted = true;
                        lastErr = lastErr ?? "Reminder deadline exceeded before finishing Telegram batch.";
                        break;
                    }
                    const tgRes = await sendTelegramReminderViaBot({
                        chatId,
                        invoiceNumber: evaluation.invoiceNumber,
                        sellerName: evaluation.sellerName,
                        amountDueText: formatAmountDisplay(
                            evaluation.amountDue,
                            evaluation.currency
                        ),
                        dueDateText: evaluation.dueDateIst,
                        messageText: evaluation.messageText,
                        paymentUrl,
                        timeoutMs: Math.min(5_000, remainingMs),
                    });
                    if (tgRes.ok) {
                        anySent = true;
                        telegramSent += 1;
                    } else {
                        lastErr = tgRes.error;
                    }
                }
                const tgDoneIso = new Date().toISOString();
                const { data: updated } = await supabase
                    .from("reminder_logs")
                    .update({
                        status: anySent ? "sent" : "failed",
                        sent_at: anySent ? tgDoneIso : null,
                        attempts: 1,
                        error_message: anySent ? null : lastErr ?? "Telegram dispatch failed.",
                        updated_at: tgDoneIso,
                    })
                    .eq("id", String(logRow.id))
                    .select("*")
                    .maybeSingle();
                createdLogs.push(mapLogRow((updated as Record<string, unknown>) ?? logRow));
                continue;
            }

            if (channel === "whatsapp") {
                if (!isWhatsappCloudApiConfigured()) {
                    whatsappQueued += 1;
                    createdLogs.push(mapLogRow(logRow));
                    continue;
                }
                const waRemainingMs = Math.max(2_000, Math.min(12_000, deadlineMs - Date.now()));
                const waRes = await sendWhatsappReminderViaCloudApi({
                    phone: evaluation.recipientPhone,
                    clientName: evaluation.clientName,
                    invoiceNumber: evaluation.invoiceNumber,
                    amountDueText: formatAmountDisplay(
                        evaluation.amountDue,
                        evaluation.currency
                    ),
                    dueDateText: evaluation.dueDateIst,
                    sellerName: evaluation.sellerName,
                    messageText: evaluation.messageText,
                    timeoutMs: waRemainingMs,
                });
                const waDoneIso = new Date().toISOString();
                if (waRes.ok) {
                    const { data: updated } = await supabase
                        .from("reminder_logs")
                        .update({
                            status: "sent",
                            sent_at: waDoneIso,
                            attempts: 1,
                            error_message: null,
                            updated_at: waDoneIso,
                        })
                        .eq("id", String(logRow.id))
                        .select("*")
                        .maybeSingle();
                    createdLogs.push(mapLogRow((updated as Record<string, unknown>) ?? logRow));
                    continue;
                }
                // Graceful fallback: keep row queued_whatsapp with wa.me link so manual send remains available.
                whatsappQueued += 1;
                const { data: updated } = await supabase
                    .from("reminder_logs")
                    .update({
                        status: "queued_whatsapp",
                        attempts: 1,
                        error_message: waRes.error,
                        updated_at: waDoneIso,
                    })
                    .eq("id", String(logRow.id))
                    .select("*")
                    .maybeSingle();
                createdLogs.push(mapLogRow((updated as Record<string, unknown>) ?? logRow));
                continue;
            }

            const emailRes = await sendPaymentReminderEmailFromServer({
                to: evaluation.recipientEmail!,
                invoiceNumber: evaluation.invoiceNumber,
                sellerName: evaluation.sellerName,
                clientName: evaluation.clientName,
                amountDueText: formatAmountDisplay(
                    evaluation.amountDue,
                    evaluation.currency
                ),
                dueDateText: evaluation.dueDateIst,
                statusLabel: formatTriggerLabel(evaluation.triggerKind),
                messageText: evaluation.messageText,
            });

            const doneIso = new Date().toISOString();
            if (emailRes.sent) {
                emailsSent += 1;
                const { data: updated } = await supabase
                    .from("reminder_logs")
                    .update({
                        status: "sent",
                        sent_at: doneIso,
                        error_message: null,
                        updated_at: doneIso,
                    })
                    .eq("id", String(logRow.id))
                    .select("*")
                    .maybeSingle();
                createdLogs.push(mapLogRow((updated as Record<string, unknown>) ?? logRow));
            } else {
                emailsFailed += 1;
                const backoffMin = EMAIL_RETRY_BACKOFF_MINUTES[0];
                const nextAttemptIso = new Date(
                    Date.now() + backoffMin * 60_000
                ).toISOString();
                const { data: updated } = await supabase
                    .from("reminder_logs")
                    .update({
                        status: "failed",
                        error_message: emailRes.error ?? "Email dispatch failed.",
                        next_attempt_at: nextAttemptIso,
                        updated_at: doneIso,
                    })
                    .eq("id", String(logRow.id))
                    .select("*")
                    .maybeSingle();
                createdLogs.push(mapLogRow((updated as Record<string, unknown>) ?? logRow));
            }
        }
    }

    return {
        ok: true,
        createdCount,
        emailsSent,
        emailsFailed,
        whatsappQueued,
        telegramSent,
        skippedCount,
        budgetExhausted,
        logs: createdLogs,
    };
}

export async function runDueRemindersCron(
    overrideRunDate?: string,
    options: { deadlineMs?: number } = {}
): Promise<
    | {
          ok: true;
          runDate: string;
          usersScanned: number;
          remindersCreated: number;
          emailsSent: number;
          emailsFailed: number;
          emailsRetried: number;
          whatsappQueued: number;
          skippedNotPro: number;
          hasMoreWork: boolean;
      }
    | { ok: false; unavailable?: boolean; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Reminders storage is not configured on this server.",
        };
    }

    const runDate = overrideRunDate ?? getTodayIstDateString();
    const deadlineMs = options.deadlineMs ?? Date.now() + CRON_DEFAULT_BUDGET_MS;

    const { data: cursorData, error: cursorErr } = await supabase
        .from("reminder_cron_cursors")
        .select("cursor_user_id, pro_limited_runs")
        .eq("job_name", REMINDERS_CRON_JOB_NAME)
        .maybeSingle();

    if (cursorErr) {
        if (isMissingReminderSchemaError(cursorErr)) {
            return {
                ok: false,
                unavailable: true,
                error: "Reminders database migration 0006_payment_reminders.sql has not been applied.",
            };
        }
        return { ok: false, error: "Could not read reminder cron cursor." };
    }

    let cursorUserId =
        typeof (cursorData as { cursor_user_id?: unknown } | null)?.cursor_user_id ===
        "string"
            ? ((cursorData as { cursor_user_id: string }).cursor_user_id || null)
            : null;
    let proLimitedRuns =
        Number(
            (cursorData as { pro_limited_runs?: unknown } | null)?.pro_limited_runs ?? 0
        ) || 0;

    let usersScanned = 0;
    let remindersCreated = 0;
    let emailsSent = 0;
    let emailsFailed = 0;
    let emailsRetried = 0;
    let whatsappQueued = 0;
    let telegramSent = 0;
    let skippedNotPro = 0;
    let hasMoreWork = false;
    let wrappedAround = false;

    let scanStoppedByLimit = false;
    while (
        usersScanned < MAX_CRON_USERS_PER_RUN &&
        Date.now() < deadlineMs - 2_000
    ) {
        let query = supabase
            .from("reminder_settings")
            .select("user_id")
            .eq("enabled", true)
            .order("user_id", { ascending: true })
            .limit(CRON_USER_PAGE_SIZE);

        if (cursorUserId) {
            query = query.gt("user_id", cursorUserId);
        }

        const { data: page, error: pageErr } = await query;
        if (pageErr) {
            if (isMissingReminderSchemaError(pageErr)) {
                return {
                    ok: false,
                    unavailable: true,
                    error: "Reminders database migration 0006_payment_reminders.sql has not been applied.",
                };
            }
            return { ok: false, error: "Could not scan enabled reminder accounts." };
        }

        const rows = (page ?? []) as Array<{ user_id: string }>;
        if (rows.length === 0) {
            if (cursorUserId && !wrappedAround) {
                cursorUserId = null;
                wrappedAround = true;
                continue;
            }
            cursorUserId = null;
            proLimitedRuns = 0;
            break;
        }

        for (const row of rows) {
            if (
                usersScanned >= MAX_CRON_USERS_PER_RUN ||
                Date.now() >= deadlineMs - 2_000
            ) {
                hasMoreWork = true;
                break;
            }
            usersScanned += 1;
            const prevCursorUserId = cursorUserId;
            const userId = row.user_id;
            cursorUserId = userId;

            const entitlement = await getEntitlementForUser(userId);
            if (!hasTierAccess(entitlement.tier, "pro")) {
                skippedNotPro += 1;
                proLimitedRuns += 1;
                if (proLimitedRuns >= MAX_PRO_LIMITED_RUNS_BEFORE_REVISIT) {
                    proLimitedRuns = 0;
                }
                continue;
            }

            const remainingEmails = Math.max(
                0,
                MAX_CRON_EMAILS_PER_RUN - (emailsSent + emailsFailed)
            );
            const runRes = await runRemindersForUser(userId, {
                todayIst: runDate,
                deadlineMs,
                maxEmails: remainingEmails,
                respectEnabledFlag: true,
                isPriority: hasTierAccess(entitlement.tier, "agency"),
            });
            if (runRes.ok) {
                remindersCreated += runRes.createdCount;
                emailsSent += runRes.emailsSent;
                emailsFailed += runRes.emailsFailed;
                whatsappQueued += runRes.whatsappQueued;
                telegramSent += runRes.telegramSent ?? 0;
                if (runRes.budgetExhausted) {
                    // Rewind cursor before this user so the continuation hop finishes their remaining emails.
                    cursorUserId = prevCursorUserId;
                    hasMoreWork = true;
                    break;
                }
            }
        }

        if (hasMoreWork) break;
        if (rows.length < CRON_USER_PAGE_SIZE) {
            cursorUserId = null;
            proLimitedRuns = 0;
            break;
        }
        scanStoppedByLimit =
            usersScanned >= MAX_CRON_USERS_PER_RUN ||
            Date.now() >= deadlineMs - 2_000;
    }
    if (scanStoppedByLimit && cursorUserId !== null) {
        hasMoreWork = true;
    }

    // Retry eligible failed email reminders within remaining budget
    const remainingRetryBudget = Math.max(
        0,
        MAX_CRON_EMAILS_PER_RUN - (emailsSent + emailsFailed)
    );
    if (remainingRetryBudget > 0 && Date.now() < deadlineMs - 2_000) {
        const nowIso = new Date().toISOString();
        const { data: retryRows } = await supabase
            .from("reminder_logs")
            .select("*")
            .eq("channel", "email")
            .in("status", ["pending", "failed"])
            .lt("attempts", MAX_EMAIL_ATTEMPTS)
            .lte("next_attempt_at", nowIso)
            .order("is_priority", { ascending: false })
            .order("next_attempt_at", { ascending: true })
            .limit(remainingRetryBudget);

        for (const raw of (retryRows ?? []) as Array<Record<string, unknown>>) {
            if (Date.now() >= deadlineMs - 1_500) {
                hasMoreWork = true;
                break;
            }
            const log = mapLogRow(raw);
            if (!log.recipientEmail) continue;
            const ent = await getEntitlementForUser(log.userId);
            if (!hasTierAccess(ent.tier, "pro")) continue;

            const { data: currentInvRow } = await supabase
                .from("cloud_invoices")
                .select("invoice_data, deleted_at")
                .eq("user_id", log.userId)
                .eq("invoice_number", log.invoiceNumber)
                .maybeSingle();
            const currentInv =
                currentInvRow && !(currentInvRow as { deleted_at?: unknown }).deleted_at
                    ? ((currentInvRow as { invoice_data?: unknown }).invoice_data as
                          | InvoiceType
                          | undefined)
                    : undefined;
            if (!currentInv || getOutstandingAmount(currentInv) <= 0.01) {
                await supabase
                    .from("reminder_logs")
                    .update({
                        status: "dismissed",
                        error_message: !currentInv
                            ? "Retry cancelled: invoice was deleted."
                            : "Retry cancelled: invoice is already paid.",
                        updated_at: new Date().toISOString(),
                    })
                    .eq("id", log.id);
                continue;
            }

            const currentOutstanding = getOutstandingAmount(currentInv);
            const currentCurrency = String(currentInv.details?.currency || log.currency || "INR");
            const currentAmountDueText = formatAmountDisplay(currentOutstanding, currentCurrency);
            const nextAttemptCount = log.attempts + 1;
            const leaseUntilIso = new Date(Date.now() + 5 * 60_000).toISOString();
            const { data: claimed } = await supabase
                .from("reminder_logs")
                .update({
                    attempts: nextAttemptCount,
                    next_attempt_at: leaseUntilIso,
                    updated_at: new Date().toISOString(),
                })
                .eq("id", log.id)
                .in("status", ["pending", "failed"])
                .eq("attempts", log.attempts)
                .select("id")
                .maybeSingle();
            if (!claimed) continue;

            const retryMessage =
                currentOutstanding !== log.amountDue
                    ? `Friendly reminder: ${currentAmountDueText} is currently pending for invoice ${log.invoiceNumber}. Please settle at your convenience.`
                    : log.messageText;
            const emailRes = await sendPaymentReminderEmailFromServer({
                to: log.recipientEmail,
                invoiceNumber: log.invoiceNumber,
                sellerName: currentInv.sender?.name?.trim() || "BillMint User",
                clientName: currentInv.receiver?.name?.trim() || log.clientName,
                amountDueText: currentAmountDueText,
                dueDateText: log.sentDateIst,
                statusLabel: formatTriggerLabel(log.triggerKind),
                messageText: retryMessage,
            });
            emailsRetried += 1;
            const doneIso = new Date().toISOString();
            if (emailRes.sent) {
                emailsSent += 1;
                const { error: sentUpdErr } = await supabase
                    .from("reminder_logs")
                    .update({
                        status: "sent",
                        amount_due: currentOutstanding,
                        attempts: nextAttemptCount,
                        sent_at: doneIso,
                        error_message: null,
                        updated_at: doneIso,
                    })
                    .eq("id", log.id);
                if (sentUpdErr) {
                    console.error("[billmint:reminders] failed to mark retry sent:", log.id, sentUpdErr.message);
                }
            } else {
                emailsFailed += 1;
                const backoffIdx = Math.min(
                    EMAIL_RETRY_BACKOFF_MINUTES.length - 1,
                    nextAttemptCount - 1
                );
                const nextIso = new Date(
                    Date.now() + EMAIL_RETRY_BACKOFF_MINUTES[backoffIdx] * 60_000
                ).toISOString();
                const { error: failUpdErr } = await supabase
                    .from("reminder_logs")
                    .update({
                        status: "failed",
                        amount_due: currentOutstanding,
                        attempts: nextAttemptCount,
                        error_message: emailRes.error ?? "Email retry failed.",
                        next_attempt_at: nextIso,
                        updated_at: doneIso,
                    })
                    .eq("id", log.id);
                if (failUpdErr) {
                    console.error("[billmint:reminders] failed to mark retry failed:", log.id, failUpdErr.message);
                }
            }
        }
    }

    await supabase.from("reminder_cron_cursors").upsert(
        {
            job_name: REMINDERS_CRON_JOB_NAME,
            cursor_user_id: cursorUserId,
            pro_limited_runs: proLimitedRuns,
            updated_at: new Date().toISOString(),
        },
        { onConflict: "job_name" }
    );

    if (
        isTelegramConfigured() &&
        (remindersCreated > 0 || emailsSent > 0 || emailsFailed > 0 || whatsappQueued > 0 || telegramSent > 0)
    ) {
        const digestLines = [
            `BillMint Reminders Digest (${runDate})${hasMoreWork ? " [partial batch]" : ""}`,
            `Users scanned: ${usersScanned}`,
            `Reminders created: ${remindersCreated}`,
            `Emails sent: ${emailsSent} | failed: ${emailsFailed} | retried: ${emailsRetried}`,
            `WhatsApp queued (wa.me): ${whatsappQueued} | Telegram sent: ${telegramSent}`,
        ];
        void sendTelegramMessage(digestLines.join("\n"), { timeoutMs: 4000 }).catch(
            () => undefined
        );
    }

    return {
        ok: true,
        runDate,
        usersScanned,
        remindersCreated,
        emailsSent,
        emailsFailed,
        emailsRetried,
        whatsappQueued,
        skippedNotPro,
        hasMoreWork,
    };
}
