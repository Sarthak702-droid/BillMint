import { z } from "zod/v3";

import { hasTierAccess } from "@/lib/plans";
import {
    getTodayIstDateString,
    type RecurringFrequency,
    type RecurringSchedule,
    type RecurringStatus,
} from "@/lib/recurring";
import {
    RecurringScheduleCreateSchema,
    RecurringScheduleUpdateSchema,
} from "@/lib/schemas";
import { getEntitlementForUser } from "@/lib/server/proLicense";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { sendInvoiceEmailFromServer } from "@/services/invoice/server/sendPdfToEmailService";
import type { InvoiceType } from "@/types";

export type RecurringCreatePayload = z.infer<typeof RecurringScheduleCreateSchema>;
export type RecurringUpdatePayload = z.infer<typeof RecurringScheduleUpdateSchema>;

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SCHEDULES_PER_USER = 100;
const MAX_CRON_SCHEDULES_PER_RUN = 500;
const MAX_CRON_GENERATIONS_PER_RUN = 400;
const MAX_CRON_EMAILS_PER_RUN = 50;
const CRON_DEFAULT_BUDGET_MS = 40_000;
const CRON_PAGE_SIZE = 100;
const MAX_CRON_PAGES = 20;
const MAX_CATCHUP_PER_SCHEDULE = 12;
const MAX_PRO_LIMITED_RUNS_BEFORE_REVISIT = 5;
const MAX_EMAIL_ATTEMPTS = 5;
const EMAIL_RETRY_BACKOFF_MINUTES = [5, 15, 60, 240, 720];
const RECURRING_CRON_JOB_NAME = "recurring_daily";

export function isValidScheduleId(id: string): boolean {
    return UUID_REGEX.test(id.trim());
}

function sanitizeRecurringTemplateInvoice(tpl: InvoiceType): InvoiceType {
    const cloned = JSON.parse(JSON.stringify(tpl)) as InvoiceType;
    if (cloned.details) {
        delete cloned.details.syncCollisionKey;
        delete cloned.details.clientInvoiceId;
        delete cloned.details.recurringScheduleId;
    }
    return cloned;
}

function isMissingRecurringSchemaError(error: {
    code?: string;
    message?: string;
}): boolean {
    const msg = error.message ?? "";
    return (
        error.code === "42P01" ||
        error.code === "42883" ||
        error.code === "PGRST205" ||
        error.code === "PGRST202" ||
        msg.includes("recurring_schedules") ||
        msg.includes("recurring_cron_cursors") ||
        msg.includes("recurring_email_outbox") ||
        msg.includes("claim_and_generate_recurring_invoice") ||
        msg.includes("create_recurring_schedule_safe") ||
        msg.includes("update_recurring_schedule_safe")
    );
}

function mapScheduleRow(row: Record<string, unknown>): RecurringSchedule {
    return {
        id: String(row.id ?? ""),
        userId: String(row.user_id ?? ""),
        clientName: String(row.client_name ?? ""),
        clientEmail:
            typeof row.client_email === "string" && row.client_email.trim()
                ? row.client_email.trim()
                : null,
        frequency: (row.frequency as RecurringFrequency) ?? "monthly",
        invoicePrefix: String(row.invoice_prefix ?? "RET"),
        nextSequence: Number(row.next_sequence ?? 1) || 1,
        dueDaysAfterIssue: Number(row.due_days_after_issue ?? 15) || 0,
        nextRunDate: String(row.next_run_date ?? "").slice(0, 10),
        lastRunDate:
            typeof row.last_run_date === "string" && row.last_run_date
                ? row.last_run_date.slice(0, 10)
                : null,
        endDate:
            typeof row.end_date === "string" && row.end_date
                ? row.end_date.slice(0, 10)
                : null,
        status: (row.status as RecurringStatus) ?? "active",
        autoEmail: Boolean(row.auto_email),
        templateInvoice: (row.template_invoice ?? {}) as InvoiceType,
        generatedCount: Number(row.generated_count ?? 0) || 0,
        lastGeneratedInvoiceNumber:
            typeof row.last_generated_invoice_number === "string" &&
            row.last_generated_invoice_number
                ? row.last_generated_invoice_number
                : null,
        version: Number(row.version ?? 1) || 1,
        createdAt: String(row.created_at ?? ""),
        updatedAt: String(row.updated_at ?? ""),
    };
}

