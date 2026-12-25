import { readSecure, removeSecure, updateSecure } from "@/lib/secureStore";

export const CLOUD_SYNC_META_KEY = "billmint:cloudSyncMeta";
export const CLOUD_SYNCED_EVENT = "billmint:cloud-synced";
export const LOCAL_DATA_UPDATED_EVENT = "billmint:local-data-updated";

const ACCOUNT_OWNED_KEYS = [
  "savedInvoices",
  "billmint:businessProfile",
  "billmint:senders",
  "billmint:clients",
];

const TOMBSTONE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const pendingMetaTouches = new Set<Promise<void>>();

function trackMetaTouch(promise: Promise<void>): Promise<void> {
  pendingMetaTouches.add(promise);
  return promise.finally(() => {
    pendingMetaTouches.delete(promise);
  });
}

export async function waitForPendingMetaTouches(): Promise<void> {
  while (pendingMetaTouches.size > 0) {
    await Promise.allSettled(Array.from(pendingMetaTouches));
  }
}

export type CloudSyncMeta = {
  lastSyncedAt: number | null;
  lastSyncUserId: string | null;
  deletedInvoices: Record<string, number>;
  businessProfileUpdatedAtMs: number;
  sendersUpdatedAtMs: number;
  receiversUpdatedAtMs: number;
};

export function createNullProtoNumberDict(): Record<string, number> {
  return Object.create(null) as Record<string, number>;
}

export function createEmptyCloudSyncMeta(): CloudSyncMeta {
  return {
    lastSyncedAt: null,
    lastSyncUserId: null,
    deletedInvoices: createNullProtoNumberDict(),
    businessProfileUpdatedAtMs: 0,
    sendersUpdatedAtMs: 0,
    receiversUpdatedAtMs: 0,
  };
}

export function normalizeCloudSyncMeta(raw: unknown): CloudSyncMeta {
  if (!raw || typeof raw !== "object") return createEmptyCloudSyncMeta();
  const obj = raw as Record<string, unknown>;
  const deletedInvoices = createNullProtoNumberDict();
  if (obj.deletedInvoices && typeof obj.deletedInvoices === "object") {
    for (const [k, v] of Object.entries(
      obj.deletedInvoices as Record<string, unknown>
    )) {
      const num = Number(v);
      if (k.trim() && Number.isFinite(num) && num > 0) {
        deletedInvoices[k] = Math.trunc(num);
      }
    }
  }
  const toMs = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
  };
  return {
    lastSyncedAt:
      typeof obj.lastSyncedAt === "number" && Number.isFinite(obj.lastSyncedAt)
        ? obj.lastSyncedAt
        : null,
    lastSyncUserId:
      typeof obj.lastSyncUserId === "string" && obj.lastSyncUserId.trim()
        ? obj.lastSyncUserId
        : null,
    deletedInvoices,
    businessProfileUpdatedAtMs: toMs(obj.businessProfileUpdatedAtMs),
    sendersUpdatedAtMs: toMs(obj.sendersUpdatedAtMs),
    receiversUpdatedAtMs: toMs(obj.receiversUpdatedAtMs),
  };
}

export function dispatchLocalDataUpdated(entity: string): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(LOCAL_DATA_UPDATED_EVENT, { detail: { entity } })
    );
  }
}

export function dispatchCloudSynced(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CLOUD_SYNCED_EVENT));
  }
}

export async function readCloudSyncMeta(): Promise<CloudSyncMeta> {
  const stored = await readSecure<CloudSyncMeta>(CLOUD_SYNC_META_KEY);
  return normalizeCloudSyncMeta(stored);
}

/**
 * Clears account-owned local stores when switching from a previously synced or
 * signed-in user to a different user, preventing Account A's data from being
 * uploaded into Account B. Preserves local guest data when signing in for the
 * first time (`lastSyncUserId === null` and `previousUserId === null`).
 */
