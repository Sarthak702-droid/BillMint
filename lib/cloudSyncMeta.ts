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

export type DeletedCollisionTombstone = {
  invoiceNumber: string;
  deletedAtMs: number;
};

export type DeletedRecurringTombstone = {
  invoiceNumber: string;
  recurringScheduleId: string;
  deletedAtMs: number;
};

export type CloudRemappedInvoice = {
  fromNumber: string;
  toNumber: string;
  clientInvoiceId: string;
  syncCollisionKey?: string;
};

export type CloudSyncMeta = {
  lastSyncedAt: number | null;
  lastSyncUserId: string | null;
  deletedInvoices: Record<string, number>;
  deletedInvoiceRecurringIds: Record<string, string>;
  deletedInvoiceCollisionKeys: Record<string, string>;
  deletedCollisionTombstones: Record<string, DeletedCollisionTombstone>;
  deletedRecurringTombstones: Record<string, DeletedRecurringTombstone>;
  businessProfileUpdatedAtMs: number;
  sendersUpdatedAtMs: number;
  receiversUpdatedAtMs: number;
};

export function createNullProtoCollisionTombstoneDict(): Record<
  string,
  DeletedCollisionTombstone
> {
  return Object.create(null) as Record<string, DeletedCollisionTombstone>;
}

export function createNullProtoRecurringTombstoneDict(): Record<
  string,
  DeletedRecurringTombstone
> {
  return Object.create(null) as Record<string, DeletedRecurringTombstone>;
}

export function createNullProtoNumberDict(): Record<string, number> {
  return Object.create(null) as Record<string, number>;
}

export function createNullProtoStringDict(): Record<string, string> {
  return Object.create(null) as Record<string, string>;
}