export type RecurringListResult =
    | { ok: true; schedules: RecurringSchedule[] }
    | { ok: false; unavailable?: boolean; error: string };

export type RecurringSingleResult =
    | { ok: true; schedule: RecurringSchedule }
    | {
          ok: false;
          notFound?: boolean;
          badRequest?: boolean;
          unavailable?: boolean;
          error: string;
      };

export type RecurringTriggerResult =
    | {
          ok: true;
          schedule: RecurringSchedule;
          generatedInvoice: InvoiceType;
          invoiceNumber: string;
          outboxId?: string | null;
          emailSent?: boolean;
      }
    | {
          ok: false;
          notFound?: boolean;
          conflict?: boolean;
          unavailable?: boolean;
          error: string;
      };

export async function listRecurringSchedulesForUser(
    userId: string
): Promise<RecurringListResult> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Recurring schedules storage is not configured on this server.",
        };
    }

    const { data, error } = await supabase
        .from("recurring_schedules")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(MAX_SCHEDULES_PER_USER);

    if (error) {
        if (isMissingRecurringSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Recurring invoices migration 0004_recurring_invoices.sql has not been applied.",
            };
        }
        console.error("[billmint:recurring] list error:", error.message);
        return { ok: false, error: "Could not load recurring schedules." };
    }

    return {
        ok: true,
        schedules: ((data ?? []) as Array<Record<string, unknown>>).map(
            mapScheduleRow
        ),
    };
}

export async function createRecurringScheduleForUser(
    userId: string,
    payload: RecurringCreatePayload
): Promise<RecurringSingleResult> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Recurring schedules storage is not configured on this server.",
        };
    }

    if (payload.endDate && payload.endDate < payload.nextRunDate) {
        return {
            ok: false,
            badRequest: true,
            error: "End date must be on or after the next run date.",
        };
    }

    const tpl = sanitizeRecurringTemplateInvoice(payload.templateInvoice as InvoiceType);
    const clientName = tpl.receiver?.name?.trim() || "Retainer Client";
    const clientEmail = tpl.receiver?.email?.trim() || null;

    const { data, error } = await supabase.rpc(
        "create_recurring_schedule_safe",
        {
            p_user_id: userId,
            p_client_name: clientName,
            p_client_email: clientEmail,
            p_frequency: payload.frequency,
            p_invoice_prefix: payload.invoicePrefix.trim(),
            p_next_sequence: payload.nextSequence,
            p_due_days_after_issue: payload.dueDaysAfterIssue,
            p_next_run_date: payload.nextRunDate,
            p_end_date: payload.endDate ?? null,
            p_auto_email: payload.autoEmail,
            p_template_invoice: tpl,
            p_max_per_user: MAX_SCHEDULES_PER_USER,
        }
    );

    if (error) {
        if (isMissingRecurringSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Recurring invoices migration 0004_recurring_invoices.sql has not been applied.",
            };
        }
        console.error("[billmint:recurring] create error:", error.message);
        return { ok: false, error: "Could not create recurring schedule." };
    }

    const row = (Array.isArray(data) ? data[0] : data) as
        | {
              created?: boolean;
              error_code?: string | null;
              schedule_row?: Record<string, unknown> | null;
          }
        | undefined;

    if (!row?.created || !row.schedule_row) {
        if (row?.error_code === "limit_exceeded") {
            return {
                ok: false,
                badRequest: true,
                error: `You can create up to ${MAX_SCHEDULES_PER_USER} recurring schedules per account.`,
            };
        }
        if (row?.error_code === "invalid_dates") {
            return {
                ok: false,
                badRequest: true,
                error: "End date must be on or after the next run date.",
            };
        }
        return { ok: false, error: "Could not create recurring schedule." };
    }

    return { ok: true, schedule: mapScheduleRow(row.schedule_row) };
}

