import { z } from "zod/v3";

import {
    isSafeRasterLogoDataUrl,
    MAX_BRANDS_PER_WORKSPACE,
    type BrandPaymentInfo,
    type BrandProfile,
    type BrandSender,
} from "@/lib/brands";
import {
    BrandProfileCreateSchema,
    BrandProfileUpdateSchema,
} from "@/lib/schemas";
import {
    decryptObjectFields,
    encryptObjectFields,
} from "@/lib/server/fieldEncryption";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";

const ENCRYPTED_SENDER_KEYS = ["email", "phone"] as const;
const ENCRYPTED_PAYMENT_KEYS = ["accountNumber", "upiId", "ifscCode"] as const;

export type BrandCreatePayload = z.infer<typeof BrandProfileCreateSchema>;
export type BrandUpdatePayload = z.infer<typeof BrandProfileUpdateSchema>;

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidBrandId(id: string): boolean {
    return UUID_REGEX.test(id.trim());
}

function isMissingBrandSchemaError(error: {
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
        msg.includes("brand_profiles") ||
        msg.includes("set_default_brand_profile")
    );
}

function mapBrandRow(row: Record<string, unknown>): BrandProfile {
    const rawLogo =
        typeof row.logo_data_url === "string" && row.logo_data_url
            ? row.logo_data_url
            : null;
    return {
        id: String(row.id ?? ""),
        userId: String(row.user_id ?? ""),
        name: String(row.name ?? ""),
        isDefault: Boolean(row.is_default),
        logoDataUrl: rawLogo && isSafeRasterLogoDataUrl(rawLogo) ? rawLogo : null,
        sender:
            row.sender && typeof row.sender === "object"
                ? (decryptObjectFields(
                      row.sender as Record<string, unknown>,
                      ENCRYPTED_SENDER_KEYS
                  ) as BrandSender)
                : {},
        paymentInformation:
            row.payment_information && typeof row.payment_information === "object"
                ? (decryptObjectFields(
                      row.payment_information as Record<string, unknown>,
                      ENCRYPTED_PAYMENT_KEYS
                  ) as BrandPaymentInfo)
                : {},
        defaultDocumentType:
            row.default_document_type === "bill_of_supply"
                ? "bill_of_supply"
                : "tax_invoice",
        invoicePrefix: String(row.invoice_prefix ?? "INV"),
        createdAt: String(row.created_at ?? ""),
        updatedAt: String(row.updated_at ?? ""),
    };
}

export async function listBrandsForUser(userId: string): Promise<
    | { ok: true; brands: BrandProfile[] }
    | { ok: false; unavailable?: boolean; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Multi-brand storage is not configured on this server.",
        };
    }

    const { data, error } = await supabase
        .from("brand_profiles")
        .select("*")
        .eq("user_id", userId)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: true });

    if (error) {
        if (isMissingBrandSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Multi-brand migration 0007_multi_brand_profiles.sql has not been applied.",
            };
        }
        console.error("[billmint:brands] list error:", error.message);
        return { ok: false, error: "Could not load brand profiles." };
    }

    return {
        ok: true,
        brands: ((data ?? []) as Array<Record<string, unknown>>).map(mapBrandRow),
    };
}

export async function createBrandForUser(
    userId: string,
    payload: BrandCreatePayload
): Promise<
    | { ok: true; brand: BrandProfile }
    | { ok: false; badRequest?: boolean; unavailable?: boolean; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Multi-brand storage is not configured on this server.",
        };
    }

    const { count, error: countErr } = await supabase
        .from("brand_profiles")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId);

    if (countErr) {
        if (isMissingBrandSchemaError(countErr)) {
            return {
                ok: false,
                unavailable: true,
                error: "Multi-brand migration 0007_multi_brand_profiles.sql has not been applied.",
            };
        }
        return { ok: false, error: "Could not check existing brand profiles." };
    }

    if ((count ?? 0) >= MAX_BRANDS_PER_WORKSPACE) {
        return {
            ok: false,
            badRequest: true,
            error: `You can store up to ${MAX_BRANDS_PER_WORKSPACE} brand profiles per workspace.`,
        };
    }

    const cleanLogo =
        payload.logoDataUrl && payload.logoDataUrl.trim()
            ? payload.logoDataUrl.trim()
            : null;
    if (cleanLogo && !isSafeRasterLogoDataUrl(cleanLogo)) {
        return {
            ok: false,
            badRequest: true,
            error: "Logo must be a valid PNG, JPEG, or WebP data URL.",
        };
    }

    const shouldBeDefault = Boolean(payload.isDefault) || (count ?? 0) === 0;
    const { data: inserted, error: insErr } = await supabase
        .from("brand_profiles")
        .insert({
            user_id: userId,
            name: payload.name.trim(),
            is_default: false,
            logo_data_url: cleanLogo,
            sender: encryptObjectFields(
                (payload.sender ?? {}) as Record<string, unknown>,
                ENCRYPTED_SENDER_KEYS
            ),
            payment_information: encryptObjectFields(
                (payload.paymentInformation ?? {}) as Record<string, unknown>,
                ENCRYPTED_PAYMENT_KEYS
            ),
            default_document_type: payload.defaultDocumentType ?? "tax_invoice",
            invoice_prefix: (payload.invoicePrefix ?? "INV").trim().toUpperCase(),
        })
        .select("*")
        .single();

    if (insErr) {
        if (isMissingBrandSchemaError(insErr)) {
            return {
                ok: false,
                unavailable: true,
                error: "Multi-brand migration 0007_multi_brand_profiles.sql has not been applied.",
            };
        }
        console.error("[billmint:brands] create error:", insErr.message);
        return { ok: false, error: "Could not create brand profile." };
    }

    const brandId = String((inserted as Record<string, unknown>).id);
    if (shouldBeDefault) {
        await supabase.rpc("set_default_brand_profile", {
            p_user_id: userId,
            p_brand_id: brandId,
        });
        (inserted as Record<string, unknown>).is_default = true;
    }

    return { ok: true, brand: mapBrandRow(inserted as Record<string, unknown>) };
}

