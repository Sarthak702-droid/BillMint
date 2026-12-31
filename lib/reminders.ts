import {
  getEffectiveStatus,
  getInvoiceTotal,
  getOutstandingAmount,
  getPaidAmount,
  parseInvoiceDate,
} from "@/lib/invoiceTracker";
import { getTodayIstDateString } from "@/lib/recurring";
import type { InvoiceType } from "@/types";

export type ReminderChannel = "email" | "whatsapp" | "telegram";
export type ReminderTriggerKind = "before_due" | "due_today" | "overdue" | "manual";
export type ReminderLogStatus =
  | "pending"
  | "sent"
  | "queued_whatsapp"
  | "failed"
  | "dismissed";

export type ReminderSettings = {
  enabled: boolean;
  emailEnabled: boolean;
  whatsappEnabled: boolean;
  remindBeforeDays: number;
  remindOnDueDate: boolean;
  overdueIntervalDays: number;
  maxRemindersPerInvoice: number;
  customNote: string;
  updatedAt?: string | null;
};

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  enabled: false,
  emailEnabled: true,
  whatsappEnabled: true,
  remindBeforeDays: 3,
  remindOnDueDate: true,
  overdueIntervalDays: 3,
  maxRemindersPerInvoice: 5,
  customNote: "",
  updatedAt: null,
};

export type ReminderLogEntry = {
  id: string;
  userId: string;
  invoiceNumber: string;
  clientName: string;
  recipientEmail: string | null;
  recipientPhone: string | null;
  channel: ReminderChannel;
  triggerKind: ReminderTriggerKind;
  daysDelta: number;
  amountDue: number;
  currency: string;
  sentDateIst: string;
  status: ReminderLogStatus;
  messageText: string;
  whatsappUrl: string | null;
  errorMessage: string | null;
  attempts: number;
  isPriority?: boolean;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ReminderDashboardSummary = {
  queuedWhatsappCount: number;
  sentTodayCount: number;
  failedCount: number;
  eligibleInvoicesCount: number;
};

export type ReminderEvaluation = {
  invoiceNumber: string;
  clientName: string;
  sellerName: string;
  recipientEmail: string | null;
  recipientPhone: string | null;
  triggerKind: ReminderTriggerKind;
  daysDelta: number;
  dueDateIst: string;
  amountDue: number;
  totalAmount: number;
  paidAmount: number;
  currency: string;
  messageText: string;
  whatsappUrl: string;
};

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isSafeWhatsappUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== "string") return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "wa.me" &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

export function dateStringToUtcMs(dateStr: string): number | null {
  if (!DATE_REGEX.test(dateStr)) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d);
  const dt = new Date(ms);
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return ms;
}

