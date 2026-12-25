import {
  type BusinessProfile,
  getBusinessProfileMutationEpoch,
  overwriteBusinessProfileFromSync,
  readBusinessProfile,
} from "@/lib/businessProfile";
import {
  clearLocalAccountDataIfSwitched,
  CLOUD_SYNC_META_KEY,
  type CloudSyncMeta,
  createNullProtoNumberDict,
  dispatchCloudSynced,
  normalizeCloudSyncMeta,
  readCloudSyncMeta,
  waitForPendingMetaTouches,
} from "@/lib/cloudSyncMeta";
import {
  getPartyMutationEpoch,
  readParties,
  replacePartiesFromSync,
  type SavedParty,
} from "@/lib/partyStore";
import { readProState } from "@/lib/proStore";
import { formatCalendarSafeDate } from "@/lib/schemas";
import { readSecure, updateSecure } from "@/lib/secureStore";
import type { InvoiceType } from "@/types";

export const SAVED_INVOICES_KEY = "savedInvoices";
const SYNC_BATCH_LIMIT = 250;
const MAX_SYNC_PASSES = 3;

export type CloudSyncApiSnapshot = {
  ok: boolean;
  userId?: string;
  syncedAt?: number;
  invoices?: InvoiceType[];
  deletedInvoices?: Array<{ invoiceNumber: string; deletedAtMs: number }>;
  businessProfile?: BusinessProfile | null;
  businessProfileUpdatedAtMs?: number;
  senders?: SavedParty[];
  sendersUpdatedAtMs?: number;
  receivers?: SavedParty[];
  receiversUpdatedAtMs?: number;
  stats?: {
    uploaded: number;
    updatedFromCloud: number;
    deleted: number;
  };
  error?: string;
};

export type CloudSyncResult =
  | {
      ok: true;
      syncedAt: number;
      invoices: InvoiceType[];
      stats?: { uploaded: number; updatedFromCloud: number; deleted: number };
    }
  | { ok: false; status?: number; error: string };

function normalizeInvoiceForSync(inv: InvoiceType): InvoiceType {
  const cloned = JSON.parse(JSON.stringify(inv)) as InvoiceType;
  if (cloned.details) {
    if (typeof cloned.details.invoiceDate === "string") {
      cloned.details.invoiceDate = formatCalendarSafeDate(
        cloned.details.invoiceDate
      ) as unknown as InvoiceType["details"]["invoiceDate"];
    }
    if (typeof cloned.details.dueDate === "string") {
      cloned.details.dueDate = formatCalendarSafeDate(
        cloned.details.dueDate
      ) as unknown as InvoiceType["details"]["dueDate"];
    }
    if (
      typeof cloned.details.savedAtMs !== "number" ||
      !Number.isFinite(cloned.details.savedAtMs) ||
      cloned.details.savedAtMs < 0
    ) {
      cloned.details.savedAtMs = 0;
    }
  }
  return cloned;
}

function getInvoiceTs(inv: InvoiceType): number {
  const raw = Number(inv.details?.savedAtMs ?? 0);
  return Number.isFinite(raw) && raw >= 0 ? Math.trunc(raw) : 0;
}

