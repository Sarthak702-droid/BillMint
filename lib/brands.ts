export const MAX_BRAND_LOGO_CHARS = 700_000;
export const MAX_BRANDS_PER_WORKSPACE = 25;

export type BrandSender = {
  name?: string;
  address?: string;
  zipCode?: string;
  city?: string;
  country?: string;
  email?: string;
  phone?: string;
  gstin?: string;
  pan?: string;
  stateCode?: string;
};

export type BrandPaymentInfo = {
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  ifscCode?: string;
  upiId?: string;
};

export type BrandProfile = {
  id: string;
  userId: string;
  name: string;
  isDefault: boolean;
  logoDataUrl: string | null;
  sender: BrandSender;
  paymentInformation: BrandPaymentInfo;
  defaultDocumentType: "tax_invoice" | "bill_of_supply";
  invoicePrefix: string;
  createdAt: string;
  updatedAt: string;
};

export type BrandProfileInput = {
  name: string;
  isDefault?: boolean;
  logoDataUrl?: string | null;
  sender?: BrandSender;
  paymentInformation?: BrandPaymentInfo;
  defaultDocumentType?: "tax_invoice" | "bill_of_supply";
  invoicePrefix?: string;
};

const SAFE_RASTER_LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

export function isSafeRasterLogoDataUrl(value: string | null | undefined): boolean {
  if (!value) return true;
  if (value.length > MAX_BRAND_LOGO_CHARS) return false;
  return SAFE_RASTER_LOGO_RE.test(value);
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

export async function listBrands(
  expectedUserId?: string | null
): Promise<{ ok: boolean; userId?: string; brands?: BrandProfile[]; error?: string }> {
  try {
    const res = await fetch("/api/agency/brands", {
      method: "GET",
      headers: buildAccountHeaders(expectedUserId),
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error ?? `Could not load brands (${res.status}).` };
    }
    return {
      ok: true,
      userId: data.userId,
      brands: Array.isArray(data.brands) ? data.brands : [],
    };
  } catch {
    return { ok: false, error: "Network error while loading brands." };
  }
}

export async function createBrand(
  input: BrandProfileInput,
  expectedUserId?: string | null
): Promise<{ ok: boolean; userId?: string; brand?: BrandProfile; error?: string }> {
  try {
    const res = await fetch("/api/agency/brands", {
      method: "POST",
      headers: buildAccountHeaders(expectedUserId, true),
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error ?? `Could not create brand (${res.status}).` };
    }
    return { ok: true, userId: data.userId, brand: data.brand };
  } catch {
    return { ok: false, error: "Network error while creating brand." };
  }
}

export async function updateBrand(
  id: string,
  input: Partial<BrandProfileInput>,
  expectedUserId?: string | null
): Promise<{ ok: boolean; userId?: string; brand?: BrandProfile; error?: string }> {
  try {
    const res = await fetch(`/api/agency/brands/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: buildAccountHeaders(expectedUserId, true),
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error ?? `Could not update brand (${res.status}).` };
    }
    return { ok: true, userId: data.userId, brand: data.brand };
  } catch {
    return { ok: false, error: "Network error while updating brand." };
  }
}

export async function deleteBrand(
  id: string,
  expectedUserId?: string | null
): Promise<{ ok: boolean; userId?: string; error?: string }> {
  try {
    const res = await fetch(`/api/agency/brands/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: buildAccountHeaders(expectedUserId),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error ?? `Could not delete brand (${res.status}).` };
    }
    return { ok: true, userId: data.userId };
  } catch {
    return { ok: false, error: "Network error while deleting brand." };
  }
}
