import type { InvoiceType } from "@/types";

export type RecurringFrequency = "weekly" | "monthly" | "quarterly" | "yearly";
export type RecurringStatus = "active" | "paused" | "completed";

export type RecurringSchedule = {
  id: string;
  userId: string;
  clientName: string;
  clientEmail: string | null;
  frequency: RecurringFrequency;
  invoicePrefix: string;
  nextSequence: number;
  dueDaysAfterIssue: number;
  nextRunDate: string;
  lastRunDate: string | null;
  endDate: string | null;
  status: RecurringStatus;
  autoEmail: boolean;
  templateInvoice: InvoiceType;
  generatedCount: number;
  lastGeneratedInvoiceNumber: string | null;
  version?: number;
  createdAt: string;
  updatedAt: string;
};

export type RecurringCreateInput = {
  frequency: RecurringFrequency;
  invoicePrefix: string;
  nextSequence?: number;
  dueDaysAfterIssue: number;
  nextRunDate: string;
  endDate?: string | null;
  autoEmail?: boolean;
  templateInvoice: InvoiceType;
};

export type RecurringUpdateInput = {
  frequency?: RecurringFrequency;
  invoicePrefix?: string;
  nextSequence?: number;
  dueDaysAfterIssue?: number;
  nextRunDate?: string;
  endDate?: string | null;
  status?: "active" | "paused";
  autoEmail?: boolean;
  templateInvoice?: InvoiceType;
};

export function formatRecurringFrequency(freq: RecurringFrequency): string {
  switch (freq) {
    case "weekly":
      return "Weekly";
    case "monthly":
      return "Monthly";
    case "quarterly":
      return "Quarterly";
    case "yearly":
      return "Yearly";
  }
}

export function getTodayIstDateString(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

function buildAccountHeaders(
  expectedUserId?: string | null,
  withJson: boolean = false
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (withJson) {
    headers["Content-Type"] = "application/json";
  }
  if (expectedUserId && expectedUserId.trim()) {
    headers["x-billmint-user-id"] = expectedUserId.trim();
  }
  return headers;
}

export async function listRecurringSchedules(
  expectedUserId?: string | null
): Promise<{
  ok: boolean;
  userId?: string;
  schedules?: RecurringSchedule[];
  error?: string;
}> {
  try {
    const res = await fetch("/api/pro/recurring", {
      method: "GET",
      headers: buildAccountHeaders(expectedUserId),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      userId?: string;
      schedules?: RecurringSchedule[];
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error ?? `Could not load recurring schedules (${res.status}).`,
      };
    }
    if (expectedUserId && data.userId && data.userId !== expectedUserId) {
      return {
        ok: false,
        error: "Signed-in account changed while loading recurring schedules.",
      };
    }
    return { ok: true, userId: data.userId, schedules: data.schedules ?? [] };
  } catch {
    return { ok: false, error: "Network error while loading recurring schedules." };
  }
}

export async function createRecurringScheduleApi(
  input: RecurringCreateInput,
  expectedUserId?: string | null
): Promise<{
  ok: boolean;
  userId?: string;
  schedule?: RecurringSchedule;
  error?: string;
}> {
  try {
    const res = await fetch("/api/pro/recurring", {
      method: "POST",
      headers: buildAccountHeaders(expectedUserId, true),
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      userId?: string;
      schedule?: RecurringSchedule;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.schedule) {
      return {
        ok: false,
        error: data.error ?? `Could not create recurring schedule (${res.status}).`,
      };
    }
    const responseUserId = data.userId ?? data.schedule.userId;
    if (
      expectedUserId &&
      responseUserId &&
      responseUserId !== expectedUserId
    ) {
      return {
        ok: false,
        error: "Signed-in account changed before schedule creation completed.",
      };
    }
    return { ok: true, userId: responseUserId, schedule: data.schedule };
  } catch {
    return { ok: false, error: "Network error while creating recurring schedule." };
  }
}

export async function updateRecurringScheduleApi(
  id: string,
  patch: RecurringUpdateInput,
  expectedUserId?: string | null
): Promise<{
  ok: boolean;
  userId?: string;
  schedule?: RecurringSchedule;
  error?: string;
}> {
  try {
    const res = await fetch(`/api/pro/recurring/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: buildAccountHeaders(expectedUserId, true),
      body: JSON.stringify(patch),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      userId?: string;
      schedule?: RecurringSchedule;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.schedule) {
      return {
        ok: false,
        error: data.error ?? `Could not update recurring schedule (${res.status}).`,
      };
    }
    const responseUserId = data.userId ?? data.schedule.userId;
    if (
      expectedUserId &&
      responseUserId &&
      responseUserId !== expectedUserId
    ) {
      return {
        ok: false,
        error: "Signed-in account changed before schedule update completed.",
      };
    }
    return { ok: true, userId: responseUserId, schedule: data.schedule };
  } catch {
    return { ok: false, error: "Network error while updating recurring schedule." };
  }
}

export async function deleteRecurringScheduleApi(
  id: string,
  expectedUserId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/pro/recurring/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: buildAccountHeaders(expectedUserId),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      userId?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error ?? `Could not delete recurring schedule (${res.status}).`,
      };
    }
    if (expectedUserId && data.userId && data.userId !== expectedUserId) {
      return {
        ok: false,
        error: "Signed-in account changed before schedule deletion completed.",
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Network error while deleting recurring schedule." };
  }
}

export async function triggerRecurringScheduleNowApi(
  id: string,
  expectedUserId?: string | null
): Promise<{
  ok: boolean;
  userId?: string;
  schedule?: RecurringSchedule;
  generatedInvoice?: InvoiceType;
  error?: string;
}> {
  try {
    const res = await fetch(`/api/pro/recurring/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: buildAccountHeaders(expectedUserId),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      userId?: string;
      schedule?: RecurringSchedule;
      generatedInvoice?: InvoiceType;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.schedule || !data.generatedInvoice) {
      return {
        ok: false,
        error: data.error ?? `Could not generate recurring invoice (${res.status}).`,
      };
    }
    const responseUserId = data.userId ?? data.schedule.userId;
    if (
      expectedUserId &&
      responseUserId &&
      responseUserId !== expectedUserId
    ) {
      return {
        ok: false,
        error: "Signed-in account changed before invoice generation completed.",
      };
    }
    return {
      ok: true,
      userId: responseUserId,
      schedule: data.schedule,
      generatedInvoice: data.generatedInvoice,
    };
  } catch {
    return { ok: false, error: "Network error while generating recurring invoice." };
  }
}
