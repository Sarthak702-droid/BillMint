import type { InvoiceType } from "@/types";

export type PaymentStatus = "unpaid" | "paid" | "partial" | "draft";

export type EffectiveInvoiceStatus =
  | "paid"
  | "overdue"
  | "unpaid"
  | "partial"
  | "draft";

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Parses an invoice date/dueDate (Date object, YYYY-MM-DD, ISO, or locale string)
 * into a local Date, or null if invalid.
 */
export function parseInvoiceDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const match = DATE_ONLY_PATTERN.exec(trimmed);
    if (match) {
      const [, y, m, d] = match;
      const year = Number(y);
      const month = Number(m) - 1;
      const day = Number(d);
      const local = new Date(year, month, day);
      if (
        Number.isNaN(local.getTime()) ||
        local.getFullYear() !== year ||
        local.getMonth() !== month ||
        local.getDate() !== day
      ) {
        return null;
      }
      return local;
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

/**
 * Converts a local calendar date to UTC midnight so calendar-day differences
 * are immune to DST 23h/25h transitions.
 */
function utcCalendarDayMs(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function getLocalDayKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getStoredPaymentStatus(invoice: InvoiceType): PaymentStatus {
  const status = invoice?.details?.paymentStatus;
  if (status === "paid" || status === "draft" || status === "unpaid") {
    return status;
  }
  if (status === "partial") {
    const total = getInvoiceTotal(invoice);
    const recordedPaid = Number(invoice?.details?.paidAmount ?? 0);
    if (total > 0 && Number.isFinite(recordedPaid) && recordedPaid >= total) {
      return "paid";
    }
    return "partial";
  }
  return "unpaid";
}

export function getDaysOverdue(
  invoice: InvoiceType,
  now: Date = new Date()
): number {
  const stored = getStoredPaymentStatus(invoice);
  if (stored === "paid" || stored === "draft") return 0;

  const due = parseInvoiceDate(invoice?.details?.dueDate);
  if (!due) return 0;

  const diffDays = Math.round(
    (utcCalendarDayMs(now) - utcCalendarDayMs(due)) / MS_PER_DAY
  );
  return diffDays > 0 ? diffDays : 0;
}

export function getDaysUntilDue(
  invoice: InvoiceType,
  now: Date = new Date()
): number | null {
  const due = parseInvoiceDate(invoice?.details?.dueDate);
  if (!due) return null;
  return Math.round(
    (utcCalendarDayMs(due) - utcCalendarDayMs(now)) / MS_PER_DAY
  );
}

export function getEffectiveStatus(
  invoice: InvoiceType,
  now: Date = new Date()
): EffectiveInvoiceStatus {
  const stored = getStoredPaymentStatus(invoice);
  if (stored === "paid" || stored === "draft") return stored;
  if (getDaysOverdue(invoice, now) > 0) return "overdue";
  return stored;
}

export function getInvoiceTotal(invoice: InvoiceType): number {
  const n = Number(invoice?.details?.totalAmount ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function getPaidAmount(invoice: InvoiceType): number {
  const stored = getStoredPaymentStatus(invoice);
  const total = getInvoiceTotal(invoice);
  if (stored === "paid") return total;
  if (stored === "partial") {
    const raw = Number(invoice?.details?.paidAmount ?? 0);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return Math.min(raw, total);
  }
  return 0;
}

export function getOutstandingAmount(invoice: InvoiceType): number {
  const stored = getStoredPaymentStatus(invoice);
  if (stored === "paid" || stored === "draft") return 0;
  const total = getInvoiceTotal(invoice);
  const paid = getPaidAmount(invoice);
  return Math.max(0, total - paid);
}

export type CurrencyTotals = {
  currency: string;
  totalBilled: number;
  totalCollected: number;
  totalOutstanding: number;
  totalOverdue: number;
};

export type TrackerSummary = {
  totalCount: number;
  paidCount: number;
  unpaidCount: number;
  overdueCount: number;
  partialCount: number;
  draftCount: number;
  currencies: string[];
  byCurrency: Record<string, CurrencyTotals>;
};

export function computeTrackerSummary(
  invoices: InvoiceType[],
  now: Date = new Date()
): TrackerSummary {
  const summary: TrackerSummary = {
    totalCount: invoices.length,
    paidCount: 0,
    unpaidCount: 0,
    overdueCount: 0,
    partialCount: 0,
    draftCount: 0,
    currencies: [],
    byCurrency: {},
  };

  for (const invoice of invoices) {
    const currency = (invoice?.details?.currency || "INR").trim().toUpperCase();
    if (!summary.byCurrency[currency]) {
      summary.byCurrency[currency] = {
        currency,
        totalBilled: 0,
        totalCollected: 0,
        totalOutstanding: 0,
        totalOverdue: 0,
      };
      summary.currencies.push(currency);
    }
    const bucket = summary.byCurrency[currency];

    const effective = getEffectiveStatus(invoice, now);
    const total = getInvoiceTotal(invoice);
    const paid = getPaidAmount(invoice);
    const outstanding = getOutstandingAmount(invoice);

    if (effective !== "draft") {
      bucket.totalBilled += total;
    }

    bucket.totalCollected += paid;
    bucket.totalOutstanding += outstanding;

    switch (effective) {
      case "paid":
        summary.paidCount += 1;
        break;
      case "overdue":
        summary.overdueCount += 1;
        bucket.totalOverdue += outstanding;
        break;
      case "unpaid":
        summary.unpaidCount += 1;
        break;
      case "partial":
        summary.partialCount += 1;
        break;
      case "draft":
        summary.draftCount += 1;
        break;
    }
  }

  return summary;
}

/**
 * Builds a WhatsApp payment-reminder URL (`wa.me`) using the invoice's
 * outstanding balance, currency, due/overdue status, and UPI ID.
 */
export function buildPaymentReminderUrl(invoice: InvoiceType): string {
  const status = getEffectiveStatus(invoice);
  const total = getInvoiceTotal(invoice);
  const paid = getPaidAmount(invoice);
  const outstanding = getOutstandingAmount(invoice);

  if (status === "paid" || status === "draft" || outstanding <= 0) {
    return "";
  }

  const rawPhoneStr = (invoice?.receiver?.phone || "").trim();
  const hasExplicitCountryPrefix =
    rawPhoneStr.startsWith("+") || rawPhoneStr.startsWith("00");
  const rawDigits = rawPhoneStr.replace(/\D/g, "");
  const trimmedDigits = rawPhoneStr.startsWith("00")
    ? rawDigits.slice(2)
    : rawDigits;
  const country = (invoice?.receiver?.country || "").trim();
  const isIndia = !country || /^india$/i.test(country);

  let phone = "";
  if (hasExplicitCountryPrefix && trimmedDigits.length >= 8) {
    phone = trimmedDigits;
  } else if (isIndia && trimmedDigits.length === 10) {
    phone = `91${trimmedDigits}`;
  } else if (isIndia && trimmedDigits.length === 12 && trimmedDigits.startsWith("91")) {
    phone = trimmedDigits;
  }

  const clientName = invoice?.receiver?.name?.trim() || "Customer";
  const sellerName = invoice?.sender?.name?.trim() || "BillMint User";
  const invoiceNo = invoice?.details?.invoiceNumber?.trim() || "—";
  const currency = (invoice?.details?.currency || "INR").trim().toUpperCase();
  const amountDue = outstanding;

  const fmt = (n: number) => {
    const formatted = n.toLocaleString(currency === "INR" ? "en-IN" : "en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return currency === "INR" ? `₹${formatted}` : `${currency} ${formatted}`;
  };

  const due = parseInvoiceDate(invoice?.details?.dueDate);
  const dueStr = due
    ? due.toLocaleDateString("en-IN", {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : "—";
  const overdueDays = getDaysOverdue(invoice);
  const statusClause =
    overdueDays > 0
      ? ` (Overdue by ${overdueDays} ${overdueDays === 1 ? "day" : "days"}, due ${dueStr})`
      : ` (Due: ${dueStr})`;

  const partialClause =
    paid > 0 && outstanding > 0
      ? ` Total invoice: ${fmt(total)}, paid: ${fmt(paid)}, balance due: ${fmt(amountDue)}.`
      : ` Amount due: ${fmt(amountDue)}.`;

  const upiId = invoice?.details?.paymentInformation?.upiId?.trim() || "";
  const upiClause =
    upiId && currency === "INR" ? ` You can pay via UPI ID: ${upiId}.` : "";

  const message = `Hi ${clientName}, friendly payment reminder for invoice ${invoiceNo} from ${sellerName}${statusClause}.${partialClause}${upiClause} Thank you!`;
  const encoded = encodeURIComponent(message);
  return phone
    ? `https://wa.me/${phone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}