export function mergeInvoicesLww(
  localInvoices: InvoiceType[],
  cloudInvoices: InvoiceType[],
  cloudDeleted: Array<{ invoiceNumber: string; deletedAtMs: number }>,
  localDeleted: Record<string, number>
): InvoiceType[] {
  const map = new Map<
    string,
    { kind: "active"; invoice: InvoiceType; ts: number } | { kind: "deleted"; ts: number }
  >();

  for (const inv of localInvoices) {
    const num = inv.details?.invoiceNumber;
    if (!num || !num.trim()) continue;
    const ts = getInvoiceTs(inv);
    const prev = map.get(num);
    if (!prev || ts >= prev.ts) {
      map.set(num, { kind: "active", invoice: inv, ts });
    }
  }

  for (const [num, deletedAtMs] of Object.entries(localDeleted)) {
    if (!num.trim()) continue;
    const prev = map.get(num);
    if (!prev || deletedAtMs >= prev.ts) {
      map.set(num, { kind: "deleted", ts: deletedAtMs });
    }
  }

  for (const inv of cloudInvoices) {
    const num = inv.details?.invoiceNumber;
    if (!num || !num.trim()) continue;
    const ts = getInvoiceTs(inv);
    const prev = map.get(num);
    if (!prev || ts > prev.ts) {
      map.set(num, { kind: "active", invoice: inv, ts });
    }
  }

  for (const del of cloudDeleted) {
    const num = del.invoiceNumber;
    if (!num || !num.trim()) continue;
    const prev = map.get(num);
    if (!prev || del.deletedAtMs >= prev.ts) {
      map.set(num, { kind: "deleted", ts: del.deletedAtMs });
    }
  }

  const merged: InvoiceType[] = [];
  for (const entry of map.values()) {
    if (entry.kind === "active") {
      merged.push(entry.invoice);
    }
  }

  merged.sort((a, b) => getInvoiceTs(b) - getInvoiceTs(a));
  return merged;
}

