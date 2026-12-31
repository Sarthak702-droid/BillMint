import crypto from "node:crypto";

import { deriveHmacKey } from "@/lib/server/fieldEncryption";

import { isValidUpiId } from "@/lib/indianStates";
import type { PaymentStatus } from "@/lib/invoiceTracker";
import {
    buildLiveLinkUrl,
    isLikelyLinkPreviewBot,
    isValidPaymentLinkSlug,
    type PaymentLinkEventType,
    type PaymentLinkSummary,
    type PublicInvoiceLinkPayload,
} from "@/lib/paymentLink";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { buildTelegramDeepLink } from "@/lib/server/telegram";
import type { InvoiceType } from "@/types";

const BASE62_ALPHABET =
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const DEFAULT_SLUG_LENGTH = 10;
const MAX_SLUG_RETRIES = 5;

const VALID_STATUSES = new Set<PaymentStatus>([
    "unpaid",
    "partial",
    "paid",
    "draft",
]);

type DbPaymentLinkRow = {
    id: string;
    workspace_owner_id: string;
    created_by_user_id: string;
    slug: string;
    invoice_number: string;
    client_invoice_id: string | null;
    invoice_snapshot: InvoiceType;
    payment_status: string;
    paid_amount: number | string;
    total_amount: number | string;
    currency: string;
    upi_id: string | null;
    due_date: string | null;
    hide_branding: boolean;
    is_active: boolean;
    revoked_at: string | null;
    view_count: number;
    unique_viewer_count: number;
    upi_click_count: number;
    first_viewed_at: string | null;
    last_viewed_at: string | null;
    last_upi_click_at: string | null;
    created_at: string;
    updated_at: string;
};

const SELECT_UPSERT_LOOKUP_COLS = "id, client_invoice_id, payment_status, paid_amount, total_amount";

const SELECT_SUMMARY_COLS =
    "id, workspace_owner_id, created_by_user_id, slug, invoice_number, payment_status, paid_amount, total_amount, currency, upi_id, due_date, hide_branding, is_active, revoked_at, view_count, unique_viewer_count, upi_click_count, first_viewed_at, last_viewed_at, last_upi_click_at, created_at, updated_at";

const SELECT_PUBLIC_COLS =
    "slug, invoice_number, invoice_snapshot, payment_status, paid_amount, total_amount, currency, upi_id, due_date, hide_branding, is_active, revoked_at, updated_at";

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
        msg.includes("invoice_payment_links") ||
        msg.includes("record_invoice_link_view")
    );
}

function generateSlug(length: number = DEFAULT_SLUG_LENGTH): string {
    const bytes = crypto.randomBytes(length * 2);
    let out = "";
    for (let i = 0; i < bytes.length && out.length < length; i++) {
        // Rejection sampling avoids modulo bias across the 62-char alphabet.
        if (bytes[i] >= 248) continue;
        out += BASE62_ALPHABET[bytes[i] % 62];
    }
    while (out.length < length) {
        out += BASE62_ALPHABET[crypto.randomInt(0, 62)];
    }
    return out;
}

function normalizeStatus(raw: unknown): PaymentStatus {
    const s = typeof raw === "string" ? raw.trim().toLowerCase() : "unpaid";
    return VALID_STATUSES.has(s as PaymentStatus)
        ? (s as PaymentStatus)
        : "unpaid";
}

function toFiniteNonNegative(val: unknown): number {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Number(n.toFixed(2));
}