export async function updateBrandForUser(
    userId: string,
    brandId: string,
    payload: BrandUpdatePayload
): Promise<
    | { ok: true; brand: BrandProfile }
    | { ok: false; badRequest?: boolean; notFound?: boolean; unavailable?: boolean; error: string }
> {
    if (!isValidBrandId(brandId)) {
        return { ok: false, badRequest: true, error: "Invalid brand ID." };
    }
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Multi-brand storage is not configured on this server.",
        };
    }

    const patch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
    };
    if (payload.name !== undefined) patch.name = payload.name.trim();
    if (payload.logoDataUrl !== undefined) {
        const cleanLogo =
            payload.logoDataUrl && payload.logoDataUrl.trim()
                ? payload.logoDataUrl.trim()
                : null;
        if (cleanLogo && !isSafeRasterLogoDataUrl(cleanLogo)) {
            return {
                ok: false,
                badRequest: true,
                error: "Logo must be a valid PNG, JPEG, or WebP data URL.",
            };
        }
        patch.logo_data_url = cleanLogo;
    }
    if (payload.sender !== undefined) {
        patch.sender = encryptObjectFields(
            payload.sender as Record<string, unknown>,
            ENCRYPTED_SENDER_KEYS
        );
    }
    if (payload.paymentInformation !== undefined) {
        patch.payment_information = encryptObjectFields(
            payload.paymentInformation as Record<string, unknown>,
            ENCRYPTED_PAYMENT_KEYS
        );
    }
    if (payload.defaultDocumentType !== undefined) {
        patch.default_document_type = payload.defaultDocumentType;
    }
    if (payload.invoicePrefix !== undefined) {
        patch.invoice_prefix = payload.invoicePrefix.trim().toUpperCase();
    }
    if (payload.isDefault === false) {
        patch.is_default = false;
    }

    const { data, error } = await supabase
        .from("brand_profiles")
        .update(patch)
        .eq("id", brandId.trim())
        .eq("user_id", userId)
        .select("*")
        .maybeSingle();

    if (error) {
        if (isMissingBrandSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Multi-brand migration 0007_multi_brand_profiles.sql has not been applied.",
            };
        }
        console.error("[billmint:brands] update error:", error.message);
        return { ok: false, error: "Could not update brand profile." };
    }
    if (!data) {
        return { ok: false, notFound: true, error: "Brand profile not found." };
    }

    if (payload.isDefault === true) {
        await supabase.rpc("set_default_brand_profile", {
            p_user_id: userId,
            p_brand_id: brandId.trim(),
        });
        (data as Record<string, unknown>).is_default = true;
    }

    return { ok: true, brand: mapBrandRow(data as Record<string, unknown>) };
}

export async function deleteBrandForUser(
    userId: string,
    brandId: string
): Promise<
    | { ok: true }
    | { ok: false; badRequest?: boolean; notFound?: boolean; unavailable?: boolean; error: string }
> {
    if (!isValidBrandId(brandId)) {
        return { ok: false, badRequest: true, error: "Invalid brand ID." };
    }
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Multi-brand storage is not configured on this server.",
        };
    }

    const { data: deleted, error } = await supabase
        .from("brand_profiles")
        .delete()
        .eq("id", brandId.trim())
        .eq("user_id", userId)
        .select("id, is_default")
        .maybeSingle();

    if (error) {
        if (isMissingBrandSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Multi-brand migration 0007_multi_brand_profiles.sql has not been applied.",
            };
        }
        console.error("[billmint:brands] delete error:", error.message);
        return { ok: false, error: "Could not delete brand profile." };
    }
    if (!deleted) {
        return { ok: false, notFound: true, error: "Brand profile not found." };
    }

    if ((deleted as { is_default?: boolean }).is_default) {
        const { data: nextBrand } = await supabase
            .from("brand_profiles")
            .select("id")
            .eq("user_id", userId)
            .order("created_at", { ascending: true })
            .limit(1)
            .maybeSingle();
        if (nextBrand && (nextBrand as { id?: string }).id) {
            await supabase.rpc("set_default_brand_profile", {
                p_user_id: userId,
                p_brand_id: (nextBrand as { id: string }).id,
            });
        }
    }

    return { ok: true };
}
