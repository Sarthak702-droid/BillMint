import { parseInvoiceDate } from "@/lib/invoiceTracker";
import { readProState } from "@/lib/proStore";
import type { InvoiceType } from "@/types";

export const CA_PACK_API = "/api/pro/ca-pack";
export const MAX_CA_PACK_INVOICES = 25;

export type CaPackPeriod = {
  key: string; // "YYYY-MM" | "undated"
  label: string;
  invoices: InvoiceType[];
};

/**
 * Derives the billing month key ("YYYY-MM") from an invoice's invoiceDate,
 * falling back to savedAtMs if invoiceDate is absent/unparseable, or "undated".
 */
export function getInvoiceMonthKey(invoice: InvoiceType): string {
  const rawDate = invoice.details?.invoiceDate;
  if (typeof rawDate === "string") {
    const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawDate.trim());
    if (isoDateOnly) {
      const y = Number(isoDateOnly[1]);
      const m = Number(isoDateOnly[2]);
      const d = Number(isoDateOnly[3]);
      const probe = new Date(Date.UTC(y, m - 1, d));
      if (
        probe.getUTCFullYear() === y &&
        probe.getUTCMonth() === m - 1 &&
        probe.getUTCDate() === d
      ) {
        return `${isoDateOnly[1]}-${isoDateOnly[2]}`;
      }
    }
  }

  const parsed =
    parseInvoiceDate(rawDate) ??
    (typeof invoice.details?.savedAtMs === "number"
      ? new Date(invoice.details.savedAtMs)
      : null);

  if (!parsed || Number.isNaN(parsed.getTime())) {
    return "undated";
  }

  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function formatMonthKeyLabel(monthKey: string): string {
  if (monthKey === "undated") return "Undated Invoices";
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const d = new Date(year, monthIndex, 1);
  if (Number.isNaN(d.getTime())) return monthKey;
  return d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

/**
 * Groups invoices into calendar months sorted newest-first.
 */
export function getAvailableCaPackPeriods(
  invoices: InvoiceType[]
): CaPackPeriod[] {
  const grouped = new Map<string, InvoiceType[]>();

  for (const invoice of invoices) {
    const key = getInvoiceMonthKey(invoice);
    const list = grouped.get(key);
    if (list) {
      list.push(invoice);
    } else {
      grouped.set(key, [invoice]);
    }
  }

  const sortedKeys = Array.from(grouped.keys()).sort((a, b) => {
    if (a === "undated") return 1;
    if (b === "undated") return -1;
    return b.localeCompare(a);
  });

  return sortedKeys.map((key) => ({
    key,
    label: formatMonthKeyLabel(key),
    invoices: grouped.get(key) ?? [],
  }));
}

export async function requestAndDownloadCaPack(params: {
  invoices: InvoiceType[];
  periodLabel: string;
  locale?: string;
  signal?: AbortSignal;
}): Promise<{ ok: true; filename: string; count: number } | { ok: false; error: string; aborted?: boolean }> {
  const { invoices, periodLabel, locale = "en", signal } = params;
  if (invoices.length === 0) {
    return { ok: false, error: "No invoices selected for the CA Zip Pack." };
  }
  if (invoices.length > MAX_CA_PACK_INVOICES) {
    return {
      ok: false,
      error: `Selected batch has ${invoices.length} invoices, which exceeds the ${MAX_CA_PACK_INVOICES}-invoice limit per ZIP download. Export in batches instead.`,
    };
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  try {
    const proState = await readProState();
    if (proState.plan !== "free" && proState.licenseKey) {
      headers["x-billmint-license"] = proState.licenseKey.trim().toUpperCase();
    }
  } catch {
    // Proceed without Pro header if browser storage is locked
  }

  let response: Response;
  try {
    response = await fetch(CA_PACK_API, {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({
        periodLabel,
        locale,
        invoices: invoices.map((inv) => {
          const formatCal = (val: unknown): unknown => {
            if (typeof val === "string") {
              const trimmed = val.trim();
              const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
              if (isoDateOnly) {
                const y = Number(isoDateOnly[1]);
                const m = Number(isoDateOnly[2]);
                const d = Number(isoDateOnly[3]);
                const probe = new Date(Date.UTC(y, m - 1, d));
                if (
                  probe.getUTCFullYear() === y &&
                  probe.getUTCMonth() === m - 1 &&
                  probe.getUTCDate() === d
                ) {
                  return trimmed;
                }
              }
            }
            const parsed = parseInvoiceDate(val);
            if (!parsed) return val;
            const y = parsed.getFullYear();
            const m = String(parsed.getMonth() + 1).padStart(2, "0");
            const d = String(parsed.getDate()).padStart(2, "0");
            return `${y}-${m}-${d}`;
          };
          return {
            ...inv,
            details: {
              ...inv.details,
              invoiceDate: formatCal(inv.details?.invoiceDate),
              dueDate: formatCal(inv.details?.dueDate),
            },
          };
        }),
      }),
    });
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError" || signal?.aborted) {
      return { ok: false, error: "CA Zip Pack download cancelled.", aborted: true };
    }
    return {
      ok: false,
      error: "Network error while generating Monthly CA Zip Pack.",
    };
  }

  if (!response.ok) {
    let message = `Failed to generate CA Zip Pack (${response.status}).`;
    try {
      const data = (await response.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      if (signal?.aborted) {
        return { ok: false, error: "CA Zip Pack download cancelled.", aborted: true };
      }
      // Ignore non-JSON error body
    }
    if (signal?.aborted) {
      return { ok: false, error: "CA Zip Pack download cancelled.", aborted: true };
    }
    return { ok: false, error: message };
  }

  let blob: Blob;
  try {
    blob = await response.blob();
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError" || signal?.aborted) {
      return { ok: false, error: "CA Zip Pack download cancelled.", aborted: true };
    }
    return {
      ok: false,
      error: "Connection interrupted while downloading the CA Zip Pack.",
    };
  }
  if (signal?.aborted) {
    return { ok: false, error: "CA Zip Pack download cancelled.", aborted: true };
  }
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const filenameMatch = /filename="([^"]+)"/.exec(disposition);
  const filename =
    filenameMatch?.[1] ||
    `BillMint-CA-Pack-${periodLabel.replace(/[^a-zA-Z0-9_-]+/g, "-")}.zip`;

  const url = window.URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.setTimeout(() => {
      window.URL.revokeObjectURL(url);
    }, 1000);
  }

  return {
    ok: true,
    filename,
    count: invoices.length,
  };
}
