import { z } from "zod/v3";

import type { BusinessProfile } from "@/lib/businessProfile";
import type { SavedParty } from "@/lib/partyStore";
import { CloudSyncPushSchema } from "@/lib/schemas";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import type { InvoiceType } from "@/types";

export type CloudSyncPushPayload = z.infer<typeof CloudSyncPushSchema>;

export type CloudDeletedInvoice = {
    invoiceNumber: string;
    deletedAtMs: number;
    recurringScheduleId?: string;
    syncCollisionKey?: string;
    collisionOnly?: boolean;
};

export type CloudSyncSnapshot = {
    syncedAt: number;
    invoices: InvoiceType[];
    deletedInvoices: CloudDeletedInvoice[];
    businessProfile: BusinessProfile | null;
    businessProfileUpdatedAtMs: number;
    senders: SavedParty[];
    sendersUpdatedAtMs: number;
    receivers: SavedParty[];
    receiversUpdatedAtMs: number;
    stats?: {
        uploaded: number;
        updatedFromCloud: number;
        deleted: number;
    };
};

export type CloudSyncStoreResult =
    | { ok: true; snapshot: CloudSyncSnapshot }
    | { ok: false; unavailable?: boolean; error: string };

type CloudInvoiceRow = {
    id: string;
    invoice_number: string;
    invoice_data: unknown;
    payment_status: string;
    paid_amount: number | string;
    client_updated_at_ms: number | string;
    deleted_at: string | null;
};

type CloudCollisionTombstoneRow = {
    collision_key: string;
    invoice_number: string;
    deleted_at_ms: number | string;
    deleted_at: string | null;
};

type CloudSnapshotRow = {
    user_id: string;
    business_profile: unknown;
    business_profile_updated_at_ms: number | string;
    senders: unknown;
    senders_updated_at_ms: number | string;
    receivers: unknown;
    receivers_updated_at_ms: number | string;
};

const INVOICES_PAGE_SIZE = 1000;

function toSafeMs(value: unknown): number {
    const n = Number(value ?? 0);
    return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
}

function getInvoiceTimestampMs(invoice: InvoiceType): number {
    return toSafeMs(invoice.details?.savedAtMs);
}

function normalizePaymentStatus(
    status: unknown
): "unpaid" | "partial" | "paid" | "draft" {
    if (
        status === "paid" ||
        status === "partial" ||
        status === "unpaid" ||
        status === "draft"
    ) {
        return status;
    }
    return "unpaid";
}

function isMissingCloudSyncSchemaError(error: {
    code?: string;
    message?: string;
}): boolean {
    const msg = error.message ?? "";
    return (
        error.code === "42P01" ||
        error.code === "42883" ||
        error.code === "PGRST205" ||
        error.code === "PGRST202" ||
        msg.includes("cloud_invoices") ||
        msg.includes("cloud_sync_snapshots") ||
        msg.includes("merge_cloud_invoices_lww") ||
        msg.includes("merge_cloud_sync_snapshot_lww")
    );
}

async function fetchAllCloudInvoiceRows(
    supabase: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
    userId: string
): Promise<
    | { ok: true; rows: CloudInvoiceRow[] }
    | { ok: false; unavailable?: boolean; error: string }
> {
    const rows: CloudInvoiceRow[] = [];
    let lastId: string | null = null;
    for (;;) {
        let query = supabase
            .from("cloud_invoices")
            .select(
                "id, invoice_number, invoice_data, payment_status, paid_amount, client_updated_at_ms, deleted_at"
            )
            .eq("user_id", userId)
            .order("id", { ascending: true })
            .limit(INVOICES_PAGE_SIZE);

        if (lastId !== null) {
            query = query.gt("id", lastId);
        }

        const { data, error } = await query;

        if (error) {
            if (isMissingCloudSyncSchemaError(error)) {
                return {
                    ok: false,
                    unavailable: true,
                    error: "Cloud Sync database migration 0003_cloud_sync.sql has not been applied.",
                };
            }
            console.error("[billmint:cloud-sync] pull invoices error:", error.message);
            return { ok: false, error: "Could not load synced invoices." };
        }

        const batch = (data ?? []) as CloudInvoiceRow[];
        rows.push(...batch);
        if (batch.length < INVOICES_PAGE_SIZE) break;
        lastId = batch[batch.length - 1]?.id ?? null;
        if (!lastId) break;
    }

    return { ok: true, rows };
}