function mapSummary(row: Partial<DbPaymentLinkRow>, origin?: string): PaymentLinkSummary {
    const slug = String(row.slug ?? "");
    return {
        slug,
        liveUrl: buildLiveLinkUrl(slug, origin),
        invoiceNumber: String(row.invoice_number ?? ""),
        paymentStatus: normalizeStatus(row.payment_status),
        paidAmount: toFiniteNonNegative(row.paid_amount),
        totalAmount: toFiniteNonNegative(row.total_amount),
        currency: String(row.currency || "INR").toUpperCase(),
        upiId: typeof row.upi_id === "string" && row.upi_id.trim() ? row.upi_id.trim() : null,
        dueDate: typeof row.due_date === "string" && row.due_date.trim() ? row.due_date.trim() : null,
        hideBranding: Boolean(row.hide_branding),
        isActive: Boolean(row.is_active) && !row.revoked_at,
        viewCount: Number(row.view_count ?? 0),
        uniqueViewerCount: Number(row.unique_viewer_count ?? 0),
        upiClickCount: Number(row.upi_click_count ?? 0),
        firstViewedAt: row.first_viewed_at ?? null,
        lastViewedAt: row.last_viewed_at ?? null,
        lastUpiClickAt: row.last_upi_click_at ?? null,
        createdAt: String(row.created_at ?? ""),
        updatedAt: String(row.updated_at ?? ""),
    };
}

const INTERNAL_INVOICE_FIELDS = [
    "savedAtMs",
    "recurringScheduleId",
    "clientInvoiceId",
    "syncCollisionKey",
] as const;

function stripInternalInvoiceFields(invoice: InvoiceType): InvoiceType {
    const clean = JSON.parse(JSON.stringify(invoice ?? {})) as InvoiceType &
        Record<string, unknown>;
    for (const key of INTERNAL_INVOICE_FIELDS) {
        delete clean[key];
    }
    if (clean.details && typeof clean.details === "object") {
        const detailsRecord = clean.details as Record<string, unknown>;
        for (const key of INTERNAL_INVOICE_FIELDS) {
            delete detailsRecord[key];
        }
    }
    return clean;
}

function extractSafeInvoiceFields(invoice: InvoiceType) {
    const invoiceNumber = (invoice?.details?.invoiceNumber || "").trim();
    const totalAmount = toFiniteNonNegative(invoice?.details?.totalAmount);
    const currency = (invoice?.details?.currency || "INR").trim().toUpperCase() || "INR";
    const rawUpi = invoice?.details?.paymentInformation?.upiId?.trim() || "";
    const upiId = rawUpi && isValidUpiId(rawUpi) ? rawUpi : null;
    const rawDue: unknown = invoice?.details?.dueDate;
    const dueDate =
        typeof rawDue === "string"
            ? rawDue.trim() || null
            : rawDue instanceof Date
              ? rawDue.toISOString()
              : null;

    // Extract opaque clientInvoiceId before stripping so invoice-number reuse
    // after deletion rotates the public slug instead of hijacking the old link.
    const rawDetails = invoice?.details as Record<string, unknown> | undefined;
    const rawClientInvoiceId =
        typeof rawDetails?.clientInvoiceId === "string"
            ? rawDetails.clientInvoiceId.trim()
            : "";
    const clientInvoiceId = rawClientInvoiceId || null;

    // Strip local-only tracking/sync fields from both root and details before storing/serving.
    const snapshot = stripInternalInvoiceFields(invoice);
    return {
        invoiceNumber,
        clientInvoiceId,
        totalAmount,
        currency,
        upiId,
        dueDate,
        snapshot,
    };
}

export function hashViewerFingerprint(ip: string, userAgent: string): string {
    const hmacKey = deriveHmacKey("link-viewer");
    return crypto
        .createHmac("sha256", hmacKey)
        .update(`${ip}:${userAgent.slice(0, 200)}`, "utf8")
        .digest("hex")
        .slice(0, 32);
}