export function daysBetweenIstDates(fromDate: string, toDate: string): number | null {
  const fromMs = dateStringToUtcMs(fromDate);
  const toMs = dateStringToUtcMs(toDate);
  if (fromMs === null || toMs === null) return null;
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function formatInvoiceDateToIstYmd(raw: unknown): string | null {
  const dt = parseInvoiceDate(raw);
  if (!dt) return null;
  return getTodayIstDateString(dt);
}

function normalizeWhatsappPhone(rawPhone: string, country: string): string {
  const rawPhoneStr = rawPhone.trim();
  if (!rawPhoneStr) return "";
  const hasExplicitCountryPrefix =
    rawPhoneStr.startsWith("+") || rawPhoneStr.startsWith("00");
  const rawDigits = rawPhoneStr.replace(/\D/g, "");
  const trimmedDigits = rawPhoneStr.startsWith("00")
    ? rawDigits.slice(2)
    : rawDigits;
  const isIndia = !country.trim() || /^india$/i.test(country.trim());

  if (hasExplicitCountryPrefix && trimmedDigits.length >= 8) {
    return trimmedDigits;
  }
  if (isIndia && trimmedDigits.length === 10) {
    return `91${trimmedDigits}`;
  }
  if (isIndia && trimmedDigits.length === 12 && trimmedDigits.startsWith("91")) {
    return trimmedDigits;
  }
  return "";
}

function formatMoneyText(amount: number, currency: string): string {
  const cur = (currency || "INR").trim().toUpperCase();
  const formatted = amount.toLocaleString(cur === "INR" ? "en-IN" : "en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return cur === "INR" ? `₹${formatted}` : `${cur} ${formatted}`;
}

export function buildReminderMessage(
  invoice: InvoiceType,
  triggerKind: ReminderTriggerKind,
  daysDelta: number,
  dueDateIst: string,
  customNote?: string
): { messageText: string; whatsappUrl: string; normalizedPhone: string } {
  const clientName = invoice?.receiver?.name?.trim() || "Customer";
  const sellerName = invoice?.sender?.name?.trim() || "BillMint User";
  const invoiceNo = invoice?.details?.invoiceNumber?.trim() || "—";
  const currency = (invoice?.details?.currency || "INR").trim().toUpperCase();
  const total = getInvoiceTotal(invoice);
  const paid = getPaidAmount(invoice);
  const outstanding = getOutstandingAmount(invoice);

  let statusClause = ` (Due: ${dueDateIst})`;
  if (triggerKind === "overdue" && daysDelta > 0) {
    statusClause = ` (Overdue by ${daysDelta} ${daysDelta === 1 ? "day" : "days"}, due ${dueDateIst})`;
  } else if (triggerKind === "due_today" || daysDelta === 0) {
    statusClause = ` (Due today: ${dueDateIst})`;
  } else if (triggerKind === "before_due" && daysDelta < 0) {
    const absDays = Math.abs(daysDelta);
    statusClause = ` (Due in ${absDays} ${absDays === 1 ? "day" : "days"} on ${dueDateIst})`;
  }

  const amountClause =
    paid > 0 && outstanding > 0
      ? ` Total invoice: ${formatMoneyText(total, currency)}, paid: ${formatMoneyText(paid, currency)}, balance due: ${formatMoneyText(outstanding, currency)}.`
      : ` Amount due: ${formatMoneyText(outstanding, currency)}.`;

  const upiId = invoice?.details?.paymentInformation?.upiId?.trim() || "";
  const upiClause =
    upiId && currency === "INR" ? ` You can pay via UPI ID: ${upiId}.` : "";

  const cleanNote = (customNote ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 400);
  const noteClause = cleanNote ? ` ${cleanNote}` : "";

  const messageText = `Hi ${clientName}, friendly payment reminder for invoice ${invoiceNo} from ${sellerName}${statusClause}.${amountClause}${upiClause}${noteClause} Thank you!`;

  const normalizedPhone = normalizeWhatsappPhone(
    invoice?.receiver?.phone || "",
    invoice?.receiver?.country || ""
  );
  const encoded = encodeURIComponent(messageText);
  const whatsappUrl = normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;

  return { messageText, whatsappUrl, normalizedPhone };
}

export function evaluateInvoiceReminder(
  invoice: InvoiceType,
  settings: ReminderSettings,
  todayIst: string,
  options: {
    priorSentCount: number;
    lastSentDateIst: string | null;
    forceManual?: boolean;
  }
): ReminderEvaluation | null {
  const invoiceNumber = invoice?.details?.invoiceNumber?.trim() || "";
  if (!invoiceNumber) return null;

  const status = getEffectiveStatus(invoice);
  const totalAmount = getInvoiceTotal(invoice);
  const paidAmount = getPaidAmount(invoice);
  const amountDue = getOutstandingAmount(invoice);
  if (status === "paid" || status === "draft" || amountDue <= 0) {
    return null;
  }

  const dueDateIst = formatInvoiceDateToIstYmd(invoice?.details?.dueDate);
  if (!dueDateIst && !options.forceManual) {
    return null;
  }
  const resolvedDueDate = dueDateIst ?? todayIst;
  const daysDelta = daysBetweenIstDates(resolvedDueDate, todayIst) ?? 0;

  let triggerKind: ReminderTriggerKind | null = null;
  if (options.forceManual) {
    if (daysDelta > 0) triggerKind = "overdue";
    else if (daysDelta === 0) triggerKind = "due_today";
    else triggerKind = "manual";
  } else {
    if (options.priorSentCount >= settings.maxRemindersPerInvoice) {
      return null;
    }
    if (daysDelta === 0 && settings.remindOnDueDate) {
      triggerKind = "due_today";
    } else if (
      daysDelta < 0 &&
      settings.remindBeforeDays > 0 &&
      Math.abs(daysDelta) === settings.remindBeforeDays
    ) {
      triggerKind = "before_due";
    } else if (daysDelta > 0) {
      const lastSent = options.lastSentDateIst;
      if (!lastSent || lastSent < resolvedDueDate) {
        triggerKind = "overdue";
      } else {
        const daysSinceLast = daysBetweenIstDates(lastSent, todayIst);
        if (daysSinceLast !== null && daysSinceLast >= settings.overdueIntervalDays) {
          triggerKind = "overdue";
        }
      }
    }
  }

  if (!triggerKind) return null;

  const { messageText, whatsappUrl, normalizedPhone } = buildReminderMessage(
    invoice,
    triggerKind,
    daysDelta,
    resolvedDueDate,
    settings.customNote
  );
  const email = invoice?.receiver?.email?.trim() || null;

  return {
    invoiceNumber,
    clientName: invoice?.receiver?.name?.trim() || "Customer",
    sellerName: invoice?.sender?.name?.trim() || "BillMint User",
    recipientEmail: email,
    recipientPhone: normalizedPhone || invoice?.receiver?.phone?.trim() || null,
    triggerKind,
    daysDelta,
    dueDateIst: resolvedDueDate,
    amountDue,
    totalAmount,
    paidAmount,
    currency: (invoice?.details?.currency || "INR").trim().toUpperCase(),
    messageText,
    whatsappUrl,
  };
}

export function formatTriggerLabel(triggerKind: ReminderTriggerKind): string {
  switch (triggerKind) {
    case "before_due":
      return "Before Due";
    case "due_today":
      return "Due Today";
    case "overdue":
      return "Overdue";
    case "manual":
      return "Manual";
  }
}

function buildAccountHeaders(
  expectedUserId?: string | null,
  withJson: boolean = false
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (withJson) headers["Content-Type"] = "application/json";
  if (expectedUserId && expectedUserId.trim()) {
    headers["x-billmint-user-id"] = expectedUserId.trim();
  }
  return headers;
}

export async function fetchRemindersDashboard(
  expectedUserId?: string | null
): Promise<{
  ok: boolean;
  userId?: string;
  settings?: ReminderSettings;
  logs?: ReminderLogEntry[];
  summary?: ReminderDashboardSummary;
  error?: string;
}> {
  try {
    const res = await fetch("/api/pro/reminders", {
      method: "GET",
      headers: buildAccountHeaders(expectedUserId),
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? `Could not load reminders (${res.status}).`,
      };
    }
    return {
      ok: true,
      userId: data.userId,
      settings: data.settings,
      logs: Array.isArray(data.logs) ? data.logs : [],
      summary: data.summary,
    };
  } catch {
    return { ok: false, error: "Network error while loading reminders." };
  }
}

export async function saveReminderSettings(
  settings: Omit<ReminderSettings, "updatedAt">,
  expectedUserId?: string | null
): Promise<{
  ok: boolean;
  userId?: string;
  settings?: ReminderSettings;
  error?: string;
}> {
  try {
    const res = await fetch("/api/pro/reminders", {
      method: "PUT",
      headers: buildAccountHeaders(expectedUserId, true),
      body: JSON.stringify(settings),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? `Could not save reminder settings (${res.status}).`,
      };
    }
    return { ok: true, userId: data.userId, settings: data.settings };
  } catch {
    return { ok: false, error: "Network error while saving reminder settings." };
  }
}

export async function runRemindersNow(
  options: { invoiceNumber?: string } = {},
  expectedUserId?: string | null
): Promise<{
  ok: boolean;
  userId?: string;
  createdCount?: number;
  emailsSent?: number;
  emailsFailed?: number;
  whatsappQueued?: number;
  skippedCount?: number;
  logs?: ReminderLogEntry[];
  error?: string;
}> {
  try {
    const res = await fetch("/api/pro/reminders/run", {
      method: "POST",
      headers: buildAccountHeaders(expectedUserId, true),
      body: JSON.stringify(options),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? `Could not run reminders (${res.status}).`,
      };
    }
    return {
      ok: true,
      userId: data.userId,
      createdCount: Number(data.createdCount ?? 0) || 0,
      emailsSent: Number(data.emailsSent ?? 0) || 0,
      emailsFailed: Number(data.emailsFailed ?? 0) || 0,
      whatsappQueued: Number(data.whatsappQueued ?? 0) || 0,
      skippedCount: Number(data.skippedCount ?? 0) || 0,
      logs: Array.isArray(data.logs) ? data.logs : [],
    };
  } catch {
    return { ok: false, error: "Network error while running reminders." };
  }
}

export async function updateReminderLogStatus(
  id: string,
  status: "sent" | "dismissed",
  expectedUserId?: string | null
): Promise<{
  ok: boolean;
  userId?: string;
  log?: ReminderLogEntry;
  error?: string;
}> {
  try {
    const res = await fetch(`/api/pro/reminders/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: buildAccountHeaders(expectedUserId, true),
      body: JSON.stringify({ status }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? `Could not update reminder status (${res.status}).`,
      };
    }
    return { ok: true, userId: data.userId, log: data.log };
  } catch {
    return { ok: false, error: "Network error while updating reminder status." };
  }
}