export function createEmptyCloudSyncMeta(): CloudSyncMeta {
  return {
    lastSyncedAt: null,
    lastSyncUserId: null,
    deletedInvoices: createNullProtoNumberDict(),
    deletedInvoiceRecurringIds: createNullProtoStringDict(),
    deletedInvoiceCollisionKeys: createNullProtoStringDict(),
    deletedCollisionTombstones: createNullProtoCollisionTombstoneDict(),
    deletedRecurringTombstones: createNullProtoRecurringTombstoneDict(),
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
  const deletedInvoiceRecurringIds = createNullProtoStringDict();
  if (
    obj.deletedInvoiceRecurringIds &&
    typeof obj.deletedInvoiceRecurringIds === "object"
  ) {
    for (const [k, v] of Object.entries(
      obj.deletedInvoiceRecurringIds as Record<string, unknown>
    )) {
      if (
        k.trim() &&
        typeof v === "string" &&
        v.trim() &&
        Object.prototype.hasOwnProperty.call(deletedInvoices, k)
      ) {
        deletedInvoiceRecurringIds[k] = v.trim();
      }
    }
  }
  const deletedInvoiceCollisionKeys = createNullProtoStringDict();
  if (
    obj.deletedInvoiceCollisionKeys &&
    typeof obj.deletedInvoiceCollisionKeys === "object"
  ) {
    for (const [k, v] of Object.entries(
      obj.deletedInvoiceCollisionKeys as Record<string, unknown>
    )) {
      if (
        k.trim() &&
        typeof v === "string" &&
        v.trim() &&
        Object.prototype.hasOwnProperty.call(deletedInvoices, k)
      ) {
        deletedInvoiceCollisionKeys[k] = v.trim();
      }
    }
  }
  const deletedCollisionTombstones = createNullProtoCollisionTombstoneDict();
  if (
    obj.deletedCollisionTombstones &&
    typeof obj.deletedCollisionTombstones === "object"
  ) {
    for (const [k, v] of Object.entries(
      obj.deletedCollisionTombstones as Record<string, unknown>
    )) {
      if (k.trim() && v && typeof v === "object") {
        const rec = v as Record<string, unknown>;
        const invNum =
          typeof rec.invoiceNumber === "string" ? rec.invoiceNumber.trim() : "";
        const ts = Number(rec.deletedAtMs);
        if (invNum && Number.isFinite(ts) && ts > 0) {
          deletedCollisionTombstones[k.trim()] = {
            invoiceNumber: invNum,
            deletedAtMs: Math.trunc(ts),
          };
        }
      }
    }
  }
  const deletedRecurringTombstones = createNullProtoRecurringTombstoneDict();
  if (
    obj.deletedRecurringTombstones &&
    typeof obj.deletedRecurringTombstones === "object"
  ) {
    for (const [k, v] of Object.entries(
      obj.deletedRecurringTombstones as Record<string, unknown>
    )) {
      if (k.trim() && v && typeof v === "object") {
        const rec = v as Record<string, unknown>;
        const invNum =
          typeof rec.invoiceNumber === "string" ? rec.invoiceNumber.trim() : "";
        const recId =
          typeof rec.recurringScheduleId === "string"
            ? rec.recurringScheduleId.trim()
            : "";
        const ts = Number(rec.deletedAtMs);
        if (invNum && recId && Number.isFinite(ts) && ts > 0) {
          deletedRecurringTombstones[k.trim()] = {
            invoiceNumber: invNum,
            recurringScheduleId: recId,
            deletedAtMs: Math.trunc(ts),
          };
        }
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
    deletedInvoiceRecurringIds,
    deletedInvoiceCollisionKeys,
    deletedCollisionTombstones,
    deletedRecurringTombstones,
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

export function dispatchCloudSynced(
  remappedInvoices: CloudRemappedInvoice[] = []
): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(CLOUD_SYNCED_EVENT, {
        detail: { remappedInvoices },
      })
    );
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
  deletedAtMs: number = Date.now(),
  recurringScheduleId?: string | null,
  syncCollisionKey?: string | null
): Promise<void> {
  if (!invoiceNumber.trim()) return;
  const cleanRecurringId = recurringScheduleId?.trim() || "";
  const cleanCollisionKey = syncCollisionKey?.trim() || "";
  await trackMetaTouch(
    (async () => {
      await updateSecure<CloudSyncMeta>(CLOUD_SYNC_META_KEY, (current) => {
        const meta = normalizeCloudSyncMeta(current);
        const cutoff = Date.now() - TOMBSTONE_MAX_AGE_MS;
        const pruned = createNullProtoNumberDict();
        const prunedRecurring = createNullProtoStringDict();
        const prunedCollisionKeys = createNullProtoStringDict();
        const prunedCollisionTombstones = createNullProtoCollisionTombstoneDict();
        const prunedRecurringTombstones = createNullProtoRecurringTombstoneDict();
        for (const [k, ts] of Object.entries(meta.deletedInvoices)) {
          if (ts >= cutoff) {
            pruned[k] = ts;
            if (
              Object.prototype.hasOwnProperty.call(
                meta.deletedInvoiceRecurringIds,
                k
              )
            ) {
              prunedRecurring[k] = meta.deletedInvoiceRecurringIds[k];
            }
            if (
              Object.prototype.hasOwnProperty.call(
                meta.deletedInvoiceCollisionKeys,
                k
              )
            ) {
              prunedCollisionKeys[k] = meta.deletedInvoiceCollisionKeys[k];
            }
          }
        }
        for (const [ck, entry] of Object.entries(
          meta.deletedCollisionTombstones
        )) {
          if (entry.deletedAtMs >= cutoff) {
            prunedCollisionTombstones[ck] = entry;
          }
        }
        for (const [rk, entry] of Object.entries(
          meta.deletedRecurringTombstones
        )) {
          if (entry.deletedAtMs >= cutoff) {
            prunedRecurringTombstones[rk] = entry;
          }
        }
        const prevTs = Object.prototype.hasOwnProperty.call(
          pruned,
          invoiceNumber
        )
          ? pruned[invoiceNumber]
          : 0;
        const prevRecId = Object.prototype.hasOwnProperty.call(
          prunedRecurring,
          invoiceNumber
        )
          ? prunedRecurring[invoiceNumber]
          : "";
        const prevColKey = Object.prototype.hasOwnProperty.call(
          prunedCollisionKeys,
          invoiceNumber
        )
          ? prunedCollisionKeys[invoiceNumber]
          : "";

        // Never let a newer deletion with a different identity overwrite or
        // inherit an earlier recurring or collision-key tombstone on `invoiceNumber`.
        if (prevTs > 0 && prevRecId && prevRecId !== cleanRecurringId) {
          const recKey = `${invoiceNumber}\0${prevRecId}`;
          const existingRec = prunedRecurringTombstones[recKey];
          if (!existingRec || prevTs >= existingRec.deletedAtMs) {
            prunedRecurringTombstones[recKey] = {
              invoiceNumber,
              recurringScheduleId: prevRecId,
              deletedAtMs: prevTs,
            };
          }
        }
        if (prevTs > 0 && !prevRecId && prevColKey && prevColKey !== cleanCollisionKey) {
          const existingCol = prunedCollisionTombstones[prevColKey];
          if (!existingCol || prevTs >= existingCol.deletedAtMs) {
            prunedCollisionTombstones[prevColKey] = {
              invoiceNumber,
              deletedAtMs: prevTs,
            };
          }
        }

        const sameIdentity =
          prevRecId === cleanRecurringId && prevColKey === cleanCollisionKey;
        pruned[invoiceNumber] = sameIdentity
          ? Math.max(prevTs, deletedAtMs)
          : deletedAtMs;
        if (cleanRecurringId) {
          prunedRecurring[invoiceNumber] = cleanRecurringId;
        } else {
          delete prunedRecurring[invoiceNumber];
        }
        if (cleanCollisionKey) {
          prunedCollisionKeys[invoiceNumber] = cleanCollisionKey;
        } else {
          delete prunedCollisionKeys[invoiceNumber];
        }
        return {
          ok: true,
          value: {
            ...meta,
            deletedInvoices: pruned,
            deletedInvoiceRecurringIds: prunedRecurring,
            deletedInvoiceCollisionKeys: prunedCollisionKeys,
            deletedCollisionTombstones: prunedCollisionTombstones,
            deletedRecurringTombstones: prunedRecurringTombstones,
          },
        };
      });
      dispatchLocalDataUpdated("invoice:delete");
    })()
  );
}

export async function clearDeletedInvoiceTombstone(
  invoiceNumber: string,
  expectedIdentity?: {
    recurringScheduleId?: string | null;
    syncCollisionKey?: string | null;
  }
): Promise<void> {
  if (!invoiceNumber.trim()) return;
  await updateSecure<CloudSyncMeta>(CLOUD_SYNC_META_KEY, (current) => {
    const meta = normalizeCloudSyncMeta(current);
    const hasDeleted = Object.prototype.hasOwnProperty.call(
      meta.deletedInvoices,
      invoiceNumber
    );
    const hasRec = Object.prototype.hasOwnProperty.call(
      meta.deletedInvoiceRecurringIds,
      invoiceNumber
    );
    const hasCol = Object.prototype.hasOwnProperty.call(
      meta.deletedInvoiceCollisionKeys,
      invoiceNumber
    );
    if (!hasDeleted && !hasRec && !hasCol) {
      return { ok: true, value: meta };
    }

    const storedRecId = hasRec ? meta.deletedInvoiceRecurringIds[invoiceNumber] : "";
    const storedColKey = hasCol
      ? meta.deletedInvoiceCollisionKeys[invoiceNumber]
      : "";
    const storedTs = hasDeleted ? meta.deletedInvoices[invoiceNumber] : 0;
    const expectedRecId = expectedIdentity?.recurringScheduleId?.trim() ?? "";
    const expectedColKey = expectedIdentity?.syncCollisionKey?.trim() ?? "";

    const nextDeleted = Object.assign(
      createNullProtoNumberDict(),
      meta.deletedInvoices
    );
    const nextDeletedRecurring = Object.assign(
      createNullProtoStringDict(),
      meta.deletedInvoiceRecurringIds
    );
    const nextDeletedCollisionKeys = Object.assign(
      createNullProtoStringDict(),
      meta.deletedInvoiceCollisionKeys
    );
    const nextCollisionTombstones = Object.assign(
      createNullProtoCollisionTombstoneDict(),
      meta.deletedCollisionTombstones
    );
    const nextRecurringTombstones = Object.assign(
      createNullProtoRecurringTombstoneDict(),
      meta.deletedRecurringTombstones
    );

    // If a different invoice now reuses this number while a recurring tombstone
    // is still pending, archive the recurring tombstone independently at its
    // original timestamp so later manual saves/deletes cannot contaminate it.
    if (storedRecId && storedRecId !== expectedRecId) {
      if (storedTs > 0) {
        const recKey = `${invoiceNumber}\0${storedRecId}`;
        const prevRec = Object.prototype.hasOwnProperty.call(
          nextRecurringTombstones,
          recKey
        )
          ? nextRecurringTombstones[recKey]
          : null;
        if (!prevRec || storedTs >= prevRec.deletedAtMs) {
          nextRecurringTombstones[recKey] = {
            invoiceNumber,
            recurringScheduleId: storedRecId,
            deletedAtMs: storedTs,
          };
        }
      }
      delete nextDeleted[invoiceNumber];
      delete nextDeletedRecurring[invoiceNumber];
      delete nextDeletedCollisionKeys[invoiceNumber];
      return {
        ok: true,
        value: {
          ...meta,
          deletedInvoices: nextDeleted,
          deletedInvoiceRecurringIds: nextDeletedRecurring,
          deletedInvoiceCollisionKeys: nextDeletedCollisionKeys,
          deletedCollisionTombstones: nextCollisionTombstones,
          deletedRecurringTombstones: nextRecurringTombstones,
        },
      };
    }

    // If a different manual invoice or recurring invoice now reuses this number,
    // preserve the pending manual collision-key deletion separately so any server
    // -SYNC-N alias still gets deleted once synced.
    const identityMismatchForManualTombstone =
      !storedRecId &&
      storedTs > 0 &&
      storedColKey &&
      (Boolean(expectedRecId) ||
        (Boolean(expectedColKey) && storedColKey !== expectedColKey));

    if (identityMismatchForManualTombstone) {
      const prevEntry = Object.prototype.hasOwnProperty.call(
        nextCollisionTombstones,
        storedColKey
      )
        ? nextCollisionTombstones[storedColKey]
        : null;
      if (!prevEntry || storedTs >= prevEntry.deletedAtMs) {
        nextCollisionTombstones[storedColKey] = {
          invoiceNumber,
          deletedAtMs: storedTs,
        };
      }
    }

    if (expectedRecId && !storedRecId && !storedColKey) {
      return { ok: true, value: meta };
    }

    delete nextDeleted[invoiceNumber];
    delete nextDeletedRecurring[invoiceNumber];
    delete nextDeletedCollisionKeys[invoiceNumber];
    return {
      ok: true,
      value: {
        ...meta,
        deletedInvoices: nextDeleted,
        deletedInvoiceRecurringIds: nextDeletedRecurring,
        deletedInvoiceCollisionKeys: nextDeletedCollisionKeys,
        deletedCollisionTombstones: nextCollisionTombstones,
        deletedRecurringTombstones: nextRecurringTombstones,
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