export function parseUserAgentFamily(userAgent: string | null | undefined): string {
    const ua = (userAgent || "").trim();
    if (!ua) return "Unknown";
    const isMobile = /android|iphone|ipad|ipod|mobile/i.test(ua);
    const device = isMobile ? "Mobile" : "Desktop";
    let browser = "Browser";
    if (/edg\//i.test(ua)) browser = "Edge";
    else if (/chrome|crios/i.test(ua)) browser = "Chrome";
    else if (/firefox|fxios/i.test(ua)) browser = "Firefox";
    else if (/safari/i.test(ua)) browser = "Safari";
    return `${device} · ${browser}`.slice(0, 64);
}

export async function listWorkspacePaymentLinks(
    workspaceOwnerId: string,
    origin?: string
): Promise<
    | { ok: true; links: PaymentLinkSummary[] }
    | { ok: false; unavailable?: boolean; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Live payment links require Supabase to be configured on this server.",
        };
    }

    const { data, error } = await supabase
        .from("invoice_payment_links")
        .select(SELECT_SUMMARY_COLS)
        .eq("workspace_owner_id", workspaceOwnerId)
        .is("revoked_at", null)
        .order("updated_at", { ascending: false })
        .limit(500);

    if (error) {
        if (isMissingSchemaError(error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Live payment links migration (0015_live_payment_links.sql) has not been applied yet.",
            };
        }
        console.error("[billmint:payment-links] list error:", error.message);
        return { ok: false, error: "Could not load live payment links." };
    }

    return {
        ok: true,
        links: (data ?? []).map((row) =>
            mapSummary(row as Partial<DbPaymentLinkRow>, origin)
        ),
    };
}

