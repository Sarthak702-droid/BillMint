import { PRIVACY_NOTICE_VERSION } from "@/lib/legal";
import { maskLicenseKey } from "@/lib/plans";
import { decryptObjectFields } from "@/lib/server/fieldEncryption";
import { markUserErasedInSessionCache } from "@/lib/server/requirePlan";
import type { SessionUserSummary } from "@/lib/server/requirePlan";
import { cancelRazorpaySubscriptionsForUser } from "@/lib/server/subscriptionStore";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";

const BRAND_SENDER_ENCRYPTED_KEYS = ["email", "phone"] as const;
const BRAND_PAYMENT_ENCRYPTED_KEYS = ["accountNumber", "upiId", "ifscCode"] as const;

export type AccountExportBundle = {
    schemaVersion: "1.0";
    noticeVersion: string;
    exportedAt: string;
    account: {
        id: string;
        email: string | null;
        name: string | null;
        emailVerified: boolean;
    };
    retentionNotice: {
        auditLogs: string;
        paymentOrders: string;
        localBrowserData: string;
    };
    unavailableTables: string[];
    data: {
        cloudInvoices: Array<Record<string, unknown>>;
        paymentLinks: Array<Record<string, unknown>>;
        cloudSyncSnapshot: Record<string, unknown> | null;
        recurringSchedules: Array<Record<string, unknown>>;
        recurringEmailOutbox: Array<Record<string, unknown>>;
        reminderSettings: Record<string, unknown> | null;
        reminderLogs: Array<Record<string, unknown>>;
        telegramSubscriptions: Array<Record<string, unknown>>;
        brandProfiles: Array<Record<string, unknown>>;
        workspaceSettings: Record<string, unknown> | null;
        teamMembers: Array<Record<string, unknown>>;
        prioritySupportTickets: Array<Record<string, unknown>>;
        waitlistSignups: Array<Record<string, unknown>>;
        licenses: Array<Record<string, unknown>>;
        razorpaySubscriptions: Array<Record<string, unknown>>;
        paymentOrders: Array<Record<string, unknown>>;
        consentLogs: Array<Record<string, unknown>>;
        auditLogs: Array<Record<string, unknown>>;
    };
};

export type AccountExportResult =
    | { ok: true; bundle: AccountExportBundle }
    | { ok: false; unavailable?: boolean; error: string };

export type AccountDeleteResult =
    | { ok: true; erasedAt: string; counts: Record<string, number> }
    | { ok: false; unavailable?: boolean; error: string };

function isMissingSchemaError(
    error: { code?: string; message?: string } | null | undefined
): boolean {
    if (!error) return false;
    const msg = (error.message ?? "").toLowerCase();
    return (
        error.code === "42P01" ||
        error.code === "42883" ||
        error.code === "PGRST205" ||
        error.code === "PGRST202" ||
        msg.includes("does not exist") ||
        msg.includes("could not find the table") ||
        msg.includes("could not find the function")
    );
}

/**
 * Exports all server-stored personal & workspace data for an authenticated user
 * under DPDP Rules, 2025 Rule 11 (Right to Access / Data Portability).
 *
 * Strictly strips internal secrets/tokens (`invite_token_hash`, `razorpay_signature`,
 * full raw license keys) while preserving readable copies of the user's own records.
 */