export async function updateRecurringScheduleForUser(
    userId: string,
    scheduleId: string,
    patch: RecurringUpdatePayload
): Promise<RecurringSingleResult> {
    if (!isValidScheduleId(scheduleId)) {
        return { ok: false, badRequest: true, error: "Invalid schedule ID." };
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Recurring schedules storage is not configured on this server.",
        };
    }

    const hasTemplateUpdate = patch.templateInvoice !== undefined;
    const tpl = hasTemplateUpdate
        ? sanitizeRecurringTemplateInvoice(patch.templateInvoice as InvoiceType)
        : null;
    const clientName = tpl ? tpl.receiver?.name?.trim() || "Retainer Client" : null;
    const clientEmail = tpl ? tpl.receiver?.email?.trim() || null : null;

    const { data, error } = await supabase.rpc(
        "update_recurring_schedule_safe",
        {
            p_schedule_id: scheduleId,
            p_user_id: userId,
            p_frequency: patch.frequency ?? null,
            p_invoice_prefix:
                patch.invoicePrefix !== undefined ? patch.invoicePrefix.trim() : null,
            p_next_sequence: patch.nextSequence ?? null,
            p_due_days_after_issue: patch.dueDaysAfterIssue ?? null,
            p_next_run_date: patch.nextRunDate ?? null,
            p_set_end_date: patch.endDate !== undefined,
            p_end_date: patch.endDate ?? null,
            p_status: patch.status ?? null,
            p_auto_email: patch.autoEmail ?? null,
            p_template_invoice: tpl,
            p_client_name: clientName,
            p_set_client_email: hasTemplateUpdate,
            p_client_email: clientEmail,
        }
    );

    if (error) {
        if (isMissingRecurringSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Recurring invoices migration 0004_recurring_invoices.sql has not been applied.",
            };
        }
        console.error("[billmint:recurring] update error:", error.message);
        return { ok: false, error: "Could not update recurring schedule." };
    }

    const row = (Array.isArray(data) ? data[0] : data) as
        | {
              updated?: boolean;
              error_code?: string | null;
              schedule_row?: Record<string, unknown> | null;
          }
        | undefined;

    if (!row?.updated || !row.schedule_row) {
        if (row?.error_code === "not_found") {
            return { ok: false, notFound: true, error: "Recurring schedule not found." };
        }
        if (row?.error_code === "invalid_dates") {
            return {
                ok: false,
                badRequest: true,
                error: "End date must be on or after the next run date.",
            };
        }
        return { ok: false, error: "Could not update recurring schedule." };
    }

    return { ok: true, schedule: mapScheduleRow(row.schedule_row) };
}

export async function deleteRecurringScheduleForUser(
    userId: string,
    scheduleId: string
): Promise<{
    ok: boolean;
    notFound?: boolean;
    badRequest?: boolean;
    unavailable?: boolean;
    error?: string;
}> {
    if (!isValidScheduleId(scheduleId)) {
        return { ok: false, badRequest: true, error: "Invalid schedule ID." };
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Recurring schedules storage is not configured on this server.",
        };
    }

    const { data, error } = await supabase
        .from("recurring_schedules")
        .delete()
        .eq("id", scheduleId)
        .eq("user_id", userId)
        .select("id")
        .maybeSingle();

    if (error) {
        if (isMissingRecurringSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Recurring invoices migration 0004_recurring_invoices.sql has not been applied.",
            };
        }
        console.error("[billmint:recurring] delete error:", error.message);
        return { ok: false, error: "Could not delete recurring schedule." };
    }

    if (!data) {
        return { ok: false, notFound: true, error: "Recurring schedule not found." };
    }

    return { ok: true };
}