export async function upsertInvoicePaymentLink(params: {
    workspaceOwnerId: string;
    actorUserId: string;
    invoice: InvoiceType;
    paymentStatus?: PaymentStatus;
    paidAmount?: number;
    hideBranding: boolean;
    origin?: string;
}): Promise<
    | { ok: true; link: PaymentLinkSummary; created: boolean }
    | { ok: false; status: number; code?: string; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            status: 503,
            code: "links_unavailable",
            error: "Live payment links require Supabase to be configured on this server.",
        };
    }

    const extracted = extractSafeInvoiceFields(params.invoice);
    if (!extracted.invoiceNumber) {
        return {
            ok: false,
            status: 400,
            error: "Add an invoice number before creating a live payment link.",
        };
    }

    const hasExplicitStatus = params.paymentStatus !== undefined;
    const hasExplicitPaidAmount = params.paidAmount !== undefined;
    const fallbackStatus = normalizeStatus(
        params.paymentStatus ?? params.invoice?.details?.paymentStatus ?? "unpaid"
    );
    const fallbackPaidAmount = toFiniteNonNegative(
        params.paidAmount ?? params.invoice?.details?.paidAmount ?? 0
    );

    // Check only ACTIVE (non-revoked) links so revoked slugs stay permanently dead.
    const existing = await supabase
        .from("invoice_payment_links")
        .select(SELECT_UPSERT_LOOKUP_COLS)
        .eq("workspace_owner_id", params.workspaceOwnerId)
        .eq("invoice_number", extracted.invoiceNumber)
        .is("revoked_at", null)
        .maybeSingle();

    if (existing.error) {
        if (isMissingSchemaError(existing.error)) {
            return {
                ok: false,
                status: 503,
                code: "links_unavailable",
                error: "Live payment links migration (0015_live_payment_links.sql) has not been applied yet.",
            };
        }
        console.error("[billmint:payment-links] lookup error:", existing.error.message);
        return { ok: false, status: 500, error: "Could not create live payment link." };
    }

    const nowIso = new Date().toISOString();

    if (existing.data) {
        const existingRow = existing.data as Partial<DbPaymentLinkRow>;
        const existingClientId = (existingRow.client_invoice_id || "").trim();
        const incomingClientId = extracted.clientInvoiceId || "";
        const isDifferentInvoice =
            Boolean(existingClientId) &&
            Boolean(incomingClientId) &&
            existingClientId !== incomingClientId;

        if (isDifferentInvoice) {
            // Same invoice number reused for a different invoice identity:
            // permanently revoke the previous public link so the old client
            // can never see the new client invoice via the old URL.
            const { error: rotateError } = await supabase
                .from("invoice_payment_links")
                .update({
                    is_active: false,
                    revoked_at: nowIso,
                    updated_at: nowIso,
                })
                .eq("id", existingRow.id!)
                .eq("workspace_owner_id", params.workspaceOwnerId)
                .is("revoked_at", null);
            if (rotateError) {
                console.error("[billmint:payment-links] rotate revoke error:", rotateError.message);
                return { ok: false, status: 500, error: "Could not rotate live payment link." };
            }
        } else {
            const existingTotal = toFiniteNonNegative(existingRow.total_amount);
            const existingPaid = toFiniteNonNegative(existingRow.paid_amount);
            const existingStatus = normalizeStatus(existingRow.payment_status);
            const totalIncreasedPastPaid =
                !hasExplicitStatus &&
                existingStatus === "paid" &&
                extracted.totalAmount > existingTotal &&
                extracted.totalAmount > existingPaid;

            const updatePayload: Record<string, unknown> = {
                invoice_snapshot: extracted.snapshot,
                total_amount: extracted.totalAmount,
                currency: extracted.currency,
                upi_id: extracted.upiId,
                due_date: extracted.dueDate,
                hide_branding: params.hideBranding,
                updated_at: nowIso,
            };
            if (!existingClientId && incomingClientId) {
                updatePayload.client_invoice_id = incomingClientId;
            }
            if (hasExplicitStatus) {
                updatePayload.payment_status = fallbackStatus;
            } else if (totalIncreasedPastPaid) {
                updatePayload.payment_status = "partial";
                updatePayload.paid_amount = existingPaid > 0 ? existingPaid : existingTotal;
            }
            if (hasExplicitPaidAmount) {
                updatePayload.paid_amount = fallbackPaidAmount;
            } else if (hasExplicitStatus && fallbackStatus === "paid") {
                updatePayload.paid_amount = extracted.totalAmount;
            } else if (hasExplicitStatus && fallbackStatus === "unpaid") {
                updatePayload.paid_amount = 0;
            }

            let updateQuery = supabase
                .from("invoice_payment_links")
                .update(updatePayload)
                .eq("id", existingRow.id!)
                .eq("workspace_owner_id", params.workspaceOwnerId)
                .is("revoked_at", null);
            if (totalIncreasedPastPaid) {
                updateQuery = updateQuery
                    .eq("payment_status", "paid")
                    .eq("total_amount", existingTotal)
                    .eq("paid_amount", existingPaid);
            }
            let { data: updated, error: updateError } = await updateQuery
                .select(SELECT_SUMMARY_COLS)
                .maybeSingle();

            if (!updateError && !updated && totalIncreasedPastPaid) {
                // Concurrent status change raced with paid->partial downgrade;
                // retry updating invoice snapshot without clobbering status/paid_amount.
                const safeRetryPayload: Record<string, unknown> = {
                    invoice_snapshot: extracted.snapshot,
                    total_amount: extracted.totalAmount,
                    currency: extracted.currency,
                    upi_id: extracted.upiId,
                    due_date: extracted.dueDate,
                    hide_branding: params.hideBranding,
                    updated_at: nowIso,
                };
                if (!existingClientId && incomingClientId) {
                    safeRetryPayload.client_invoice_id = incomingClientId;
                }
                const retryRes = await supabase
                    .from("invoice_payment_links")
                    .update(safeRetryPayload)
                    .eq("id", existingRow.id!)
                    .eq("workspace_owner_id", params.workspaceOwnerId)
                    .is("revoked_at", null)
                    .select(SELECT_SUMMARY_COLS)
                    .maybeSingle();
                updated = retryRes.data;
                updateError = retryRes.error;
            }

            if (updateError?.message?.includes("workspace_erased")) {
                return { ok: false, status: 409, error: "This account was recently erased." };
            }
            if (updateError || !updated) {
                console.error("[billmint:payment-links] update error:", updateError?.message);
                return { ok: false, status: 500, error: "Could not update live payment link." };
            }

            return {
                ok: true,
                created: false,
                link: mapSummary(updated as Partial<DbPaymentLinkRow>, params.origin),
            };
        }
    }

    for (let attempt = 0; attempt < MAX_SLUG_RETRIES; attempt++) {
        const slug = generateSlug(DEFAULT_SLUG_LENGTH);
        const { data: inserted, error: insertError } = await supabase
            .from("invoice_payment_links")
            .insert({
                workspace_owner_id: params.workspaceOwnerId,
                created_by_user_id: params.actorUserId,
                slug,
                invoice_number: extracted.invoiceNumber,
                client_invoice_id: extracted.clientInvoiceId,
                invoice_snapshot: extracted.snapshot,
                payment_status: fallbackStatus,
                paid_amount: fallbackPaidAmount,
                total_amount: extracted.totalAmount,
                currency: extracted.currency,
                upi_id: extracted.upiId,
                due_date: extracted.dueDate,
                hide_branding: params.hideBranding,
                is_active: true,
                updated_at: nowIso,
            })
            .select(SELECT_SUMMARY_COLS)
            .single();

        if (!insertError && inserted) {
            return {
                ok: true,
                created: true,
                link: mapSummary(inserted as Partial<DbPaymentLinkRow>, params.origin),
            };
        }

        if (insertError?.code === "23505") {
            const msg = (insertError.message || "").toLowerCase();
            if (msg.includes("slug")) {
                continue;
            }
            // Concurrent create for same active (workspace_owner_id, invoice_number) — update active row only
            const { data: raceRow } = await supabase
                .from("invoice_payment_links")
                .select(SELECT_UPSERT_LOOKUP_COLS)
                .eq("workspace_owner_id", params.workspaceOwnerId)
                .eq("invoice_number", extracted.invoiceNumber)
                .is("revoked_at", null)
                .maybeSingle();
            if (raceRow) {
                const r = raceRow as Partial<DbPaymentLinkRow>;
                const rClientId = (r.client_invoice_id || "").trim();
                const incomingClientId = extracted.clientInvoiceId || "";
                if (rClientId && incomingClientId && rClientId !== incomingClientId) {
                    // Concurrent creation for same invoice number with different identity:
                    // revoke the other row and retry insert with a brand-new slug.
                    const { error: rotateRaceError } = await supabase
                        .from("invoice_payment_links")
                        .update({
                            is_active: false,
                            revoked_at: nowIso,
                            updated_at: nowIso,
                        })
                        .eq("id", r.id!)
                        .eq("workspace_owner_id", params.workspaceOwnerId)
                        .is("revoked_at", null);
                    if (rotateRaceError) {
                        console.error("[billmint:payment-links] race rotate error:", rotateRaceError.message);
                        return {
                            ok: false,
                            status: 500,
                            error: "Could not rotate live payment link.",
                        };
                    }
                    continue;
                }
                const rTotal = toFiniteNonNegative(r.total_amount);
                const rPaid = toFiniteNonNegative(r.paid_amount);
                const rStatus = normalizeStatus(r.payment_status);
                const rTotalIncreased =
                    !hasExplicitStatus &&
                    rStatus === "paid" &&
                    extracted.totalAmount > rTotal &&
                    extracted.totalAmount > rPaid;
                const racePayload: Record<string, unknown> = {
                    invoice_snapshot: extracted.snapshot,
                    total_amount: extracted.totalAmount,
                    currency: extracted.currency,
                    upi_id: extracted.upiId,
                    due_date: extracted.dueDate,
                    hide_branding: params.hideBranding,
                    updated_at: nowIso,
                };
                if (!rClientId && incomingClientId) {
                    racePayload.client_invoice_id = incomingClientId;
                }
                if (hasExplicitStatus) {
                    racePayload.payment_status = fallbackStatus;
                } else if (rTotalIncreased) {
                    racePayload.payment_status = "partial";
                    racePayload.paid_amount = rPaid > 0 ? rPaid : rTotal;
                }
                if (hasExplicitPaidAmount) {
                    racePayload.paid_amount = fallbackPaidAmount;
                } else if (hasExplicitStatus && fallbackStatus === "paid") {
                    racePayload.paid_amount = extracted.totalAmount;
                } else if (hasExplicitStatus && fallbackStatus === "unpaid") {
                    racePayload.paid_amount = 0;
                }
                let raceQuery = supabase
                    .from("invoice_payment_links")
                    .update(racePayload)
                    .eq("id", r.id!)
                    .eq("workspace_owner_id", params.workspaceOwnerId)
                    .is("revoked_at", null);
                if (rTotalIncreased) {
                    raceQuery = raceQuery
                        .eq("payment_status", "paid")
                        .eq("total_amount", rTotal)
                        .eq("paid_amount", rPaid);
                }
                let { data: raceUpdated, error: raceUpdateError } = await raceQuery
                    .select(SELECT_SUMMARY_COLS)
                    .maybeSingle();
                if (!raceUpdateError && !raceUpdated && rTotalIncreased) {
                    const safeRaceRetry: Record<string, unknown> = {
                        invoice_snapshot: extracted.snapshot,
                        total_amount: extracted.totalAmount,
                        currency: extracted.currency,
                        upi_id: extracted.upiId,
                        due_date: extracted.dueDate,
                        hide_branding: params.hideBranding,
                        updated_at: nowIso,
                    };
                    const retryRaceRes = await supabase
                        .from("invoice_payment_links")
                        .update(safeRaceRetry)
                        .eq("id", r.id!)
                        .eq("workspace_owner_id", params.workspaceOwnerId)
                        .is("revoked_at", null)
                        .select(SELECT_SUMMARY_COLS)
                        .maybeSingle();
                    raceUpdated = retryRaceRes.data;
                    raceUpdateError = retryRaceRes.error;
                }
                if (!raceUpdateError && raceUpdated) {
                    return {
                        ok: true,
                        created: false,
                        link: mapSummary(raceUpdated as Partial<DbPaymentLinkRow>, params.origin),
                    };
                }
                console.error("[billmint:payment-links] race update error:", raceUpdateError?.message);
                return {
                    ok: false,
                    status: 500,
                    error: "Could not sync concurrent live payment link update.",
                };
            }
        }

        if (insertError?.message?.includes("workspace_erased")) {
            return { ok: false, status: 409, error: "This account was recently erased." };
        }
        console.error("[billmint:payment-links] insert error:", insertError?.message);
        return { ok: false, status: 500, error: "Could not create live payment link." };
    }

    return { ok: false, status: 500, error: "Could not allocate a unique link. Please retry." };
}