async function fetchAllCollisionTombstones(
    supabase: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
    userId: string
): Promise<
    | { ok: true; rows: CloudCollisionTombstoneRow[] }
    | { ok: false; error: string }
> {
    const rows: CloudCollisionTombstoneRow[] = [];
    let lastKey: string | null = null;
    for (;;) {
        let query = supabase
            .from("cloud_collision_tombstones")
            .select("collision_key, invoice_number, deleted_at_ms, deleted_at")
            .eq("user_id", userId)
            .order("collision_key", { ascending: true })
            .limit(INVOICES_PAGE_SIZE);

        if (lastKey !== null) {
            query = query.gt("collision_key", lastKey);
        }

        const { data, error } = await query;
        if (error) {
            if (
                error.code === "42P01" ||
                error.code === "PGRST205" ||
                error.code === "PGRST204"
            ) {
                return { ok: true, rows: [] };
            }
            console.error(
                "[billmint:cloud-sync] pull collision tombstones error:",
                error.message
            );
            return { ok: false, error: "Could not load synced tombstones." };
        }

        const batch = (data ?? []) as CloudCollisionTombstoneRow[];
        rows.push(...batch);
        if (batch.length < INVOICES_PAGE_SIZE) break;
        lastKey = batch[batch.length - 1]?.collision_key ?? null;
        if (!lastKey) break;
    }

    return { ok: true, rows };
}

export async function pullCloudSyncSnapshot(
    userId: string
): Promise<CloudSyncStoreResult> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Cloud Sync storage is not configured on this server.",
        };
    }

    const [invRes, colRes, snapRes] = await Promise.all([
        fetchAllCloudInvoiceRows(supabase, userId),
        fetchAllCollisionTombstones(supabase, userId),
        supabase
            .from("cloud_sync_snapshots")
            .select(
                "user_id, business_profile, business_profile_updated_at_ms, senders, senders_updated_at_ms, receivers, receivers_updated_at_ms"
            )
            .eq("user_id", userId)
            .maybeSingle(),
    ]);

    if (!invRes.ok) {
        return invRes;
    }
    if (!colRes.ok) {
        return colRes;
    }

    if (snapRes.error) {
        if (isMissingCloudSyncSchemaError(snapRes.error)) {
            return {
                ok: false,
                unavailable: true,
                error: "Cloud Sync database migration 0003_cloud_sync.sql has not been applied.",
            };
        }
        console.error("[billmint:cloud-sync] pull snapshot error:", snapRes.error.message);
        return { ok: false, error: "Could not load synced profile." };
    }

    const invoices: InvoiceType[] = [];
    const deletedInvoices: CloudDeletedInvoice[] = [];

    for (const row of invRes.rows) {
        const updatedMs = toSafeMs(row.client_updated_at_ms);
        if (row.deleted_at) {
            const delDetails =
                row.invoice_data && typeof row.invoice_data === "object"
                    ? (row.invoice_data as InvoiceType).details
                    : undefined;
            const delRecurringId = delDetails?.recurringScheduleId;
            const delCollisionKey = delDetails?.syncCollisionKey;
            deletedInvoices.push({
                invoiceNumber: row.invoice_number,
                deletedAtMs:
                    updatedMs > 0
                        ? updatedMs
                        : new Date(row.deleted_at).getTime() || 0,
                ...(typeof delRecurringId === "string" && delRecurringId.trim()
                    ? { recurringScheduleId: delRecurringId.trim() }
                    : {}),
                ...(typeof delCollisionKey === "string" && delCollisionKey.trim()
                    ? { syncCollisionKey: delCollisionKey.trim() }
                    : {}),
            });
            continue;
        }
        if (row.invoice_data && typeof row.invoice_data === "object") {
            const inv = row.invoice_data as InvoiceType;
            if (inv.details) {
                inv.details.savedAtMs =
                    updatedMs > 0 ? updatedMs : inv.details.savedAtMs;
            }
            invoices.push(inv);
        }
    }

    for (const ct of colRes.rows) {
        const collisionKey = ct.collision_key?.trim();
        if (!collisionKey) continue;
        const deletedAtMs =
            toSafeMs(ct.deleted_at_ms) ||
            (ct.deleted_at ? new Date(ct.deleted_at).getTime() || 0 : 0);
        if (deletedAtMs <= 0) continue;
        if (collisionKey.startsWith("rec:")) {
            const rest = collisionKey.slice(4);
            const sepIdx = rest.indexOf(":");
            if (sepIdx > 0) {
                const recId = rest.slice(0, sepIdx).trim();
                const invNum = ct.invoice_number || rest.slice(sepIdx + 1);
                if (recId && invNum) {
                    deletedInvoices.push({
                        invoiceNumber: invNum,
                        deletedAtMs,
                        recurringScheduleId: recId,
                    });
                    continue;
                }
            }
        }
        deletedInvoices.push({
            invoiceNumber: ct.invoice_number || collisionKey,
            deletedAtMs,
            syncCollisionKey: collisionKey,
            collisionOnly: true,
        });
    }

    invoices.sort((a, b) => getInvoiceTimestampMs(b) - getInvoiceTimestampMs(a));

    const snap = (snapRes.data ?? null) as CloudSnapshotRow | null;
    return {
        ok: true,
        snapshot: {
            syncedAt: Date.now(),
            invoices,
            deletedInvoices,
            businessProfile:
                snap?.business_profile && typeof snap.business_profile === "object"
                    ? (snap.business_profile as BusinessProfile)
                    : null,
            businessProfileUpdatedAtMs: toSafeMs(
                snap?.business_profile_updated_at_ms
            ),
            senders: snap && Array.isArray(snap.senders)
                ? (snap.senders as SavedParty[])
                : [],
            sendersUpdatedAtMs: toSafeMs(snap?.senders_updated_at_ms),
            receivers: snap && Array.isArray(snap.receivers)
                ? (snap.receivers as SavedParty[])
                : [],
            receiversUpdatedAtMs: toSafeMs(snap?.receivers_updated_at_ms),
        },
    };
}