async function generateOneOccurrence(
    schedule: RecurringSchedule,
    issueDateStr: string,
    allowManual: boolean
): Promise<RecurringTriggerResult> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Recurring schedules storage is not configured on this server.",
        };
    }

    const nowMs = Date.now();
    const { data, error } = await supabase.rpc(
        "claim_and_generate_recurring_invoice",
        {
            p_schedule_id: schedule.id,
            p_user_id: schedule.userId,
            p_expected_run_date: schedule.nextRunDate,
            p_expected_version: schedule.version ?? 1,
            p_allow_manual: allowManual,
            p_client_updated_at_ms: nowMs,
            p_issue_date: issueDateStr,
        }
    );

    if (error) {
        if (isMissingRecurringSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Recurring invoices migration 0004_recurring_invoices.sql has not been applied.",
            };
        }
        console.error(
            "[billmint:recurring] claim_and_generate_recurring_invoice error:",
            error.message
        );
        return { ok: false, error: "Could not generate recurring invoice." };
    }

    const row = (Array.isArray(data) ? data[0] : data) as
        | {
              claimed?: boolean;
              schedule_row?: Record<string, unknown> | null;
              generated_invoice_number?: string | null;
              generated_invoice_data?: InvoiceType | null;
              outbox_id?: string | null;
          }
        | undefined;

    if (
        !row?.claimed ||
        !row.schedule_row ||
        !row.generated_invoice_number ||
        !row.generated_invoice_data
    ) {
        const latest = row?.schedule_row ? mapScheduleRow(row.schedule_row) : null;
        if (latest?.endDate && issueDateStr > latest.endDate) {
            return {
                ok: false,
                conflict: true,
                error: `Schedule end date (${latest.endDate}) has passed.`,
            };
        }
        return {
            ok: false,
            conflict: true,
            error: "Recurring schedule was paused, updated, or already processed concurrently.",
        };
    }

    const updatedSchedule = mapScheduleRow(row.schedule_row);
    const finalNumber = row.generated_invoice_number;
    const generatedInvoice = row.generated_invoice_data;

    return {
        ok: true,
        schedule: updatedSchedule,
        generatedInvoice,
        invoiceNumber: finalNumber,
        outboxId: typeof row.outbox_id === "string" ? row.outbox_id : null,
    };
}

type OutboxDeliveryItem = {
    id: string;
    invoice_number: string;
    recipient_email: string;
    invoice_data: InvoiceType;
    attempts: number;
};

async function deliverOutboxEmail(
    item: OutboxDeliveryItem,
    deadlineMs?: number
): Promise<{ sent: boolean; deferred?: boolean; retryableError?: boolean; skipped?: boolean; failed?: boolean }> {
    const supabase = getSupabaseAdmin();
    if (!supabase) return { sent: false, failed: true };

    // Briefly advance next_attempt_at as a lease conditional on due time so
    // overlapping cron workers cannot acquire and duplicate the same email.
    const nowIso = new Date().toISOString();
    const leaseUntil = new Date(Date.now() + 2 * 60_000).toISOString();
    const { data: leased, error: leaseErr } = await supabase
        .from("recurring_email_outbox")
        .update({
            next_attempt_at: leaseUntil,
            updated_at: nowIso,
        })
        .eq("id", item.id)
        .eq("status", "pending")
        .lte("next_attempt_at", nowIso)
        .select("id")
        .maybeSingle();

    if (leaseErr) {
        console.error(
            "[billmint:recurring-outbox] lease update error:",
            leaseErr.message
        );
        return { sent: false, retryableError: true };
    }
    if (!leased) {
        return { sent: false, skipped: true };
    }

    const emailOutcome = await sendInvoiceEmailFromServer(
        item.invoice_data,
        item.recipient_email,
        deadlineMs !== undefined ? { deadlineMs } : undefined
    );

    const nextAttempts = Math.max(0, Math.trunc(item.attempts)) + 1;
    const backoffMinutes =
        EMAIL_RETRY_BACKOFF_MINUTES[
            Math.min(
                Math.max(0, Math.trunc(item.attempts)),
                EMAIL_RETRY_BACKOFF_MINUTES.length - 1
            )
        ];
    const nextRetryAt = new Date(
        Date.now() + backoffMinutes * 60_000
    ).toISOString();

    const db = supabase;
    async function persistOutboxStatus(
        patchFields: Record<string, unknown>
    ): Promise<boolean> {
        for (let attempt = 0; attempt < 3; attempt += 1) {
            const { error } = await db
                .from("recurring_email_outbox")
                .update(patchFields)
                .eq("id", item.id);
            if (!error) return true;
            console.error(
                `[billmint:recurring-outbox] status update attempt ${attempt + 1} failed:`,
                error.message
            );
            if (attempt < 2) {
                await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
            }
        }
        return false;
    }

    if (emailOutcome.deferred) {
        // Deadline expired before SMTP was attempted — release lease without consuming an attempt.
        await persistOutboxStatus({
            next_attempt_at: nowIso,
            updated_at: new Date().toISOString(),
        });
        return { sent: false, deferred: true };
    }

    if (emailOutcome.sent) {
        const persisted = await persistOutboxStatus({
            status: "sent",
            attempts: nextAttempts,
            last_error: null,
            sent_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        });
        if (!persisted) {
            return { sent: false, failed: true };
        }
        return { sent: true };
    }

    const exhausted = nextAttempts >= MAX_EMAIL_ATTEMPTS;
    const persisted = await persistOutboxStatus({
        status: exhausted ? "failed" : "pending",
        attempts: nextAttempts,
        last_error:
            emailOutcome.skippedReason ??
            emailOutcome.error ??
            "Failed to send recurring invoice email.",
        next_attempt_at: nextRetryAt,
        updated_at: new Date().toISOString(),
    });
    if (!persisted) {
        return { sent: false, failed: true };
    }

    if (emailOutcome.skippedReason) {
        return { sent: false, skipped: true };
    }
    return { sent: false, failed: true };
}