export async function updateWorkspacePaymentLink(params: {
    workspaceOwnerId: string;
    slug: string;
    paymentStatus?: PaymentStatus;
    paidAmount?: number;
    isActive?: boolean;
    origin?: string;
}): Promise<
    | { ok: true; link: PaymentLinkSummary }
    | { ok: false; status: number; error: string }
> {
    if (!isValidPaymentLinkSlug(params.slug)) {
        return { ok: false, status: 400, error: "Invalid payment link ID." };
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return { ok: false, status: 503, error: "Database is not configured." };
    }

    const cleanSlug = params.slug.trim();
    const basePatch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
    };
    const needsDerivedPaid =
        params.paymentStatus !== undefined &&
        normalizeStatus(params.paymentStatus) === "paid" &&
        params.paidAmount === undefined;

    if (params.paymentStatus !== undefined) {
        const nextStatus = normalizeStatus(params.paymentStatus);
        basePatch.payment_status = nextStatus;
        if (params.paidAmount === undefined && (nextStatus === "unpaid" || nextStatus === "draft")) {
            basePatch.paid_amount = 0;
        }
    }
    if (params.paidAmount !== undefined) {
        basePatch.paid_amount = toFiniteNonNegative(params.paidAmount);
    }
    if (params.isActive === false) {
        basePatch.is_active = false;
        basePatch.revoked_at = new Date().toISOString();
    } else if (params.isActive === true) {
        basePatch.is_active = true;
    }

    let data: Record<string, unknown> | null = null;
    let error: { code?: string; message?: string } | null = null;

    if (needsDerivedPaid) {
        for (let attempt = 0; attempt < 3; attempt++) {
            const { data: currentRow, error: curErr } = await supabase
                .from("invoice_payment_links")
                .select("total_amount")
                .eq("workspace_owner_id", params.workspaceOwnerId)
                .eq("slug", cleanSlug)
                .is("revoked_at", null)
                .maybeSingle();
            if (curErr) {
                error = curErr;
                break;
            }
            if (!currentRow) {
                data = null;
                break;
            }
            const observedTotal = toFiniteNonNegative(
                (currentRow as Partial<DbPaymentLinkRow>).total_amount
            );
            const res = await supabase
                .from("invoice_payment_links")
                .update({ ...basePatch, paid_amount: observedTotal })
                .eq("workspace_owner_id", params.workspaceOwnerId)
                .eq("slug", cleanSlug)
                .eq("total_amount", (currentRow as Partial<DbPaymentLinkRow>).total_amount)
                .is("revoked_at", null)
                .select(SELECT_SUMMARY_COLS)
                .maybeSingle();
            error = res.error;
            if (res.error || res.data) {
                data = res.data as Record<string, unknown> | null;
                break;
            }
        }
    } else {
        const res = await supabase
            .from("invoice_payment_links")
            .update(basePatch)
            .eq("workspace_owner_id", params.workspaceOwnerId)
            .eq("slug", cleanSlug)
            .is("revoked_at", null)
            .select(SELECT_SUMMARY_COLS)
            .maybeSingle();
        data = res.data as Record<string, unknown> | null;
        error = res.error;
    }

    if (error) {
        if (isMissingSchemaError(error)) {
            return { ok: false, status: 503, error: "Live payment links migration missing." };
        }
        console.error("[billmint:payment-links] patch error:", error.message);
        return { ok: false, status: 500, error: "Could not update payment link." };
    }
    if (!data) {
        const { data: revokedRow } = await supabase
            .from("invoice_payment_links")
            .select("id")
            .eq("workspace_owner_id", params.workspaceOwnerId)
            .eq("slug", cleanSlug)
            .not("revoked_at", "is", null)
            .maybeSingle();
        if (revokedRow) {
            return {
                ok: false,
                status: 409,
                error: "This payment link was revoked and cannot be reactivated. Create a new live link instead.",
            };
        }
        return { ok: false, status: 404, error: "Live payment link not found." };
    }

    return { ok: true, link: mapSummary(data as Partial<DbPaymentLinkRow>, params.origin) };
}