function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  if (items.length === 0) return [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

let inflightSync: Promise<CloudSyncResult> | null = null;
let syncRequestEpoch = 0;
let activeSyncEpoch = 0;
let rerunRequested = false;
let latestExpectedUserId: string | null | undefined;
let successorTimer: ReturnType<typeof setTimeout> | null = null;

export function notifyLocalCloudMutation(): void {
  syncRequestEpoch += 1;
  if (inflightSync) {
    rerunRequested = true;
  }
}

async function performSyncOnce(
  startEpoch: number,
  expectedUserId?: string | null
): Promise<CloudSyncResult> {
  const pushTimestampMs = Date.now();

  await waitForPendingMetaTouches();

  const initialProState = await readProState().catch(() => null);
  const resolvedUserId =
    expectedUserId !== undefined
      ? expectedUserId
      : (initialProState?.boundUserId ?? null);

  if (resolvedUserId) {
    await clearLocalAccountDataIfSwitched(
      resolvedUserId,
      initialProState?.boundUserId ?? null
    ).catch(() => false);
  }

  const profileEpochAtStart = getBusinessProfileMutationEpoch();
  const senderEpochAtStart = getPartyMutationEpoch("sender");
  const receiverEpochAtStart = getPartyMutationEpoch("receiver");

  const [proState, localInvoicesRaw, localProfile, localSenders, localReceivers, meta] =
    await Promise.all([
      readProState().catch(() => null),
      readSecure<InvoiceType[]>(SAVED_INVOICES_KEY).catch(() => null),
      readBusinessProfile().catch(() => null),
      readParties("sender").catch(() => []),
      readParties("receiver").catch(() => []),
      readCloudSyncMeta().catch(() => normalizeCloudSyncMeta(null)),
    ]);

  if (
    expectedUserId !== undefined &&
    expectedUserId !== null &&
    proState?.boundUserId &&
    proState.boundUserId !== expectedUserId
  ) {
    return {
      ok: false,
      status: 409,
      error: "Signed-in account changed before sync could start.",
    };
  }

  const localInvoices = Array.isArray(localInvoicesRaw) ? localInvoicesRaw : [];
  const deletedInvoices = Object.entries(meta.deletedInvoices).map(
    ([invoiceNumber, deletedAtMs]) => ({ invoiceNumber, deletedAtMs })
  );

  // Bootstrap legacy populated profile/parties created before sync metadata existed
  // so an empty cloud account accepts and propagates them to other devices.
  const effectiveProfileUpdatedAtMs =
    localProfile && meta.businessProfileUpdatedAtMs === 0
      ? 1
      : meta.businessProfileUpdatedAtMs;
  const effectiveSendersUpdatedAtMs =
    localSenders.length > 0 && meta.sendersUpdatedAtMs === 0
      ? 1
      : meta.sendersUpdatedAtMs;
  const effectiveReceiversUpdatedAtMs =
    localReceivers.length > 0 && meta.receiversUpdatedAtMs === 0
      ? 1
      : meta.receiversUpdatedAtMs;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (proState?.licenseKey) {
    headers["x-billmint-license"] = proState.licenseKey.trim().toUpperCase();
  }
  if (resolvedUserId) {
    headers["x-billmint-user-id"] = resolvedUserId;
  }

  const normalizedInvoices = localInvoices.map(normalizeInvoiceForSync);
  const invoiceBatches = chunkArray(normalizedInvoices, SYNC_BATCH_LIMIT);
  const deleteBatches = chunkArray(deletedInvoices, SYNC_BATCH_LIMIT);
  const totalBatches = Math.max(1, invoiceBatches.length, deleteBatches.length);

  let finalData: CloudSyncApiSnapshot | null = null;
  let totalUploaded = 0;
  let totalDeleted = 0;

  for (let i = 0; i < totalBatches; i += 1) {
    const isFinalBatch = i === totalBatches - 1;
    const batchInvoices = invoiceBatches[i] ?? [];
    const batchDeletes = deleteBatches[i] ?? [];

    const payload: Record<string, unknown> = {
      invoices: batchInvoices,
      deletedInvoices: batchDeletes,
    };
    if (isFinalBatch) {
      payload.businessProfile = localProfile ?? null;
      payload.businessProfileUpdatedAtMs = effectiveProfileUpdatedAtMs;
      payload.senders = localSenders;
      payload.sendersUpdatedAtMs = effectiveSendersUpdatedAtMs;
      payload.receivers = localReceivers;
      payload.receiversUpdatedAtMs = effectiveReceiversUpdatedAtMs;
    }

    let response: Response;
    try {
      response = await fetch("/api/pro/sync", {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });
    } catch {
      return {
        ok: false,
        error: "Offline or network error while syncing with BillMint Cloud.",
      };
    }

    const data = (await response.json().catch(() => ({}))) as CloudSyncApiSnapshot;
    if (!response.ok || !data.ok) {
      return {
        ok: false,
        status: response.status,
        error: data.error ?? `Cloud Sync failed (${response.status}).`,
      };
    }

    if (
      resolvedUserId &&
      data.userId !== undefined &&
      data.userId !== resolvedUserId
    ) {
      return {
        ok: false,
        status: 409,
        error: "Signed-in account changed during Cloud Sync.",
      };
    }

    totalUploaded += Number(data.stats?.uploaded ?? 0) || 0;
    totalDeleted += Number(data.stats?.deleted ?? 0) || 0;
    finalData = data;
  }

  const data = finalData;
  if (!data) {
    return { ok: false, error: "Empty Cloud Sync response." };
  }

  // Re-verify active user ownership before mutating any local browser stores.
  const postFetchProState = await readProState().catch(() => null);
  const currentActiveUserId = postFetchProState?.boundUserId ?? null;
  if (
    resolvedUserId &&
    currentActiveUserId &&
    currentActiveUserId !== resolvedUserId
  ) {
    return {
      ok: false,
      status: 409,
      error: "Signed-in account changed during Cloud Sync.",
    };
  }
  if (
    expectedUserId !== undefined &&
    expectedUserId !== null &&
    currentActiveUserId !== expectedUserId
  ) {
    return {
      ok: false,
      status: 409,
      error: "Signed-in account changed during Cloud Sync.",
    };
  }

  const cloudInvoices = Array.isArray(data.invoices) ? data.invoices : [];
  const cloudDeleted = Array.isArray(data.deletedInvoices)
    ? data.deletedInvoices
    : [];

  // Merge cloud results atomically against live storage so edits made during
  // the network round-trip are preserved via LWW timestamps.
  const currentMeta = await readCloudSyncMeta();
  const invOutcome = await updateSecure<InvoiceType[]>(
    SAVED_INVOICES_KEY,
    (current, exists) => {
      if (exists && !Array.isArray(current)) {
        return {
          ok: false,
          error: "Saved invoices storage format is invalid.",
        };
      }
      const latestLocal = Array.isArray(current) ? current : [];
      const merged = mergeInvoicesLww(
        latestLocal,
        cloudInvoices,
        cloudDeleted,
        currentMeta.deletedInvoices
      );
      return { ok: true, value: merged };
    }
  );

  if (!invOutcome.ok) {
    return {
      ok: false,
      error: invOutcome.error ?? "Could not save synced invoices locally.",
    };
  }

  const syncedInvoices = invOutcome.value;

  let appliedBusinessProfileMs: number | null = null;
  let appliedSendersMs: number | null = null;
  let appliedReceiversMs: number | null = null;
  let persistError: string | null = null;

  const serverProfileMs = Number(data.businessProfileUpdatedAtMs ?? 0) || 0;
  const shouldDownloadProfile =
    syncRequestEpoch === startEpoch &&
    data.businessProfile !== undefined &&
    (serverProfileMs > effectiveProfileUpdatedAtMs ||
      (serverProfileMs === 0 &&
        currentMeta.businessProfileUpdatedAtMs === 0 &&
        localProfile === null &&
        data.businessProfile !== null));
  if (shouldDownloadProfile) {
    const profileRes = await overwriteBusinessProfileFromSync(
      data.businessProfile ?? null,
      profileEpochAtStart
    );
    if (!profileRes.ok) {
      persistError ??= "Could not save synced business profile locally.";
    } else if (!profileRes.skipped) {
      appliedBusinessProfileMs = serverProfileMs;
    }
  } else if (
    localProfile &&
    currentMeta.businessProfileUpdatedAtMs === 0 &&
    syncRequestEpoch === startEpoch &&
    profileEpochAtStart === getBusinessProfileMutationEpoch()
  ) {
    appliedBusinessProfileMs = effectiveProfileUpdatedAtMs;
  }

  const serverSendersMs = Number(data.sendersUpdatedAtMs ?? 0) || 0;
  const shouldDownloadSenders =
    syncRequestEpoch === startEpoch &&
    Array.isArray(data.senders) &&
    (serverSendersMs > effectiveSendersUpdatedAtMs ||
      (serverSendersMs === 0 &&
        currentMeta.sendersUpdatedAtMs === 0 &&
        localSenders.length === 0 &&
        data.senders.length > 0));
  if (shouldDownloadSenders && data.senders) {
    const sendersRes = await replacePartiesFromSync(
      "sender",
      data.senders,
      senderEpochAtStart
    );
    if (!sendersRes.ok) {
      persistError ??= "Could not save synced senders locally.";
    } else if (!sendersRes.skipped) {
      appliedSendersMs = serverSendersMs;
    }
  } else if (
    localSenders.length > 0 &&
    currentMeta.sendersUpdatedAtMs === 0 &&
    syncRequestEpoch === startEpoch &&
    senderEpochAtStart === getPartyMutationEpoch("sender")
  ) {
    appliedSendersMs = effectiveSendersUpdatedAtMs;
  }

  const serverReceiversMs = Number(data.receiversUpdatedAtMs ?? 0) || 0;
  const shouldDownloadReceivers =
    syncRequestEpoch === startEpoch &&
    Array.isArray(data.receivers) &&
    (serverReceiversMs > effectiveReceiversUpdatedAtMs ||
      (serverReceiversMs === 0 &&
        currentMeta.receiversUpdatedAtMs === 0 &&
        localReceivers.length === 0 &&
        data.receivers.length > 0));
  if (shouldDownloadReceivers && data.receivers) {
    const receiversRes = await replacePartiesFromSync(
      "receiver",
      data.receivers,
      receiverEpochAtStart
    );
    if (!receiversRes.ok) {
      persistError ??= "Could not save synced receivers locally.";
    } else if (!receiversRes.skipped) {
      appliedReceiversMs = serverReceiversMs;
    }
  } else if (
    localReceivers.length > 0 &&
    currentMeta.receiversUpdatedAtMs === 0 &&
    syncRequestEpoch === startEpoch &&
    receiverEpochAtStart === getPartyMutationEpoch("receiver")
  ) {
    appliedReceiversMs = effectiveReceiversUpdatedAtMs;
  }

  const syncedAt = Number(data.syncedAt ?? Date.now()) || Date.now();
  const metaOutcome = await updateSecure<CloudSyncMeta>(
    CLOUD_SYNC_META_KEY,
    (current) => {
      const latestMeta = normalizeCloudSyncMeta(current);
      const nextDeleted = createNullProtoNumberDict();
      // Keep only tombstones that occurred AFTER this sync started
      for (const [k, ts] of Object.entries(latestMeta.deletedInvoices)) {
        if (ts > pushTimestampMs) nextDeleted[k] = ts;
      }
      return {
        ok: true,
        value: {
          ...latestMeta,
          lastSyncedAt: persistError ? latestMeta.lastSyncedAt : syncedAt,
          lastSyncUserId:
            resolvedUserId ??
            postFetchProState?.boundUserId ??
            latestMeta.lastSyncUserId,
          deletedInvoices: nextDeleted,
          businessProfileUpdatedAtMs:
            appliedBusinessProfileMs !== null
              ? Math.max(
                  latestMeta.businessProfileUpdatedAtMs,
                  appliedBusinessProfileMs
                )
              : latestMeta.businessProfileUpdatedAtMs,
          sendersUpdatedAtMs:
            appliedSendersMs !== null
              ? Math.max(latestMeta.sendersUpdatedAtMs, appliedSendersMs)
              : latestMeta.sendersUpdatedAtMs,
          receiversUpdatedAtMs:
            appliedReceiversMs !== null
              ? Math.max(latestMeta.receiversUpdatedAtMs, appliedReceiversMs)
              : latestMeta.receiversUpdatedAtMs,
        },
      };
    }
  );

  if (persistError) {
    return { ok: false, error: persistError };
  }

  if (!metaOutcome.ok) {
    return {
      ok: false,
      error: metaOutcome.error ?? "Could not save local sync metadata.",
    };
  }

  dispatchCloudSynced();

  return {
    ok: true,
    syncedAt,
    invoices: syncedInvoices,
    stats: data.stats
      ? {
          uploaded: totalUploaded,
          updatedFromCloud: data.stats.updatedFromCloud,
          deleted: totalDeleted,
        }
      : undefined,
  };
}

export async function syncCloudNow(
  expectedUserId?: string | null
): Promise<CloudSyncResult> {
  if (typeof window === "undefined") {
    return { ok: false, error: "Cloud Sync is only available in the browser." };
  }
  if (successorTimer) {
    clearTimeout(successorTimer);
    successorTimer = null;
  }
  if (expectedUserId !== undefined) {
    latestExpectedUserId = expectedUserId;
  }
  if (inflightSync) {
    if (syncRequestEpoch !== activeSyncEpoch) {
      rerunRequested = true;
    }
    return inflightSync;
  }

  const p = (async (): Promise<CloudSyncResult> => {
    let result: CloudSyncResult;
    let passes = 0;
    do {
      rerunRequested = false;
      activeSyncEpoch = syncRequestEpoch;
      result = await performSyncOnce(
        activeSyncEpoch,
        latestExpectedUserId
      );
      passes += 1;
    } while (
      (rerunRequested || syncRequestEpoch !== activeSyncEpoch) &&
      passes < MAX_SYNC_PASSES
    );
    return result;
  })().finally(() => {
    const hasPendingWork =
      rerunRequested || syncRequestEpoch !== activeSyncEpoch;
    if (inflightSync === p) inflightSync = null;
    if (hasPendingWork && !successorTimer) {
      const nextUser = latestExpectedUserId;
      successorTimer = setTimeout(() => {
        successorTimer = null;
        void syncCloudNow(nextUser);
      }, 50);
    }
  });
  inflightSync = p;
  return p;
}