export async function triggerRecurringScheduleNowForUser(
    userId: string,
    scheduleId: string
): Promise<RecurringTriggerResult> {
    if (!isValidScheduleId(scheduleId)) {
        return { ok: false, notFound: true, error: "Invalid schedule ID." };
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Recurring schedules storage is not configured on this server.",
        };
    }

    const { data: row, error } = await supabase
        .from("recurring_schedules")
        .select("*")
        .eq("id", scheduleId)
        .eq("user_id", userId)
        .maybeSingle();

    if (error) {
        if (isMissingRecurringSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Recurring invoices migration 0004_recurring_invoices.sql has not been applied.",
            };
        }
        console.error("[billmint:recurring] fetch trigger error:", error.message);
        return { ok: false, error: "Could not load recurring schedule." };
    }

    if (!row) {
        return { ok: false, notFound: true, error: "Recurring schedule not found." };
    }

    const schedule = mapScheduleRow(row as Record<string, unknown>);
    if (schedule.status !== "active") {
        return {
            ok: false,
            conflict: true,
            error: `Cannot generate from a ${schedule.status} schedule. Resume it first.`,
        };
    }

    const issueDate = getTodayIstDateString();
    const res = await generateOneOccurrence(schedule, issueDate, true);
    if (!res.ok) return res;

    let emailSent: boolean | undefined;
    const recipient =
        res.generatedInvoice.receiver?.email?.trim() || res.schedule.clientEmail;
    if (res.outboxId && recipient) {
        const delivery = await deliverOutboxEmail({
            id: res.outboxId,
            invoice_number: res.invoiceNumber,
            recipient_email: recipient,
            invoice_data: res.generatedInvoice,
            attempts: 0,
        });
        if (delivery.sent) {
            emailSent = true;
        } else if (delivery.failed) {
            emailSent = false;
        }
    }

    return {
        ...res,
        emailSent,
    };
}

export type RecurringCronSummary = {
    ok: true;
    runDate: string;
    scanned: number;
    generated: number;
    emailsSent: number;
    emailsFailed: number;
    emailsRetried: number;
    skippedNotPro: number;
    errors: number;
    budgetExhausted: boolean;
    hasMoreWork: boolean;
    generatedInvoices: Array<{
        scheduleId: string;
        userId: string;
        invoiceNumber: string;
        emailSent?: boolean;
    }>;
};

type CronCursor = {
    nextRunDate: string;
    id: string;
};

function isPastCursor(candidate: CronCursor, boundary: CronCursor): boolean {
    if (candidate.nextRunDate > boundary.nextRunDate) return true;
    if (candidate.nextRunDate < boundary.nextRunDate) return false;
    return candidate.id > boundary.id;
}