export async function revokeWorkspacePaymentLink(params: {
    workspaceOwnerId: string;
    slug: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
    if (!isValidPaymentLinkSlug(params.slug)) {
        return { ok: false, status: 400, error: "Invalid payment link ID." };
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return { ok: false, status: 503, error: "Database is not configured." };
    }

    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
        .from("invoice_payment_links")
        .update({
            is_active: false,
            revoked_at: nowIso,
            updated_at: nowIso,
        })
        .eq("workspace_owner_id", params.workspaceOwnerId)
        .eq("slug", params.slug.trim())
        .select("id")
        .maybeSingle();

    if (error) {
        console.error("[billmint:payment-links] revoke error:", error.message);
        return { ok: false, status: 500, error: "Could not revoke payment link." };
    }
    if (!data) {
        return { ok: false, status: 404, error: "Live payment link not found." };
    }

    return { ok: true };
}

/**
 * Fetches a public invoice payload for `/i/[slug]`.
 * Never exposes owner IDs, viewer telemetry, or revoked invoices.
 */
export async function getPublicPaymentLinkBySlug(
    slug: string
): Promise<PublicInvoiceLinkPayload | null> {
    const cleanSlug = slug.trim();
    if (!isValidPaymentLinkSlug(cleanSlug)) return null;

    const supabase = getSupabaseAdmin();
    if (!supabase) return null;

    const { data, error } = await supabase
        .from("invoice_payment_links")
        .select(SELECT_PUBLIC_COLS)
        .eq("slug", cleanSlug)
        .eq("is_active", true)
        .is("revoked_at", null)
        .maybeSingle();

    if (error) {
        if (!isMissingSchemaError(error)) {
            console.warn("[billmint:payment-links] public read error:", error.message);
        }
        return null;
    }

    if (!data) return null;
    const row = data as Partial<DbPaymentLinkRow>;
    const totalAmount = toFiniteNonNegative(row.total_amount);
    const paidAmount = toFiniteNonNegative(row.paid_amount);
    const paymentStatus = normalizeStatus(row.payment_status);
    const effectivePaymentStatus: PaymentStatus =
        paymentStatus === "paid" && paidAmount > 0 && totalAmount > paidAmount
            ? "partial"
            : paymentStatus;
    const balanceDue =
        effectivePaymentStatus === "paid" || effectivePaymentStatus === "draft"
            ? 0
            : effectivePaymentStatus === "partial"
              ? Math.max(0, Number((totalAmount - paidAmount).toFixed(2)))
              : totalAmount;

    const cleanSnapshot = stripInternalInvoiceFields(
        (row.invoice_snapshot ?? {}) as InvoiceType
    );
    if (
        effectivePaymentStatus !== "unpaid" &&
        cleanSnapshot.details?.paymentInformation?.upiId
    ) {
        // Avoid rendering a stale full-total UPI QR inside the template when partial/paid/draft.
        cleanSnapshot.details.paymentInformation.upiId = "";
    }

    return {
        slug: String(row.slug ?? cleanSlug),
        invoiceNumber: String(row.invoice_number ?? ""),
        invoiceSnapshot: cleanSnapshot,
        paymentStatus: effectivePaymentStatus,
        paidAmount,
        totalAmount,
        balanceDue,
        currency: String(row.currency || "INR").toUpperCase(),
        upiId:
            typeof row.upi_id === "string" && isValidUpiId(row.upi_id.trim())
                ? row.upi_id.trim()
                : null,
        dueDate: typeof row.due_date === "string" ? row.due_date : null,
        hideBranding: Boolean(row.hide_branding),
        telegramDeepLink: buildTelegramDeepLink(String(row.slug ?? cleanSlug)),
        updatedAt: String(row.updated_at ?? ""),
    };
}

/**
 * Records a view, UPI tap, or PDF print event for `/i/[slug]`.
 * Automatically ignores link-preview bots (WhatsApp, Slack, Googlebot, etc.)
 * and deduplicates repeated refreshes within 5 minutes (30s for click events).
 */
export async function recordPublicPaymentLinkEvent(params: {
    slug: string;
    ip: string;
    userAgent: string | null;
    eventType: PaymentLinkEventType;
}): Promise<{ recorded: boolean; ignoredBot?: boolean }> {
    const cleanSlug = params.slug.trim();
    if (!isValidPaymentLinkSlug(cleanSlug)) return { recorded: false };

    if (params.eventType === "view" && isLikelyLinkPreviewBot(params.userAgent)) {
        return { recorded: false, ignoredBot: true };
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) return { recorded: false };

    const viewerHash = hashViewerFingerprint(
        params.ip || "anon",
        params.userAgent || ""
    );
    const userAgentFamily = parseUserAgentFamily(params.userAgent);
    const dedupeSeconds = params.eventType === "view" ? 300 : 30;

    const { data, error } = await supabase.rpc("record_invoice_link_view", {
        p_slug: cleanSlug,
        p_viewer_hash: viewerHash,
        p_event_type: params.eventType,
        p_user_agent_family: userAgentFamily,
        p_dedupe_seconds: dedupeSeconds,
    });

    if (error) {
        if (!isMissingSchemaError(error)) {
            console.warn("[billmint:payment-links] track rpc error:", error.message);
        }
        return { recorded: false };
    }

    const first = Array.isArray(data) ? data[0] : data;
    return { recorded: Boolean((first as { recorded?: boolean } | null)?.recorded) };
}