export async function clearLocalAccountDataIfSwitched(
  nextUserId: string | null | undefined,
  previousUserId?: string | null
): Promise<boolean> {
  const trimmedNext = nextUserId?.trim() || null;
  if (!trimmedNext) return false;

  const meta = await readCloudSyncMeta();
  const knownPrevUser = meta.lastSyncUserId ?? previousUserId?.trim() ?? null;
  if (!knownPrevUser || knownPrevUser === trimmedNext) {
    return false;
  }

  await Promise.all(ACCOUNT_OWNED_KEYS.map((key) => removeSecure(key)));
  await updateSecure<CloudSyncMeta>(CLOUD_SYNC_META_KEY, () => ({
    ok: true,
    value: {
      ...createEmptyCloudSyncMeta(),
      lastSyncUserId: trimmedNext,
    },
  }));
  dispatchCloudSynced();
  return true;
}

export async function recordDeletedInvoiceTombstone(
  invoiceNumber: string,
  deletedAtMs: number = Date.now()
): Promise<void> {
  if (!invoiceNumber.trim()) return;
  await trackMetaTouch(
    (async () => {
      await updateSecure<CloudSyncMeta>(CLOUD_SYNC_META_KEY, (current) => {
        const meta = normalizeCloudSyncMeta(current);
        const cutoff = Date.now() - TOMBSTONE_MAX_AGE_MS;
        const pruned = createNullProtoNumberDict();
        for (const [k, ts] of Object.entries(meta.deletedInvoices)) {
          if (ts >= cutoff) pruned[k] = ts;
        }
        const prevTs = Object.prototype.hasOwnProperty.call(
          pruned,
          invoiceNumber
        )
          ? pruned[invoiceNumber]
          : 0;
        pruned[invoiceNumber] = Math.max(prevTs, deletedAtMs);
        return {
          ok: true,
          value: {
            ...meta,
            deletedInvoices: pruned,
          },
        };
      });
      dispatchLocalDataUpdated("invoice:delete");
    })()
  );
}

export async function clearDeletedInvoiceTombstone(
  invoiceNumber: string
): Promise<void> {
  if (!invoiceNumber.trim()) return;
  await updateSecure<CloudSyncMeta>(CLOUD_SYNC_META_KEY, (current) => {
    const meta = normalizeCloudSyncMeta(current);
    if (
      !Object.prototype.hasOwnProperty.call(meta.deletedInvoices, invoiceNumber)
    ) {
      return { ok: true, value: meta };
    }
    const nextDeleted = Object.assign(
      createNullProtoNumberDict(),
      meta.deletedInvoices
    );
    delete nextDeleted[invoiceNumber];
    return {
      ok: true,
      value: {
        ...meta,
        deletedInvoices: nextDeleted,
      },
    };
  });
}

export async function touchCloudSyncEntity(
  entity: "businessProfile" | "senders" | "receivers",
  timestampMs: number = Date.now()
): Promise<void> {
  await trackMetaTouch(
    (async () => {
      await updateSecure<CloudSyncMeta>(CLOUD_SYNC_META_KEY, (current) => {
        const meta = normalizeCloudSyncMeta(current);
        if (entity === "businessProfile") {
          return {
            ok: true,
            value: {
              ...meta,
              businessProfileUpdatedAtMs: Math.max(
                meta.businessProfileUpdatedAtMs,
                timestampMs
              ),
            },
          };
        }
        if (entity === "senders") {
          return {
            ok: true,
            value: {
              ...meta,
              sendersUpdatedAtMs: Math.max(
                meta.sendersUpdatedAtMs,
                timestampMs
              ),
            },
          };
        }
        return {
          ok: true,
          value: {
            ...meta,
            receiversUpdatedAtMs: Math.max(
              meta.receiversUpdatedAtMs,
              timestampMs
            ),
          },
        };
      });
      dispatchLocalDataUpdated(entity);
    })()
  );
}
