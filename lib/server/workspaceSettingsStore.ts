import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";

export type WorkspaceSettings = {
    workspaceOwnerId: string;
    workspaceName: string;
    defaultCurrency: string;
    defaultDocumentType: "tax_invoice" | "bill_of_supply";
    defaultPaymentTerms: string;
    invoicePrefix: string;
    hidePricingFromUsers: boolean;
    allowUserExports: boolean;
    allowUserReminders: boolean;
    expiryBannerEnabled: boolean;
    updatedByUserId: string | null;
    updatedAt: string | null;
};

export type WorkspaceSettingsInput = {
    workspaceName: string;
    defaultCurrency: string;
    defaultDocumentType: "tax_invoice" | "bill_of_supply";
    defaultPaymentTerms: string;
    invoicePrefix: string;
    hidePricingFromUsers: boolean;
    allowUserExports: boolean;
    allowUserReminders: boolean;
    expiryBannerEnabled: boolean;
};

export function getDefaultWorkspaceSettings(
    workspaceOwnerId: string
): WorkspaceSettings {
    return {
        workspaceOwnerId,
        workspaceName: "My Workspace",
        defaultCurrency: "INR",
        defaultDocumentType: "tax_invoice",
        defaultPaymentTerms: "Net 15",
        invoicePrefix: "INV",
        hidePricingFromUsers: true,
        allowUserExports: true,
        allowUserReminders: true,
        expiryBannerEnabled: true,
        updatedByUserId: null,
        updatedAt: null,
    };
}

function isMissingSettingsTableError(
    error: { code?: string; message?: string } | null | undefined
): boolean {
    if (!error) return false;
    if (error.code === "42P01" || error.code === "PGRST205") return true;
    const msg = (error.message ?? "").toLowerCase();
    return (
        msg.includes('relation "public.workspace_settings" does not exist') ||
        msg.includes('relation "workspace_settings" does not exist') ||
        msg.includes("could not find the table 'public.workspace_settings'")
    );
}

function mapRow(
    workspaceOwnerId: string,
    row: Record<string, unknown>
): WorkspaceSettings {
    return {
        workspaceOwnerId: String(row.workspace_owner_id ?? workspaceOwnerId),
        workspaceName: String(row.workspace_name ?? "My Workspace"),
        defaultCurrency: String(row.default_currency ?? "INR"),
        defaultDocumentType:
            row.default_document_type === "bill_of_supply"
                ? "bill_of_supply"
                : "tax_invoice",
        defaultPaymentTerms: String(row.default_payment_terms ?? "Net 15"),
        invoicePrefix: String(row.invoice_prefix ?? "INV"),
        hidePricingFromUsers: row.hide_pricing_from_users !== false,
        allowUserExports: row.allow_user_exports !== false,
        allowUserReminders: row.allow_user_reminders !== false,
        expiryBannerEnabled: row.expiry_banner_enabled !== false,
        updatedByUserId:
            typeof row.updated_by_user_id === "string"
                ? row.updated_by_user_id
                : null,
        updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
    };
}

export async function getWorkspaceSettings(
    workspaceOwnerId: string
): Promise<{
    ok: true;
    settings: WorkspaceSettings;
    persisted: boolean;
    lookupError?: boolean;
}> {
    const fallback = getDefaultWorkspaceSettings(workspaceOwnerId);
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return { ok: true, settings: fallback, persisted: false };
    }

    const { data, error } = await supabase
        .from("workspace_settings")
        .select("*")
        .eq("workspace_owner_id", workspaceOwnerId)
        .maybeSingle();

    if (error) {
        if (!isMissingSettingsTableError(error)) {
            console.error("[billmint:workspace-settings] get error:", error.message);
            return { ok: true, settings: fallback, persisted: false, lookupError: true };
        }
        return { ok: true, settings: fallback, persisted: false };
    }

    if (!data) {
        return { ok: true, settings: fallback, persisted: false };
    }

    return {
        ok: true,
        settings: mapRow(workspaceOwnerId, data as Record<string, unknown>),
        persisted: true,
    };
}

export async function upsertWorkspaceSettings(
    workspaceOwnerId: string,
    actorUserId: string,
    input: WorkspaceSettingsInput
): Promise<
    | { ok: true; settings: WorkspaceSettings }
    | { ok: false; unavailable?: boolean; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Workspace storage is not configured on this server.",
        };
    }

    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
        .from("workspace_settings")
        .upsert(
            {
                workspace_owner_id: workspaceOwnerId,
                workspace_name: input.workspaceName.trim(),
                default_currency: input.defaultCurrency.trim().toUpperCase(),
                default_document_type: input.defaultDocumentType,
                default_payment_terms: input.defaultPaymentTerms.trim(),
                invoice_prefix: input.invoicePrefix.trim().toUpperCase(),
                hide_pricing_from_users: input.hidePricingFromUsers,
                allow_user_exports: input.allowUserExports,
                allow_user_reminders: input.allowUserReminders,
                expiry_banner_enabled: input.expiryBannerEnabled,
                updated_by_user_id: actorUserId,
                updated_at: nowIso,
            },
            { onConflict: "workspace_owner_id" }
        )
        .select("*")
        .single();

    if (error) {
        if (isMissingSettingsTableError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Migration 0011_saas_rbac_audit_and_grace.sql has not been applied yet.",
            };
        }
        console.error("[billmint:workspace-settings] upsert error:", error.message);
        return { ok: false, error: "Could not save workspace settings." };
    }

    return {
        ok: true,
        settings: mapRow(workspaceOwnerId, data as Record<string, unknown>),
    };
}