export async function exportAccountData(
    user: SessionUserSummary
): Promise<AccountExportResult> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Cloud storage is not configured on this server. If you use BillMint Free, all your data stays locally in your browser.",
        };
    }

    const userId = user.id;
    const email = user.email?.trim().toLowerCase() || null;
    const unavailableTables: string[] = [];

    const safeMany = async (
        tableName: string,
        query: PromiseLike<{ data: unknown[] | null; error: { code?: string; message?: string } | null }>
    ): Promise<Array<Record<string, unknown>>> => {
        const res = await query;
        if (res.error) {
            if (isMissingSchemaError(res.error)) {
                unavailableTables.push(tableName);
                return [];
            }
            console.warn(`[billmint:export] ${tableName} query error:`, res.error.message);
            unavailableTables.push(tableName);
            return [];
        }
        return (res.data ?? []) as Array<Record<string, unknown>>;
    };

    const safeOne = async (
        tableName: string,
        query: PromiseLike<{ data: unknown | null; error: { code?: string; message?: string } | null }>
    ): Promise<Record<string, unknown> | null> => {
        const res = await query;
        if (res.error) {
            if (isMissingSchemaError(res.error)) {
                unavailableTables.push(tableName);
                return null;
            }
            console.warn(`[billmint:export] ${tableName} query error:`, res.error.message);
            unavailableTables.push(tableName);
            return null;
        }
        return (res.data as Record<string, unknown> | null) ?? null;
    };

    const [
        paymentLinks,
        cloudInvoices,
        cloudSyncSnapshot,
        recurringSchedules,
        recurringEmailOutbox,
        reminderSettings,
        reminderLogs,
        telegramSubscriptions,
        rawBrandProfiles,
        workspaceSettings,
        teamMembersOwned,
        teamMembersJoined,
        prioritySupportTickets,
        waitlistSignups,
        rawLicenses,
        razorpaySubscriptions,
        paymentOrders,
        consentLogs,
        auditLogsOwned,
        auditLogsActor,
    ] = await Promise.all([
        (async (): Promise<Record<string, unknown>[]> => {
            const PAGE_SIZE = 500;
            const rows: Record<string, unknown>[] = [];
            let cursorCreatedAt: string | null = null;
            let cursorId: string | null = null;
            for (;;) {
                let query = supabase
                    .from("invoice_payment_links")
                    .select(
                        "id, slug, invoice_number, invoice_snapshot, payment_status, paid_amount, total_amount, currency, due_date, hide_branding, is_active, revoked_at, view_count, unique_viewer_count, upi_click_count, first_viewed_at, last_viewed_at, last_upi_click_at, created_at, updated_at"
                    )
                    .eq("workspace_owner_id", userId)
                    .order("created_at", { ascending: false })
                    .order("id", { ascending: false })
                    .limit(PAGE_SIZE);
                if (cursorCreatedAt && cursorId) {
                    query = query.or(
                        `created_at.lt.${cursorCreatedAt},and(created_at.eq.${cursorCreatedAt},id.lt.${cursorId})`
                    );
                }
                const res = await query;
                if (res.error) {
                    console.warn("[billmint:export] invoice_payment_links query error:", res.error.message);
                    unavailableTables.push("invoice_payment_links");
                    return [];
                }
                const page = (res.data as Record<string, unknown>[] | null) ?? [];
                rows.push(...page);
                if (page.length < PAGE_SIZE) break;
                const last = page[page.length - 1];
                cursorCreatedAt = typeof last.created_at === "string" ? last.created_at : null;
                cursorId = typeof last.id === "string" ? last.id : null;
                if (!cursorCreatedAt || !cursorId) break;
            }
            return rows;
        })(),
        safeMany(
            "cloud_invoices",
            supabase
                .from("cloud_invoices")
                .select(
                    "id, invoice_number, invoice_data, payment_status, paid_amount, client_updated_at_ms, deleted_at, created_at, updated_at"
                )
                .eq("user_id", userId)
                .order("created_at", { ascending: true })
                .limit(2000)
        ),
        safeOne(
            "cloud_sync_snapshots",
            supabase
                .from("cloud_sync_snapshots")
                .select(
                    "user_id, business_profile, business_profile_updated_at_ms, senders, senders_updated_at_ms, receivers, receivers_updated_at_ms, created_at, updated_at"
                )
                .eq("user_id", userId)
                .maybeSingle()
        ),
        safeMany(
            "recurring_schedules",
            supabase
                .from("recurring_schedules")
                .select(
                    "id, client_name, client_email, frequency, invoice_prefix, next_sequence, due_days_after_issue, next_run_date, last_run_date, end_date, status, auto_email, template_invoice, generated_count, last_generated_invoice_number, created_at, updated_at"
                )
                .eq("user_id", userId)
                .order("created_at", { ascending: true })
                .limit(500)
        ),
        safeMany(
            "recurring_email_outbox",
            supabase
                .from("recurring_email_outbox")
                .select(
                    "id, schedule_id, invoice_number, recipient_email, status, attempts, sent_at, created_at, updated_at"
                )
                .eq("user_id", userId)
                .order("created_at", { ascending: false })
                .limit(500)
        ),
        safeOne(
            "reminder_settings",
            supabase
                .from("reminder_settings")
                .select(
                    "user_id, enabled, email_enabled, whatsapp_enabled, remind_before_days, remind_on_due_date, overdue_interval_days, max_reminders_per_invoice, custom_note, updated_at"
                )
                .eq("user_id", userId)
                .maybeSingle()
        ),
        safeMany(
            "reminder_logs",
            supabase
                .from("reminder_logs")
                .select(
                    "id, invoice_number, client_name, recipient_email, recipient_phone, channel, trigger_kind, days_delta, amount_due, currency, sent_date_ist, status, sent_at, created_at"
                )
                .eq("user_id", userId)
                .order("created_at", { ascending: false })
                .limit(1000)
        ),
        safeMany(
            "telegram_subscriptions",
            supabase
                .from("telegram_subscriptions")
                .select(
                    "id, invoice_number, chat_id, username, first_name, is_active, subscribed_at, unsubscribed_at, updated_at"
                )
                .eq("workspace_owner_id", userId)
                .order("updated_at", { ascending: false })
                .limit(1000)
        ),
        safeMany(
            "brand_profiles",
            supabase
                .from("brand_profiles")
                .select(
                    "id, name, is_default, logo_data_url, sender, payment_information, default_document_type, invoice_prefix, created_at, updated_at"
                )
                .eq("user_id", userId)
                .order("created_at", { ascending: true })
                .limit(100)
        ),
        safeOne(
            "workspace_settings",
            supabase
                .from("workspace_settings")
                .select(
                    "workspace_owner_id, workspace_name, default_currency, default_document_type, default_payment_terms, invoice_prefix, hide_pricing_from_users, allow_user_exports, allow_user_reminders, expiry_banner_enabled, created_at, updated_at"
                )
                .eq("workspace_owner_id", userId)
                .maybeSingle()
        ),
        safeMany(
            "team_members",
            supabase
                .from("team_members")
                .select(
                    "id, workspace_owner_id, member_email, member_user_id, display_name, role, status, invite_expires_at, accepted_at, created_at, updated_at"
                )
                .eq("workspace_owner_id", userId)
                .limit(200)
        ),
        safeMany(
            "team_members",
            supabase
                .from("team_members")
                .select(
                    "id, workspace_owner_id, member_email, member_user_id, display_name, role, status, accepted_at, created_at, updated_at"
                )
                .eq("member_user_id", userId)
                .limit(50)
        ),
        safeMany(
            "priority_support_tickets",
            supabase
                .from("priority_support_tickets")
                .select(
                    "id, subject, category, message, priority, status, sla_target_at, created_at, updated_at"
                )
                .eq("user_id", userId)
                .order("created_at", { ascending: false })
                .limit(500)
        ),
        user.emailVerified && email
            ? safeMany(
                  "waitlist_signups",
                  supabase
                      .from("waitlist_signups")
                      .select("id, email, plan, feature, created_at, updated_at")
                      .ilike("email", email.replace(/[%_\\]/g, "\\$&"))
                      .limit(20)
              ).then((rows) =>
                  rows.filter(
                      (r) =>
                          typeof r.email === "string" &&
                          r.email.trim().toLowerCase() === email
                  )
              )
            : Promise.resolve([]),
        safeMany(
            "pro_licenses",
            supabase
                .from("pro_licenses")
                .select(
                    "id, license_key, plan, email, status, expires_at, activated_at, cancel_at_period_end, cancelled_at, created_at, updated_at"
                )
                .eq("user_id", userId)
                .limit(50)
        ),
        safeMany(
            "razorpay_subscriptions",
            supabase
                .from("razorpay_subscriptions")
                .select(
                    "id, plan, billing_cycle, status, current_start, current_end, charge_at, paid_count, total_count, cancel_at_cycle_end, cancelled_at, created_at, updated_at"
                )
                .eq("user_id", userId)
                .order("created_at", { ascending: false })
                .limit(100)
        ),
        safeMany(
            "payment_orders",
            supabase
                .from("payment_orders")
                .select(
                    "id, plan, billing_cycle, amount_paise, currency, duration_days, receipt, razorpay_order_id, razorpay_payment_id, status, expires_at, paid_at, refunded_at, created_at, updated_at"
                )
                .eq("user_id", userId)
                .order("created_at", { ascending: false })
                .limit(200)
        ),
        safeMany(
            "consent_logs",
            supabase
                .from("consent_logs")
                .select(
                    "id, notice_version, purpose, action, accepted, source, created_at"
                )
                .eq("user_id", userId)
                .order("created_at", { ascending: false })
                .limit(200)
        ),
        safeMany(
            "saas_audit_logs",
            supabase
                .from("saas_audit_logs")
                .select(
                    "id, actor_role, action, resource, status, metadata, created_at"
                )
                .eq("workspace_owner_id", userId)
                .order("created_at", { ascending: false })
                .limit(500)
        ),
        safeMany(
            "saas_audit_logs",
            supabase
                .from("saas_audit_logs")
                .select(
                    "id, actor_role, action, resource, status, metadata, created_at"
                )
                .eq("actor_user_id", userId)
                .order("created_at", { ascending: false })
                .limit(500)
        ),
    ]);

    // Decrypt user's own app-layer encrypted brand fields so their export is readable.
    const brandProfiles = rawBrandProfiles.map((row) => ({
        ...row,
        sender:
            row.sender && typeof row.sender === "object"
                ? decryptObjectFields(
                      row.sender as Record<string, unknown>,
                      BRAND_SENDER_ENCRYPTED_KEYS
                  )
                : {},
        payment_information:
            row.payment_information && typeof row.payment_information === "object"
                ? decryptObjectFields(
                      row.payment_information as Record<string, unknown>,
                      BRAND_PAYMENT_ENCRYPTED_KEYS
                  )
                : {},
    }));

    // Deduplicate team members across owned + joined queries
    const seenTeamIds = new Set<string>();
    const teamMembers: Array<Record<string, unknown>> = [];
    for (const row of [...teamMembersOwned, ...teamMembersJoined]) {
        const id = String(row.id ?? "");
        if (id && seenTeamIds.has(id)) continue;
        if (id) seenTeamIds.add(id);
        teamMembers.push(row);
    }

    // Deduplicate audit logs across owner + actor queries
    const seenAuditIds = new Set<string>();
    const auditLogs: Array<Record<string, unknown>> = [];
    for (const row of [...auditLogsOwned, ...auditLogsActor]) {
        const id = String(row.id ?? "");
        if (id && seenAuditIds.has(id)) continue;
        if (id) seenAuditIds.add(id);
        auditLogs.push(row);
    }

    // Never expose raw license key strings — mask them safely
    const licenses = rawLicenses.map((row) => {
        const rawKey = typeof row.license_key === "string" ? row.license_key : null;
        return {
            id: row.id,
            licenseKeyMasked: maskLicenseKey(rawKey),
            plan: row.plan,
            email: row.email,
            status: row.status,
            expiresAt: row.expires_at,
            activatedAt: row.activated_at,
            cancelAtPeriodEnd: row.cancel_at_period_end,
            cancelledAt: row.cancelled_at,
            createdAt: row.created_at,
        };
    });

    const uniqueUnavailable = Array.from(new Set(unavailableTables));

    return {
        ok: true,
        bundle: {
            schemaVersion: "1.0",
            noticeVersion: PRIVACY_NOTICE_VERSION,
            exportedAt: new Date().toISOString(),
            account: {
                id: user.id,
                email: user.email,
                name: user.name,
                emailVerified: user.emailVerified,
            },
            retentionNotice: {
                auditLogs:
                    "Security & access audit logs are retained for at least 12 months under DPDP Rules 6 & 8.",
                paymentOrders:
                    "Billing/tax records (payment_orders) are retained as required by Indian GST & Income Tax laws.",
                localBrowserData:
                    "Free-tier drafts, clients, and saved invoices stored in your browser IndexedDB are NOT on our servers; export or clear them from your browser.",
            },
            unavailableTables: uniqueUnavailable,
            data: {
                cloudInvoices,
                paymentLinks,
                cloudSyncSnapshot,
                recurringSchedules,
                recurringEmailOutbox,
                reminderSettings,
                reminderLogs,
                telegramSubscriptions,
                brandProfiles,
                workspaceSettings,
                teamMembers,
                prioritySupportTickets,
                waitlistSignups,
                licenses,
                razorpaySubscriptions,
                paymentOrders,
                consentLogs,
                auditLogs,
            },
        },
    };
}