async function saveCronCursor(
    cursor: CronCursor | null,
    proLimitedRuns: number
): Promise<void> {
    const supabase = getSupabaseAdmin();
    if (!supabase) return;
    await supabase
        .from("recurring_cron_cursors")
        .upsert(
            {
                job_name: RECURRING_CRON_JOB_NAME,
                cursor_next_run_date: cursor?.nextRunDate ?? null,
                cursor_id: cursor?.id ?? null,
                pro_limited_runs: Math.max(0, Math.trunc(proLimitedRuns)),
                updated_at: new Date().toISOString(),
            },
            { onConflict: "job_name" }
        )
        .then(({ error }) => {
            if (error) {
                console.error(
                    "[billmint:recurring-cron] save cursor error:",
                    error.message
                );
            }
        });
}

export async function runDueRecurringCron(
    todayOverride?: string,
    options?: {
        deadlineMs?: number;
        maxGenerations?: number;
        maxEmails?: number;
    }
): Promise<
    | RecurringCronSummary
    | { ok: false; unavailable?: boolean; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Recurring schedules storage is not configured on this server.",
        };
    }

    const runDate = todayOverride ?? getTodayIstDateString();
    const deadlineMs = options?.deadlineMs ?? Date.now() + CRON_DEFAULT_BUDGET_MS;
    const maxGenerations = Math.max(
        1,
        options?.maxGenerations ?? MAX_CRON_GENERATIONS_PER_RUN
    );
    const maxEmails = Math.max(1, options?.maxEmails ?? MAX_CRON_EMAILS_PER_RUN);

    const { data: cursorRow, error: cursorErr } = await supabase
        .from("recurring_cron_cursors")
        .select("cursor_next_run_date, cursor_id, pro_limited_runs")
        .eq("job_name", RECURRING_CRON_JOB_NAME)
        .maybeSingle();

    if (cursorErr) {
        if (isMissingRecurringSchemaError(cursorErr)) {
            return {
                ok: false,
                unavailable: true,
                error: "Recurring invoices migration 0004_recurring_invoices.sql has not been applied.",
            };
        }
        console.error(
            "[billmint:recurring-cron] load cursor error:",
            cursorErr.message
        );
    }

    let cursor: CronCursor | null = null;
    if (
        cursorRow &&
        typeof cursorRow.cursor_next_run_date === "string" &&
        typeof cursorRow.cursor_id === "string" &&
        DATE_REGEX.test(cursorRow.cursor_next_run_date.slice(0, 10)) &&
        UUID_REGEX.test(cursorRow.cursor_id)
    ) {
        cursor = {
            nextRunDate: cursorRow.cursor_next_run_date.slice(0, 10),
            id: cursorRow.cursor_id,
        };
    }
    const currentProLimitedRuns = cursor
        ? Math.max(0, Number(cursorRow?.pro_limited_runs ?? 0) || 0)
        : 0;
    const initialCursor = cursor;
    let didWrap = false;

    const entitlementCache = new Map<string, boolean | null>();
    const processedScheduleIds = new Set<string>();
    let scanned = 0;
    let eligibleProcessed = 0;
    let generated = 0;
    let emailsSent = 0;
    let emailsFailed = 0;
    let emailsRetried = 0;
    let emailsAttempted = 0;
    let skippedNotPro = 0;
    let errors = 0;
    let reachedEnd = false;
    let budgetExhausted = false;
    let hasPendingOutboxWork = false;
    let hasRemainingScheduleWork = false;
    let lastProcessedCursor: CronCursor | null = cursor;
    const generatedInvoices: RecurringCronSummary["generatedInvoices"] = [];

    // Phase 1: Generate due recurring invoices first so SMTP slowness never blocks generation.
    const newlyQueuedEmails: Array<{
        item: OutboxDeliveryItem;
        genEntry: RecurringCronSummary["generatedInvoices"][number];
    }> = [];
    for (let page = 0; page < MAX_CRON_PAGES; page += 1) {
        if (Date.now() >= deadlineMs || generated >= maxGenerations) {
            budgetExhausted = true;
            break;
        }
        if (eligibleProcessed >= MAX_CRON_SCHEDULES_PER_RUN) {
            break;
        }

        let query = supabase
            .from("recurring_schedules")
            .select("*")
            .eq("status", "active")
            .lte("next_run_date", runDate)
            .order("next_run_date", { ascending: true })
            .order("id", { ascending: true })
            .limit(CRON_PAGE_SIZE);

        if (cursor) {
            query = query.or(
                `next_run_date.gt.${cursor.nextRunDate},and(next_run_date.eq.${cursor.nextRunDate},id.gt.${cursor.id})`
            );
        }

        const { data, error } = await query;

        if (error) {
            if (isMissingRecurringSchemaError(error)) {
                return {
                    ok: false,
                    unavailable: true,
                    error: "Recurring invoices migration 0004_recurring_invoices.sql has not been applied.",
                };
            }
            console.error("[billmint:recurring-cron] query error:", error.message);
            return { ok: false, error: "Could not query due recurring schedules." };
        }

        const rows = ((data ?? []) as Array<Record<string, unknown>>).map(
            mapScheduleRow
        );

        if (rows.length === 0) {
            if (
                initialCursor &&
                !didWrap &&
                eligibleProcessed < MAX_CRON_SCHEDULES_PER_RUN
            ) {
                didWrap = true;
                cursor = null;
                continue;
            }
            reachedEnd = true;
            break;
        }

        for (const initialSchedule of rows) {
            if (Date.now() >= deadlineMs || generated >= maxGenerations) {
                budgetExhausted = true;
                break;
            }
            if (eligibleProcessed >= MAX_CRON_SCHEDULES_PER_RUN) {
                break;
            }

            const rowCursor: CronCursor = {
                nextRunDate: initialSchedule.nextRunDate,
                id: initialSchedule.id,
            };

            if (didWrap && initialCursor && isPastCursor(rowCursor, initialCursor)) {
                reachedEnd = true;
                break;
            }

            scanned += 1;

            let isProUser = entitlementCache.get(initialSchedule.userId);
            if (isProUser === undefined) {
                const ent = await getEntitlementForUser(initialSchedule.userId);
                if (ent.lookupError) {
                    isProUser = null;
                } else {
                    isProUser = hasTierAccess(ent.tier, "pro");
                }
                entitlementCache.set(initialSchedule.userId, isProUser);
            }

            if (isProUser === null) {
                errors += 1;
                lastProcessedCursor = rowCursor;
                continue;
            }
            if (!isProUser) {
                skippedNotPro += 1;
                lastProcessedCursor = rowCursor;
                continue;
            }

            if (processedScheduleIds.has(initialSchedule.id)) {
                lastProcessedCursor = rowCursor;
                continue;
            }
            processedScheduleIds.add(initialSchedule.id);
            eligibleProcessed += 1;
            let current = initialSchedule;
            let scheduleInterruptedByBudget = false;
            for (let step = 0; step < MAX_CATCHUP_PER_SCHEDULE; step += 1) {
                if (current.status !== "active" || current.nextRunDate > runDate) {
                    break;
                }
                if (Date.now() >= deadlineMs || generated >= maxGenerations) {
                    budgetExhausted = true;
                    scheduleInterruptedByBudget = true;
                    break;
                }
                const res = await generateOneOccurrence(
                    current,
                    current.nextRunDate,
                    false
                );
                if (!res.ok) {
                    if (!res.conflict) errors += 1;
                    break;
                }
                generated += 1;
                const recipient =
                    res.generatedInvoice.receiver?.email?.trim() ||
                    res.schedule.clientEmail;
                const genEntry: RecurringCronSummary["generatedInvoices"][number] = {
                    scheduleId: current.id,
                    userId: current.userId,
                    invoiceNumber: res.invoiceNumber,
                };
                generatedInvoices.push(genEntry);
                if (res.outboxId && recipient) {
                    newlyQueuedEmails.push({
                        item: {
                            id: res.outboxId,
                            invoice_number: res.invoiceNumber,
                            recipient_email: recipient,
                            invoice_data: res.generatedInvoice,
                            attempts: 0,
                        },
                        genEntry,
                    });
                }
                current = res.schedule;
            }

            const scheduleStillDue =
                current.status === "active" && current.nextRunDate <= runDate;
            if (scheduleStillDue) {
                hasRemainingScheduleWork = true;
            }
            if (scheduleInterruptedByBudget) {
                break;
            }
            if (!hasRemainingScheduleWork) {
                lastProcessedCursor = rowCursor;
            }
        }

        if (reachedEnd || budgetExhausted) {
            break;
        }

        const lastRow = rows[rows.length - 1];
        cursor = {
            nextRunDate: lastRow.nextRunDate,
            id: lastRow.id,
        };

        if (
            rows.length < CRON_PAGE_SIZE &&
            eligibleProcessed < MAX_CRON_SCHEDULES_PER_RUN
        ) {
            if (initialCursor && !didWrap) {
                didWrap = true;
                cursor = null;
                continue;
            }
            reachedEnd = true;
            break;
        }
    }

    // Phase 2: Deliver all due outbox emails (new and retries) in a single
    // queue ordered by next_attempt_at so older pending emails never starve.
    const newlyQueuedById = new Map<
        string,
        RecurringCronSummary["generatedInvoices"][number]
    >();
    for (const queued of newlyQueuedEmails) {
        newlyQueuedById.set(queued.item.id, queued.genEntry);
    }

    const { data: dueOutboxRaw, error: outboxErr } = await supabase
        .from("recurring_email_outbox")
        .select("id, invoice_number, recipient_email, invoice_data, attempts")
        .eq("status", "pending")
        .lte("next_attempt_at", new Date().toISOString())
        .order("next_attempt_at", { ascending: true })
        .limit(maxEmails + 1);

    if (outboxErr) {
        if (isMissingRecurringSchemaError(outboxErr)) {
            return {
                ok: false,
                unavailable: true,
                error: "Recurring invoices migration 0004_recurring_invoices.sql has not been applied.",
            };
        }
        console.error(
            "[billmint:recurring-cron] query outbox error:",
            outboxErr.message
        );
        errors += 1;
        hasPendingOutboxWork = true;
    } else {
        const dueOutbox = (dueOutboxRaw ?? []) as OutboxDeliveryItem[];
        if (dueOutbox.length > maxEmails) {
            hasPendingOutboxWork = true;
        }
        for (const item of dueOutbox.slice(0, maxEmails)) {
            if (Date.now() >= deadlineMs || emailsAttempted >= maxEmails) {
                hasPendingOutboxWork = true;
                budgetExhausted = true;
                break;
            }
            const genEntry = newlyQueuedById.get(item.id);
            emailsAttempted += 1;
            const delivery = await deliverOutboxEmail(item, deadlineMs);
            if (delivery.retryableError) {
                errors += 1;
                hasPendingOutboxWork = true;
                continue;
            }
            if (delivery.deferred) {
                hasPendingOutboxWork = true;
                budgetExhausted = true;
                break;
            }
            if (delivery.sent) {
                emailsSent += 1;
                if (genEntry) {
                    genEntry.emailSent = true;
                } else {
                    emailsRetried += 1;
                }
            } else if (delivery.failed) {
                emailsFailed += 1;
                if (genEntry) {
                    genEntry.emailSent = false;
                }
            }
        }
    }

    if (reachedEnd && !budgetExhausted && !hasRemainingScheduleWork) {
        await saveCronCursor(null, 0);
    } else if (eligibleProcessed > 0) {
        const nextLimitedRuns = currentProLimitedRuns + 1;
        if (nextLimitedRuns >= MAX_PRO_LIMITED_RUNS_BEFORE_REVISIT) {
            await saveCronCursor(null, 0);
        } else {
            await saveCronCursor(lastProcessedCursor, nextLimitedRuns);
        }
    } else {
        await saveCronCursor(lastProcessedCursor, currentProLimitedRuns);
    }

    const hasMoreWork =
        hasPendingOutboxWork ||
        hasRemainingScheduleWork ||
        budgetExhausted ||
        !reachedEnd;

    return {
        ok: true,
        runDate,
        scanned,
        generated,
        emailsSent,
        emailsFailed,
        emailsRetried,
        skippedNotPro,
        errors,
        budgetExhausted,
        hasMoreWork,
        generatedInvoices,
    };
}