export async function pushCloudSyncSnapshot(
    userId: string,
    payload: CloudSyncPushPayload
): Promise<CloudSyncStoreResult> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            unavailable: true,
            error: "Cloud Sync storage is not configured on this server.",
        };
    }

    // Deduplicate incoming client mutations per invoiceNumber (newest timestamp wins;
    // deletion wins ties against active writes).
    const incomingOps = new Map<
        string,
        | { kind: "active"; invoice: InvoiceType; ts: number }
        | {
              kind: "deleted";
              ts: number;
              recurringScheduleId?: string;
              syncCollisionKey?: string;
          }
    >();

    for (const rawInv of payload.invoices) {
        const inv = rawInv as InvoiceType;
        const num = inv.details?.invoiceNumber;
        if (!num || !num.trim()) continue;
        const ts = getInvoiceTimestampMs(inv);
        const prev = incomingOps.get(num);
        if (!prev || ts > prev.ts || (prev.kind === "active" && ts === prev.ts)) {
            incomingOps.set(num, { kind: "active", invoice: inv, ts });
        }
    }

    const collisionTombstoneOps = new Map<
        string,
        { invoiceNumber: string; ts: number; syncCollisionKey: string }
    >();
    const recurringTombstoneOps = new Map<
        string,
        { invoiceNumber: string; ts: number; recurringScheduleId: string }
    >();

    for (const del of payload.deletedInvoices) {
        const num = del.invoiceNumber;
        if (!num || !num.trim()) continue;
        const ts = toSafeMs(del.deletedAtMs);
        const delRecId =
            typeof del.recurringScheduleId === "string" &&
            del.recurringScheduleId.trim()
                ? del.recurringScheduleId.trim()
                : undefined;
        const delCollisionKey =
            typeof del.syncCollisionKey === "string" &&
            del.syncCollisionKey.trim()
                ? del.syncCollisionKey.trim()
                : undefined;

        if (delRecId) {
            const rk = `${num}\0${delRecId}`;
            const prevRec = recurringTombstoneOps.get(rk);
            if (!prevRec || ts >= prevRec.ts) {
                recurringTombstoneOps.set(rk, {
                    invoiceNumber: num,
                    ts,
                    recurringScheduleId: delRecId,
                });
            }
            continue;
        }

        if (delCollisionKey) {
            const prevCol = collisionTombstoneOps.get(delCollisionKey);
            if (!prevCol || ts >= prevCol.ts) {
                collisionTombstoneOps.set(delCollisionKey, {
                    invoiceNumber: num,
                    ts,
                    syncCollisionKey: delCollisionKey,
                });
            }
            if (del.collisionOnly) {
                continue;
            }
            const prev = incomingOps.get(num);
            const prevRecId =
                prev?.kind === "active"
                    ? (prev.invoice.details?.recurringScheduleId?.trim() ?? "")
                    : "";
            const prevColId =
                prev?.kind === "active"
                    ? prev.invoice.details?.syncCollisionKey?.trim() ||
                      (prev.invoice.details?.clientInvoiceId?.trim()
                          ? `cid:${prev.invoice.details.clientInvoiceId.trim()}`
                          : "")
                    : (prev?.syncCollisionKey ?? "");
            if (
                prev &&
                (prevRecId || (prevColId && prevColId !== delCollisionKey))
            ) {
                continue;
            }
        }

        const prev = incomingOps.get(num);
        if (!prev || ts >= prev.ts) {
            incomingOps.set(num, {
                kind: "deleted",
                ts,
                syncCollisionKey: delCollisionKey,
            });
        }
    }

    const rpcRows: Array<Record<string, unknown>> = [];
    for (const colOp of collisionTombstoneOps.values()) {
        rpcRows.push({
            invoice_number: colOp.invoiceNumber,
            kind: "deleted_collision",
            sync_collision_key: colOp.syncCollisionKey,
            invoice_data: {
                details: {
                    invoiceNumber: colOp.invoiceNumber,
                    savedAtMs: colOp.ts,
                    syncCollisionKey: colOp.syncCollisionKey,
                },
            },
            payment_status: "draft",
            paid_amount: 0,
            client_updated_at_ms: colOp.ts,
            deleted_at: new Date(colOp.ts > 0 ? colOp.ts : Date.now()).toISOString(),
        });
    }
    for (const recOp of recurringTombstoneOps.values()) {
        rpcRows.push({
            invoice_number: recOp.invoiceNumber,
            kind: "deleted_recurring",
            recurring_schedule_id: recOp.recurringScheduleId,
            invoice_data: {
                sender: {
                    name: "",
                    address: "",
                    zipCode: "",
                    city: "",
                    country: "",
                    phone: "",
                },
                receiver: {
                    name: "",
                    address: "",
                    zipCode: "",
                    city: "",
                    country: "",
                    phone: "",
                },
                details: {
                    invoiceNumber: recOp.invoiceNumber,
                    savedAtMs: recOp.ts,
                    recurringScheduleId: recOp.recurringScheduleId,
                },
            },
            payment_status: "draft",
            paid_amount: 0,
            client_updated_at_ms: recOp.ts,
            deleted_at: new Date(recOp.ts > 0 ? recOp.ts : Date.now()).toISOString(),
        });
    }
    for (const [invoiceNumber, op] of incomingOps) {
        if (op.kind === "deleted") {
            rpcRows.push({
                invoice_number: invoiceNumber,
                kind: "deleted",
                recurring_schedule_id: op.recurringScheduleId ?? null,
                sync_collision_key: op.syncCollisionKey ?? null,
                invoice_data: {
                    sender: {
                        name: "",
                        address: "",
                        zipCode: "",
                        city: "",
                        country: "",
                        phone: "",
                    },
                    receiver: {
                        name: "",
                        address: "",
                        zipCode: "",
                        city: "",
                        country: "",
                        phone: "",
                    },
                    details: {
                        invoiceNumber,
                        savedAtMs: op.ts,
                        ...(op.recurringScheduleId
                            ? { recurringScheduleId: op.recurringScheduleId }
                            : {}),
                        ...(op.syncCollisionKey
                            ? { syncCollisionKey: op.syncCollisionKey }
                            : {}),
                    },
                },
                payment_status: "draft",
                paid_amount: 0,
                client_updated_at_ms: op.ts,
                deleted_at: new Date(op.ts > 0 ? op.ts : Date.now()).toISOString(),
            });
        } else {
            const inv = op.invoice;
            if (inv.details) {
                inv.details.savedAtMs = op.ts;
            }
            rpcRows.push({
                invoice_number: invoiceNumber,
                kind: "active",
                invoice_data: inv,
                payment_status: normalizePaymentStatus(inv.details?.paymentStatus),
                paid_amount: Number(inv.details?.paidAmount ?? 0) || 0,
                client_updated_at_ms: op.ts,
                deleted_at: null,
            });
        }
    }

    let uploaded = 0;
    let deleted = 0;

    if (rpcRows.length > 0) {
        const { data: invRpcData, error: invRpcErr } = await supabase.rpc(
            "merge_cloud_invoices_lww",
            {
                p_user_id: userId,
                p_rows: rpcRows,
            }
        );

        if (invRpcErr) {
            if (isMissingCloudSyncSchemaError(invRpcErr)) {
                return {
                    ok: false,
                    unavailable: true,
                    error: "Cloud Sync database migration 0003_cloud_sync.sql has not been applied.",
                };
            }
            console.error(
                "[billmint:cloud-sync] merge_cloud_invoices_lww error:",
                invRpcErr.message
            );
            return {
                ok: false,
                error: "Could not save synced invoices to cloud.",
            };
        }

        const counts = Array.isArray(invRpcData)
            ? (invRpcData[0] as
                  | { uploaded_count?: number; deleted_count?: number }
                  | undefined)
            : (invRpcData as
                  | { uploaded_count?: number; deleted_count?: number }
                  | undefined);
        uploaded = Number(counts?.uploaded_count ?? 0) || 0;
        deleted = Number(counts?.deleted_count ?? 0) || 0;
    }

    const hasBusinessProfile = payload.businessProfile !== undefined;
    const hasSenders = payload.senders !== undefined;
    const hasReceivers = payload.receivers !== undefined;

    if (hasBusinessProfile || hasSenders || hasReceivers) {
        const { error: snapRpcErr } = await supabase.rpc(
            "merge_cloud_sync_snapshot_lww",
            {
                p_user_id: userId,
                p_has_business_profile: hasBusinessProfile,
                p_business_profile: hasBusinessProfile
                    ? (payload.businessProfile ?? null)
                    : null,
                p_business_profile_updated_at_ms: toSafeMs(
                    payload.businessProfileUpdatedAtMs
                ),
                p_has_senders: hasSenders,
                p_senders: hasSenders ? (payload.senders ?? []) : [],
                p_senders_updated_at_ms: toSafeMs(payload.sendersUpdatedAtMs),
                p_has_receivers: hasReceivers,
                p_receivers: hasReceivers ? (payload.receivers ?? []) : [],
                p_receivers_updated_at_ms: toSafeMs(payload.receiversUpdatedAtMs),
            }
        );

        if (snapRpcErr) {
            if (isMissingCloudSyncSchemaError(snapRpcErr)) {
                return {
                    ok: false,
                    unavailable: true,
                    error: "Cloud Sync database migration 0003_cloud_sync.sql has not been applied.",
                };
            }
            console.error(
                "[billmint:cloud-sync] merge_cloud_sync_snapshot_lww error:",
                snapRpcErr.message
            );
            return {
                ok: false,
                error: "Could not save synced business profile and parties.",
            };
        }
    }

    const finalPull = await pullCloudSyncSnapshot(userId);
    if (!finalPull.ok) return finalPull;

    const updatedFromCloud = finalPull.snapshot.invoices.reduce((acc, inv) => {
        const num = inv.details?.invoiceNumber;
        if (!num || !num.trim()) return acc;
        const incoming = incomingOps.get(num);
        if (!incoming) return acc + 1;
        if (incoming.kind === "active" && getInvoiceTimestampMs(inv) > incoming.ts) {
            return acc + 1;
        }
        return acc;
    }, 0);

    return {
        ok: true,
        snapshot: {
            ...finalPull.snapshot,
            stats: {
                uploaded,
                updatedFromCloud,
                deleted,
            },
        },
    };
}