/**
 * Permanently hard-deletes all user operational/PII records atomically via
 * `public.hard_delete_user_account` (migration 0013_dpdp_compliance.sql).
 * Fails closed (503) if the database or RPC is unavailable.
 */
export async function hardDeleteAccountData(
    user: SessionUserSummary
): Promise<AccountDeleteResult> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Cloud storage is not configured on this server. No server-side account data exists to delete.",
        };
    }

    // Cancel any active/pending Razorpay AutoPay mandates BEFORE hard_delete_user_account
    // marks local subscription rows cancelled (otherwise remote billing could continue silently).
    const rzpCancel = await cancelRazorpaySubscriptionsForUser({
        userId: user.id,
        cancelAtCycleEnd: false,
    });
    if (rzpCancel.errors.length > 0) {
        console.error(
            "[billmint:delete-account] remote Razorpay cancel failed before erasure:",
            rzpCancel.errors
        );
        return {
            ok: false,
            error: "Could not cancel your active Razorpay AutoPay mandate before erasing your account. Please retry in a moment or contact privacy@billmint.in so you are not billed again.",
        };
    }

    const { data, error } = await supabase.rpc("hard_delete_user_account", {
        p_user_id: user.id,
        p_user_email: user.email ? user.email.trim().toLowerCase() : null,
        p_email_verified: user.emailVerified === true,
    });

    if (error) {
        if (isMissingSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Account erasure migration 0013_dpdp_compliance.sql has not been applied yet. Contact privacy@billmint.in for manual erasure.",
            };
        }
        console.error("[billmint:delete-account] RPC error:", error.message);
        return {
            ok: false,
            error: "Could not complete account erasure right now. Please retry or email our Grievance Officer.",
        };
    }

    const payload = (data ?? {}) as {
        ok?: boolean;
        erased_at?: string;
        counts?: Record<string, unknown>;
    };

    const counts: Record<string, number> = {};
    if (payload.counts && typeof payload.counts === "object") {
        for (const [k, v] of Object.entries(payload.counts)) {
            counts[k] = Number(v ?? 0) || 0;
        }
    }

    // Migration 0016 folds live payment-link erasure atomically inside hard_delete_user_account.
    // Only invoke the standalone RPC if an older DB returned no invoice_payment_links count.
    if (typeof counts.invoice_payment_links !== "number") {
        const linksRpc = await supabase.rpc("erase_workspace_payment_links", {
            p_workspace_owner_id: user.id,
        });
        if (linksRpc.error) {
            if (isMissingSchemaError(linksRpc.error)) {
                const linksDel = await supabase
                    .from("invoice_payment_links")
                    .delete({ count: "exact" })
                    .eq("workspace_owner_id", user.id);
                if (linksDel.error && !isMissingSchemaError(linksDel.error)) {
                    console.error("[billmint:delete-account] invoice_payment_links delete error:", linksDel.error.message);
                    return {
                        ok: false,
                        error: "Account erasure partially completed, but live payment links could not be deleted. Please retry erasure or contact privacy@billmint.in.",
                    };
                } else if (typeof linksDel.count === "number") {
                    counts.invoice_payment_links = linksDel.count;
                }
            } else {
                console.error("[billmint:delete-account] erase_workspace_payment_links error:", linksRpc.error.message);
                return {
                    ok: false,
                    error: "Account erasure partially completed, but live payment links could not be deleted. Please retry erasure or contact privacy@billmint.in.",
                };
            }
        } else if (typeof linksRpc.data === "number") {
            counts.invoice_payment_links = linksRpc.data;
        }
    }

    markUserErasedInSessionCache(user.id);

    return {
        ok: true,
        erasedAt: payload.erased_at ?? new Date().toISOString(),
        counts,
    };
}
