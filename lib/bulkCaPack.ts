import type { BrandProfile } from "@/lib/brands";
import { getInvoiceMonthKey } from "@/lib/caPack";
import { parseInvoiceDate } from "@/lib/invoiceTracker";
import type { InvoiceType } from "@/types";

export const BULK_CA_PACK_API = "/api/agency/bulk-ca-pack";
export const MAX_BULK_CA_PACK_BRANDS = 15;
export const MAX_BULK_CA_PACK_TOTAL_INVOICES = 40;

export type BrandBucketOption = {
  key: string;
  brandId: string | null;
  label: string;
  gstin: string;
  invoiceCount: number;
};

export function sanitizeFolderSegment(value: string | undefined | null): string {
  const cleaned = String(value ?? "")
    .replace(/\.\.+/g, "-")
    .replace(/[\\/]+/g, "-")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return cleaned || "brand";
}

export function normalizeBrandMatchKey(
  name?: string | null,
  gstin?: string | null
): string {
  const cleanGstin = String(gstin ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (cleanGstin) return `gstin:${cleanGstin}`;

  const cleanName = String(name ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (cleanName) return `name:${cleanName}`;

  return "default:primary-brand";
}

export function getInvoiceBrandIdentity(
  invoice: InvoiceType,
  savedBrands: BrandProfile[] = []
): { key: string; brandId: string | null; label: string; gstin: string } {
  const senderName = String(invoice.sender?.name ?? "").trim();
  const senderGstin = String(invoice.sender?.gstin ?? "")
    .trim()
    .toUpperCase();

  if (senderGstin) {
    const byGstin = savedBrands.find(
      (b) =>
        String(b.sender?.gstin ?? "")
          .trim()
          .toUpperCase() === senderGstin
    );
    if (byGstin) {
      return {
        key: normalizeBrandMatchKey(byGstin.name, senderGstin),
        brandId: byGstin.id,
        label: byGstin.name || senderName || senderGstin,
        gstin: senderGstin,
      };
    }
  }

  if (senderName) {
    const lowerSender = senderName.toLowerCase();
    const byName = savedBrands.find((b) => {
      const nameMatch =
        b.name.trim().toLowerCase() === lowerSender ||
        String(b.sender?.name ?? "")
          .trim()
          .toLowerCase() === lowerSender;
      if (!nameMatch) return false;
      const brandGstin = String(b.sender?.gstin ?? "").trim().toUpperCase();
      if (senderGstin && brandGstin && senderGstin !== brandGstin) {
        return false;
      }
      return true;
    });
    if (byName) {
      const gstin =
        senderGstin ||
        String(byName.sender?.gstin ?? "")
          .trim()
          .toUpperCase();
      return {
        key: normalizeBrandMatchKey(byName.name, gstin),
        brandId: byName.id,
        label: byName.name || senderName,
        gstin,
      };
    }
  }

  return {
    key: normalizeBrandMatchKey(senderName, senderGstin),
    brandId: null,
    label: senderName || senderGstin || "Primary Brand",
    gstin: senderGstin,
  };
}

export function buildBrandBucketOptions(
  invoices: InvoiceType[],
  month: string,
  savedBrands: BrandProfile[] = []
): BrandBucketOption[] {
  const map = new Map<string, BrandBucketOption>();

  for (const brand of savedBrands) {
    const gstin = String(brand.sender?.gstin ?? "")
      .trim()
      .toUpperCase();
    const key = normalizeBrandMatchKey(brand.name, gstin);
    if (!map.has(key)) {
      map.set(key, {
        key,
        brandId: brand.id,
        label: brand.name.trim() || gstin || "Primary Brand",
        gstin,
        invoiceCount: 0,
      });
    }
  }

  for (const inv of invoices) {
    if (getInvoiceMonthKey(inv) !== month) continue;
    const identity = getInvoiceBrandIdentity(inv, savedBrands);
    const existing = map.get(identity.key);
    if (existing) {
      existing.invoiceCount += 1;
      if (!existing.brandId && identity.brandId) {
        existing.brandId = identity.brandId;
      }
      if (!existing.gstin && identity.gstin) {
        existing.gstin = identity.gstin;
      }
    } else {
      map.set(identity.key, {
        key: identity.key,
        brandId: identity.brandId,
        label: identity.label,
        gstin: identity.gstin,
        invoiceCount: 1,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.invoiceCount !== a.invoiceCount) return b.invoiceCount - a.invoiceCount;
    return a.label.localeCompare(b.label);
  });
}

function formatCalDate(val: unknown): unknown {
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
}

export async function requestAndDownloadBulkCaPack(params: {
  month: string;
  brandKeys: string[];
  brandIds?: string[];
  invoices?: InvoiceType[];
  locale?: string;
  expectedUserId?: string | null;
  signal?: AbortSignal;
}): Promise<
  | { ok: true; filename: string; brandCount: number; invoiceCount: number }
  | { ok: false; error: string; aborted?: boolean }
> {
  const {
    month,
    brandKeys,
    brandIds,
    invoices,
    locale = "en",
    expectedUserId,
    signal,
  } = params;

  if (!/^\d{4}-\d{2}$/.test(month)) {
    return { ok: false, error: "Select a valid billing month (YYYY-MM)." };
  }
  if (brandKeys.length > MAX_BULK_CA_PACK_BRANDS) {
    return {
      ok: false,
      error: `Select up to ${MAX_BULK_CA_PACK_BRANDS} brands per Bulk CA Pack download.`,
    };
  }
  if (invoices && invoices.length > MAX_BULK_CA_PACK_TOTAL_INVOICES) {
    return {
      ok: false,
      error: `Bulk CA Pack supports up to ${MAX_BULK_CA_PACK_TOTAL_INVOICES} invoices per download. Narrow the selected brands and retry.`,
    };
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (expectedUserId && expectedUserId.trim()) {
    headers["x-billmint-user-id"] = expectedUserId.trim();
  }

  const normalizedInvoices = invoices?.map((inv) => ({
    ...inv,
    details: {
      ...inv.details,
      invoiceDate: formatCalDate(inv.details?.invoiceDate),
      dueDate: formatCalDate(inv.details?.dueDate),
    },
  }));

  let response: Response;
  try {
    response = await fetch(BULK_CA_PACK_API, {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({
        month,
        locale,
        brandKeys,
        ...(brandIds && brandIds.length > 0 ? { brandIds } : {}),
        ...(normalizedInvoices && normalizedInvoices.length > 0
          ? { invoices: normalizedInvoices }
          : {}),
      }),
    });
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError" || signal?.aborted) {
      return { ok: false, error: "Bulk CA Pack download cancelled.", aborted: true };
    }
    return {
      ok: false,
      error: "Network error while generating Bulk Monthly CA Pack.",
    };
  }

  if (!response.ok) {
    let message = `Failed to generate Bulk CA Pack (${response.status}).`;
    try {
      const data = (await response.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // ignore non-JSON error
    }
    if (signal?.aborted) {
      return { ok: false, error: "Bulk CA Pack download cancelled.", aborted: true };
    }
    return { ok: false, error: message };
  }

  let blob: Blob;
  try {
    blob = await response.blob();
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError" || signal?.aborted) {
      return { ok: false, error: "Bulk CA Pack download cancelled.", aborted: true };
    }
    return {
      ok: false,
      error: "Connection interrupted while downloading Bulk CA Pack.",
    };
  }
  if (signal?.aborted) {
    return { ok: false, error: "Bulk CA Pack download cancelled.", aborted: true };
  }

  const disposition = response.headers.get("Content-Disposition") ?? "";
  const filenameMatch = /filename="([^"]+)"/.exec(disposition);
  const filename =
    filenameMatch?.[1] || `BillMint-Bulk-CA-Pack-${month}.zip`;
  const brandCount = Number(response.headers.get("X-Bulk-CA-Brands") ?? "0") || 0;
  const invoiceCount =
    Number(response.headers.get("X-Bulk-CA-Invoices") ?? "0") || 0;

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

  return { ok: true, filename, brandCount, invoiceCount };
}
