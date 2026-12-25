import {
  type BusinessProfile,
  getBusinessProfileMutationEpoch,
  overwriteBusinessProfileFromSync,
  readBusinessProfile,
} from "@/lib/businessProfile";
import {
  clearLocalAccountDataIfSwitched,
  CLOUD_SYNC_META_KEY,
  type CloudRemappedInvoice,
  type CloudSyncMeta,
  createNullProtoCollisionTombstoneDict,
  createNullProtoNumberDict,
  createNullProtoRecurringTombstoneDict,
  createNullProtoStringDict,
  type DeletedCollisionTombstone,
  type DeletedRecurringTombstone,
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
  deletedInvoices?: Array<{
    invoiceNumber: string;
    deletedAtMs: number;
    recurringScheduleId?: string;
    syncCollisionKey?: string;
    collisionOnly?: boolean;
  }>;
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
      remappedInvoices?: CloudRemappedInvoice[];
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

function createClientInvoiceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `inv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function createDeterministicLegacyClientId(inv: InvoiceType): string {
  const normalizedNumber = String(inv.details?.invoiceNumber ?? "").trim();
  if (!normalizedNumber) return createClientInvoiceId();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalizedNumber.length; i += 1) {
    const ch = normalizedNumber.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
  }
  const partA = (h1 >>> 0).toString(16).padStart(8, "0");
  const partB = (h2 >>> 0).toString(16).padStart(8, "0");
  return `legacy-${partA}${partB}`;
}

function getLocalCollisionIdentity(inv: InvoiceType): string | null {
  const explicitKey = inv.details?.syncCollisionKey?.trim();
  if (explicitKey) return explicitKey;
  const clientId = inv.details?.clientInvoiceId?.trim();
  if (clientId) return `cid:${clientId}`;
  return null;
}

function getInvoiceTs(inv: InvoiceType): number {
  const raw = Number(inv.details?.savedAtMs ?? 0);
  return Number.isFinite(raw) && raw >= 0 ? Math.trunc(raw) : 0;
}

export function mergeInvoicesLww(
  localInvoices: InvoiceType[],
  cloudInvoices: InvoiceType[],
  cloudDeleted: Array<{
    invoiceNumber: string;
    deletedAtMs: number;
    recurringScheduleId?: string;
    syncCollisionKey?: string;
    collisionOnly?: boolean;
  }>,
  localDeleted: Record<string, number>,
  localDeletedRecurringIds: Record<string, string> = createNullProtoStringDict(),
  localDeletedCollisionKeys: Record<string, string> = createNullProtoStringDict(),
  localDeletedCollisionTombstones: Record<
    string,
    DeletedCollisionTombstone
  > = createNullProtoCollisionTombstoneDict(),
  localDeletedRecurringTombstones: Record<
    string,
    DeletedRecurringTombstone
  > = createNullProtoRecurringTombstoneDict(),
  remappedOut?: CloudRemappedInvoice[]
): InvoiceType[] {
  const map = new Map<
    string,
    | { kind: "active"; invoice: InvoiceType; ts: number }
    | { kind: "deleted"; ts: number; recurringScheduleId?: string }
  >();

  const cloudRemappedByKey = new Map<string, InvoiceType>();
  const numbersByCollisionKey = new Map<string, Set<string>>();
  const localOwnerByNumber = new Map<string, string>();
  const cloudInvoiceNumbers = new Set<string>();
  const usedNumbers = new Set<string>();

  for (const inv of localInvoices) {
    const n = inv.details?.invoiceNumber?.trim();
    if (!n) continue;
    const owner = inv.details?.recurringScheduleId
      ? `rec:${inv.details.recurringScheduleId.trim()}`
      : (getLocalCollisionIdentity(inv) ?? "");
    if (owner) localOwnerByNumber.set(n, owner);
  }
  const deletedRecurringByKey = new Map<string, number>();

  for (const inv of localInvoices) {
    const n = inv.details?.invoiceNumber?.trim();
    if (n) usedNumbers.add(n);
  }
  for (const inv of cloudInvoices) {
    const n = inv.details?.invoiceNumber?.trim();
    if (n) {
      cloudInvoiceNumbers.add(n);
      usedNumbers.add(n);
    }
  }
  for (const del of cloudDeleted) {
    const n = del.invoiceNumber?.trim();
    if (n) usedNumbers.add(n);
    const recId = del.recurringScheduleId?.trim();
    if (n && recId) {
      const rk = `${n}\0${recId}`;
      const prevDelTs = deletedRecurringByKey.get(rk) ?? 0;
      if (del.deletedAtMs > prevDelTs) {
        deletedRecurringByKey.set(rk, del.deletedAtMs);
      }
    }
  }
  for (const entry of Object.values(localDeletedRecurringTombstones)) {
    const n = entry.invoiceNumber?.trim();
    const recId = entry.recurringScheduleId?.trim();
    if (!n || !recId) continue;
    const rk = `${n}\0${recId}`;
    const prevDelTs = deletedRecurringByKey.get(rk) ?? 0;
    if (entry.deletedAtMs > prevDelTs) {
      deletedRecurringByKey.set(rk, entry.deletedAtMs);
    }
  }
  const registerAlias = (key: string | null | undefined, invoiceNum: string | undefined) => {
    const k = key?.trim();
    const n = invoiceNum?.trim();
    if (!k || !n) return;
    let bucket = numbersByCollisionKey.get(k);
    if (!bucket) {
      bucket = new Set<string>();
      numbersByCollisionKey.set(k, bucket);
    }
    bucket.add(n);
  };

  for (const inv of localInvoices) {
    if (inv.details?.recurringScheduleId) continue;
    const num = inv.details?.invoiceNumber?.trim();
    registerAlias(getLocalCollisionIdentity(inv), num);
  }
  for (const inv of cloudInvoices) {
    const num = inv.details?.invoiceNumber?.trim();
    const collisionKey = inv.details?.syncCollisionKey?.trim();
    if (!num || !collisionKey || inv.details?.recurringScheduleId) continue;
    registerAlias(collisionKey, num);
    const existing = cloudRemappedByKey.get(collisionKey);
    if (!existing || getInvoiceTs(inv) > getInvoiceTs(existing)) {
      cloudRemappedByKey.set(collisionKey, inv);
    }
  }

  const applyCollisionKeyDeletion = (
    collisionKey: string | undefined,
    originalNum: string | null,
    deletedAtMs: number
  ) => {
    const cleanKey = collisionKey?.trim();
    if (!cleanKey) return;
    const aliases = numbersByCollisionKey.get(cleanKey);
    if (!aliases) return;
    for (const aliasNum of aliases) {
      if (!aliasNum || (originalNum && aliasNum === originalNum)) continue;
      const prevAlias = map.get(aliasNum);
      if (prevAlias?.kind === "active") {
        if (prevAlias.invoice.details?.recurringScheduleId) continue;
        const prevAliasColId = getLocalCollisionIdentity(prevAlias.invoice);
        if (prevAliasColId !== cleanKey) continue;
      }
      if (!prevAlias || deletedAtMs >= prevAlias.ts) {
        map.set(aliasNum, {
          kind: "deleted",
          ts: deletedAtMs,
        });
      }
    }
  };

  for (const inv of localInvoices) {
    const num = inv.details?.invoiceNumber;
    if (!num || !num.trim()) continue;
    const ts = getInvoiceTs(inv);

    // If the server remapped this manual invoice under a -SYNC-N number,
    // reconcile the local entry directly onto the remapped number instead of
    // keeping a duplicate pre-remap entry on the recurring invoice's number.
    if (!inv.details?.recurringScheduleId) {
      const collisionId = getLocalCollisionIdentity(inv);
      const remapped = collisionId ? cloudRemappedByKey.get(collisionId) : undefined;
      const remappedNum = remapped?.details?.invoiceNumber?.trim();
      if (remapped && remappedNum && remappedNum !== num) {
        const resolvedClientId =
          inv.details?.clientInvoiceId?.trim() ||
          remapped.details?.clientInvoiceId?.trim() ||
          "";
        const resolvedColKey =
          collisionId ?? remapped.details?.syncCollisionKey?.trim() ?? undefined;
        const targetOwner = localOwnerByNumber.get(remappedNum);
        const existingMapTarget = map.get(remappedNum);
        const existingMapOwner =
          existingMapTarget?.kind === "active"
            ? existingMapTarget.invoice.details?.recurringScheduleId
              ? `rec:${existingMapTarget.invoice.details.recurringScheduleId.trim()}`
              : (getLocalCollisionIdentity(existingMapTarget.invoice) ?? "")
            : "";
        const targetOccupiedByOther =
          Boolean(collisionId) &&
          ((Boolean(targetOwner) && targetOwner !== collisionId) ||
            (Boolean(existingMapOwner) && existingMapOwner !== collisionId));

        let finalTargetNum = remappedNum;
        if (targetOccupiedByOther) {
          let existingSelfAlias: string | undefined;
          if (collisionId) {
            if (localOwnerByNumber.get(num) === collisionId) {
              const curAtNum = map.get(num);
              if (!curAtNum || (curAtNum.kind === "active" && getLocalCollisionIdentity(curAtNum.invoice) === collisionId)) {
                existingSelfAlias = num;
              }
            }
            if (!existingSelfAlias) {
              const aliases = numbersByCollisionKey.get(collisionId);
              if (aliases) {
                for (const candidate of aliases) {
                  if (candidate && localOwnerByNumber.get(candidate) === collisionId) {
                    const curAtCand = map.get(candidate);
                    if (!curAtCand || (curAtCand.kind === "active" && getLocalCollisionIdentity(curAtCand.invoice) === collisionId)) {
                      existingSelfAlias = candidate;
                      break;
                    }
                  }
                }
              }
            }
          }
          if (existingSelfAlias) {
            finalTargetNum = existingSelfAlias;
          } else {
            let suffix = 1;
            do {
              finalTargetNum = `${num.slice(0, 100)}-SYNC-${suffix}`;
              suffix += 1;
            } while (
              map.has(finalTargetNum) ||
              usedNumbers.has(finalTargetNum) ||
              localOwnerByNumber.has(finalTargetNum)
            );
            usedNumbers.add(finalTargetNum);
            if (resolvedColKey) {
              registerAlias(resolvedColKey, finalTargetNum);
            }
          }
        }

        if (remappedOut && resolvedClientId && finalTargetNum !== num) {
          remappedOut.push({
            fromNumber: num,
            toNumber: finalTargetNum,
            clientInvoiceId: resolvedClientId,
            syncCollisionKey: resolvedColKey,
          });
        }
        if (targetOccupiedByOther || ts > getInvoiceTs(remapped)) {
          const prevRemapped = map.get(finalTargetNum);
          if (!prevRemapped || ts >= prevRemapped.ts) {
            const carried: InvoiceType = {
              ...inv,
              details: {
                ...inv.details,
                invoiceNumber: finalTargetNum,
                ...(resolvedClientId ? { clientInvoiceId: resolvedClientId } : {}),
                ...(resolvedColKey ? { syncCollisionKey: resolvedColKey } : {}),
              },
            };
            map.set(finalTargetNum, { kind: "active", invoice: carried, ts });
          }
        }
        continue;
      }
    }

    const prev = map.get(num);
    if (!prev || ts >= prev.ts) {
      map.set(num, { kind: "active", invoice: inv, ts });
    }
  }

  for (const [num, deletedAtMs] of Object.entries(localDeleted)) {
    if (!num.trim()) continue;
    const prev = map.get(num);
    const delRecurringId = Object.prototype.hasOwnProperty.call(
      localDeletedRecurringIds,
      num
    )
      ? localDeletedRecurringIds[num]
      : undefined;
    if (delRecurringId) {
      const rk = `${num}\0${delRecurringId}`;
      const prevDelTs = deletedRecurringByKey.get(rk) ?? 0;
      if (deletedAtMs > prevDelTs) {
        deletedRecurringByKey.set(rk, deletedAtMs);
      }
    }
    const delCollisionKey = Object.prototype.hasOwnProperty.call(
      localDeletedCollisionKeys,
      num
    )
      ? localDeletedCollisionKeys[num]
      : "";
    const prevActiveRecId =
      prev?.kind === "active"
        ? (prev.invoice.details?.recurringScheduleId ?? "")
        : "";
    const prevActiveColId =
      prev?.kind === "active" && !prevActiveRecId
        ? getLocalCollisionIdentity(prev.invoice)
        : null;
    const blocksRecurringTombstone =
      prev?.kind === "active" &&
      ((Boolean(prevActiveRecId) && (delRecurringId ?? "") !== prevActiveRecId) ||
        (!prevActiveRecId && Boolean(delRecurringId)));
    const blocksByCollisionIdentity =
      Boolean(delCollisionKey) &&
      Boolean(prevActiveColId) &&
      prevActiveColId !== delCollisionKey;
    if (
      !blocksRecurringTombstone &&
      !blocksByCollisionIdentity &&
      (!prev || deletedAtMs >= prev.ts)
    ) {
      map.set(num, {
        kind: "deleted",
        ts: deletedAtMs,
        recurringScheduleId: delRecurringId || undefined,
      });
    }
    applyCollisionKeyDeletion(
      delCollisionKey,
      blocksByCollisionIdentity ? null : num,
      deletedAtMs
    );
  }

  for (const inv of cloudInvoices) {
    const num = inv.details?.invoiceNumber;
    if (!num || !num.trim()) continue;
    const ts = getInvoiceTs(inv);
    const prev = map.get(num);
    const cloudRecurringId = inv.details?.recurringScheduleId ?? "";

    // If an unsynced local manual invoice collides with an incoming cloud
    // recurring invoice on `num`, preserve and remap the manual invoice onto a
    // `-SYNC-N` number instead of overwriting it.
    if (
      prev?.kind === "active" &&
      Boolean(cloudRecurringId) &&
      !prev.invoice.details?.recurringScheduleId
    ) {
      const earlyRecDelTs = deletedRecurringByKey.get(`${num}\0${cloudRecurringId}`);
      if (earlyRecDelTs !== undefined && earlyRecDelTs >= ts) {
        // Stale deleted recurring invoice must never renumber a live manual invoice.
        continue;
      }
      const manualInv = prev.invoice;
      const existingClientId = manualInv.details?.clientInvoiceId?.trim() || "";
      const existingColKey = getLocalCollisionIdentity(manualInv);
      const resolvedClientId =
        existingClientId ||
        (existingColKey?.startsWith("cid:")
          ? existingColKey.slice(4)
          : createClientInvoiceId());
      const resolvedColKey = existingColKey || `cid:${resolvedClientId}`;

      let remappedNum: string | undefined;
      const existingAliases = numbersByCollisionKey.get(resolvedColKey);
      if (existingAliases) {
        for (const alias of existingAliases) {
          if (alias && alias !== num && !cloudInvoiceNumbers.has(alias)) {
            const aliasEntry = map.get(alias);
            if (
              !aliasEntry ||
              (aliasEntry.kind === "active" &&
                !aliasEntry.invoice.details?.recurringScheduleId)
            ) {
              remappedNum = alias;
              break;
            }
          }
        }
      }
      if (!remappedNum) {
        let suffix = 1;
        do {
          remappedNum = `${num.slice(0, 100)}-SYNC-${suffix}`;
          suffix += 1;
        } while (map.has(remappedNum) || usedNumbers.has(remappedNum));
      }
      usedNumbers.add(remappedNum);

      const preservedManual: InvoiceType = {
        ...manualInv,
        details: {
          ...manualInv.details,
          invoiceNumber: remappedNum,
          clientInvoiceId: resolvedClientId,
          syncCollisionKey: resolvedColKey,
        },
      };
      registerAlias(resolvedColKey, remappedNum);
      const prevAlias = map.get(remappedNum);
      if (!prevAlias || prev.ts >= prevAlias.ts) {
        map.set(remappedNum, {
          kind: "active",
          invoice: preservedManual,
          ts: prev.ts,
        });
      }
      if (remappedOut) {
        remappedOut.push({
          fromNumber: num,
          toNumber: remappedNum,
          clientInvoiceId: resolvedClientId,
          syncCollisionKey: resolvedColKey,
        });
      }

      const recDelTs = deletedRecurringByKey.get(`${num}\0${cloudRecurringId}`);
      if (recDelTs !== undefined && recDelTs >= ts) {
        map.set(num, {
          kind: "deleted",
          ts: recDelTs,
          recurringScheduleId: cloudRecurringId,
        });
      } else {
        map.set(num, { kind: "active", invoice: inv, ts });
      }
      continue;
    }

    const recDelTs = cloudRecurringId
      ? deletedRecurringByKey.get(`${num}\0${cloudRecurringId}`)
      : undefined;
    if (recDelTs !== undefined && recDelTs >= ts) {
      const prevActiveRecId =
        prev?.kind === "active"
          ? (prev.invoice.details?.recurringScheduleId ?? "")
          : "";
      if (!prev || prevActiveRecId === cloudRecurringId) {
        map.set(num, {
          kind: "deleted",
          ts: recDelTs,
          recurringScheduleId: cloudRecurringId,
        });
      }
      continue;
    }

    // Never let a stale cloud manual snapshot overwrite a local recurring
    // invoice occupying `num`; preserve the manual invoice under its existing
    // alias or a fresh collision-safe -SYNC-N number.
    if (
      prev?.kind === "active" &&
      !cloudRecurringId &&
      Boolean(prev.invoice.details?.recurringScheduleId)
    ) {
      const cloudColId = getLocalCollisionIdentity(inv);
      let aliasNum: string | undefined;
      if (cloudColId) {
        const aliases = numbersByCollisionKey.get(cloudColId);
        if (aliases) {
          for (const candidate of aliases) {
            if (candidate && candidate !== num) {
              const entry = map.get(candidate);
              if (
                entry?.kind === "active" &&
                !entry.invoice.details?.recurringScheduleId &&
                getLocalCollisionIdentity(entry.invoice) === cloudColId
              ) {
                aliasNum = candidate;
                break;
              }
            }
          }
        }
      }
      if (aliasNum) {
        const existingAlias = map.get(aliasNum);
        if (!existingAlias || ts > existingAlias.ts) {
          map.set(aliasNum, {
            kind: "active",
            invoice: {
              ...inv,
              details: { ...inv.details, invoiceNumber: aliasNum },
            },
            ts,
          });
        }
        continue;
      }
      let suffix = 1;
      let freeNum: string;
      do {
        freeNum = `${num.slice(0, 100)}-SYNC-${suffix}`;
        suffix += 1;
      } while (map.has(freeNum) || usedNumbers.has(freeNum));
      usedNumbers.add(freeNum);
      if (cloudColId) {
        registerAlias(cloudColId, freeNum);
      }
      map.set(freeNum, {
        kind: "active",
        invoice: {
          ...inv,
          details: { ...inv.details, invoiceNumber: freeNum },
        },
        ts,
      });
      continue;
    }

    // Defense in depth: never let two different recurring schedules silently
    // overwrite each other on the same invoice number.
    const prevActiveRecurringId =
      prev?.kind === "active"
        ? (prev.invoice.details?.recurringScheduleId?.trim() ?? "")
        : "";
    if (
      prev?.kind === "active" &&
      Boolean(cloudRecurringId) &&
      Boolean(prevActiveRecurringId) &&
      prevActiveRecurringId !== cloudRecurringId
    ) {
      let existingAlias: string | undefined;
      for (const [candidate, entry] of map.entries()) {
        if (
          candidate !== num &&
          entry.kind === "active" &&
          (entry.invoice.details?.recurringScheduleId?.trim() ?? "") === cloudRecurringId &&
          candidate.startsWith(`${num.slice(0, 100)}-SYNC-`)
        ) {
          existingAlias = candidate;
          break;
        }
      }
      if (existingAlias) {
        const prevAlias = map.get(existingAlias);
        if (!prevAlias || ts > prevAlias.ts) {
          map.set(existingAlias, {
            kind: "active",
            invoice: {
              ...inv,
              details: { ...inv.details, invoiceNumber: existingAlias },
            },
            ts,
          });
        }
        continue;
      }
      let suffix = 1;
      let freeNum: string;
      do {
        freeNum = `${num.slice(0, 100)}-SYNC-${suffix}`;
        suffix += 1;
      } while (map.has(freeNum) || usedNumbers.has(freeNum));
      usedNumbers.add(freeNum);
      map.set(freeNum, {
        kind: "active",
        invoice: {
          ...inv,
          details: { ...inv.details, invoiceNumber: freeNum },
        },
        ts,
      });
      continue;
    }

    // If an unrelated manual invoice occupies `num` in local storage while an
    // incoming cloud manual invoice with a different collision identity shares
    // `num`, preserve both invoices under distinct numbers instead of LWW drop.
    if (
      prev?.kind === "active" &&
      !cloudRecurringId &&
      !prev.invoice.details?.recurringScheduleId
    ) {
      const prevColId = getLocalCollisionIdentity(prev.invoice);
      const cloudColId = getLocalCollisionIdentity(inv);
      if (prevColId && cloudColId && prevColId !== cloudColId) {
        let aliasNum: string | undefined;
        const aliases = numbersByCollisionKey.get(cloudColId);
        if (aliases) {
          for (const candidate of aliases) {
            if (candidate && candidate !== num) {
              const entry = map.get(candidate);
              if (
                entry?.kind === "active" &&
                !entry.invoice.details?.recurringScheduleId &&
                getLocalCollisionIdentity(entry.invoice) === cloudColId
              ) {
                aliasNum = candidate;
                break;
              }
            }
          }
        }
        if (aliasNum) {
          const existingAlias = map.get(aliasNum);
          if (!existingAlias || ts > existingAlias.ts) {
            map.set(aliasNum, {
              kind: "active",
              invoice: {
                ...inv,
                details: { ...inv.details, invoiceNumber: aliasNum },
              },
              ts,
            });
          }
          continue;
        }
        let suffix = 1;
        let freeNum: string;
        do {
          freeNum = `${num.slice(0, 100)}-SYNC-${suffix}`;
          suffix += 1;
        } while (map.has(freeNum) || usedNumbers.has(freeNum));
        usedNumbers.add(freeNum);
        registerAlias(cloudColId, freeNum);
        map.set(freeNum, {
          kind: "active",
          invoice: {
            ...inv,
            details: { ...inv.details, invoiceNumber: freeNum },
          },
          ts,
        });
        continue;
      }
    }

    const prevRecurringId =
      prev?.kind === "deleted" ? (prev.recurringScheduleId ?? "") : "";
    const isProtectedRecurringOverride =
      prev?.kind === "deleted" &&
      prevRecurringId !== cloudRecurringId &&
      (Boolean(cloudRecurringId) || Boolean(prevRecurringId));
    if (!prev || ts > prev.ts || isProtectedRecurringOverride) {
      map.set(num, { kind: "active", invoice: inv, ts });
    }
  }

  // Apply standalone preserved collision-key tombstones (when `num` was reused
  // before deletion sync completed) and re-apply localDeleted collision aliases.
  for (const [collisionKey, entry] of Object.entries(
    localDeletedCollisionTombstones
  )) {
    applyCollisionKeyDeletion(collisionKey, null, entry.deletedAtMs);
  }

  // Re-apply collision-key aliases after cloudInvoices are inserted so any
  // remapped manual invoice (-SYNC-N) deleted mid-flight stays deleted while
  // the colliding recurring invoice on `num` remains active.
  for (const [num, deletedAtMs] of Object.entries(localDeleted)) {
    if (!num.trim()) continue;
    const delCollisionKey = Object.prototype.hasOwnProperty.call(
      localDeletedCollisionKeys,
      num
    )
      ? localDeletedCollisionKeys[num]
      : "";
    applyCollisionKeyDeletion(delCollisionKey, num, deletedAtMs);
  }

  for (const del of cloudDeleted) {
    const num = del.invoiceNumber;
    if (!num || !num.trim()) continue;
    const prev = map.get(num);
    const delRecurringId = del.recurringScheduleId ?? "";
    const delCollisionKey = del.syncCollisionKey?.trim();
    const isCollisionOnly = Boolean(del.collisionOnly);
    const prevActiveRecId =
      prev?.kind === "active"
        ? (prev.invoice.details?.recurringScheduleId ?? "")
        : "";
    const prevActiveColId =
      prev?.kind === "active" && !prevActiveRecId
        ? getLocalCollisionIdentity(prev.invoice)
        : null;
    const blocksRecurringTombstone =
      prev?.kind === "active" &&
      ((Boolean(prevActiveRecId) && delRecurringId !== prevActiveRecId) ||
        (!prevActiveRecId && Boolean(delRecurringId)));
    const blocksByCollisionIdentity =
      isCollisionOnly ||
      Boolean(
        delCollisionKey &&
          prevActiveColId &&
          prevActiveColId !== delCollisionKey
      );
    if (
      !blocksRecurringTombstone &&
      !blocksByCollisionIdentity &&
      (!prev || del.deletedAtMs >= prev.ts)
    ) {
      map.set(num, {
        kind: "deleted",
        ts: del.deletedAtMs,
        recurringScheduleId: delRecurringId || undefined,
      });
    }
    applyCollisionKeyDeletion(
      delCollisionKey,
      isCollisionOnly || blocksByCollisionIdentity ? null : num,
      del.deletedAtMs
    );
  }

  const merged: InvoiceType[] = [];
  for (const entry of map.values()) {
    if (entry.kind === "active") {
      merged.push(entry.invoice);
    }
  }

  if (remappedOut && remappedOut.length > 0) {
    const finalByClientId = new Map<string, CloudRemappedInvoice>();
    for (const r of remappedOut) {
      if (r.fromNumber === r.toNumber) continue;
      finalByClientId.set(r.clientInvoiceId, r);
    }
    remappedOut.length = 0;
    for (const r of finalByClientId.values()) {
      remappedOut.push(r);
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

  let localInvoices = Array.isArray(localInvoicesRaw) ? localInvoicesRaw : [];
  if (localInvoices.some((inv) => !inv.details?.clientInvoiceId?.trim())) {
    const stampedOutcome = await updateSecure<InvoiceType[]>(
      SAVED_INVOICES_KEY,
      (current, exists) => {
        if (exists && !Array.isArray(current)) {
          return {
            ok: false,
            error: "Saved invoices storage format is invalid.",
          };
        }
        const list = Array.isArray(current) ? current : [];
        let changed = false;
        const next = list.map((inv) => {
          if (inv.details?.clientInvoiceId?.trim()) return inv;
          changed = true;
          return {
            ...inv,
            details: {
              ...inv.details,
              clientInvoiceId: createDeterministicLegacyClientId(inv),
            },
          };
        });
        return { ok: true, value: changed ? next : list };
      }
    );
    if (!stampedOutcome.ok) {
      return {
        ok: false,
        error:
          stampedOutcome.error ??
          "Could not persist invoice sync identities locally.",
      };
    }
    localInvoices = stampedOutcome.value;
  }
  const deletedInvoices: Array<{
    invoiceNumber: string;
    deletedAtMs: number;
    recurringScheduleId?: string;
    syncCollisionKey?: string;
    collisionOnly?: boolean;
  }> = Object.entries(meta.deletedInvoices).map(
    ([invoiceNumber, deletedAtMs]) => {
      const recurringScheduleId = Object.prototype.hasOwnProperty.call(
        meta.deletedInvoiceRecurringIds,
        invoiceNumber
      )
        ? meta.deletedInvoiceRecurringIds[invoiceNumber]
        : undefined;
      const syncCollisionKey = Object.prototype.hasOwnProperty.call(
        meta.deletedInvoiceCollisionKeys,
        invoiceNumber
      )
        ? meta.deletedInvoiceCollisionKeys[invoiceNumber]
        : undefined;
      return {
        invoiceNumber,
        deletedAtMs,
        ...(recurringScheduleId ? { recurringScheduleId } : {}),
        ...(syncCollisionKey ? { syncCollisionKey } : {}),
      };
    }
  );
  for (const [syncCollisionKey, entry] of Object.entries(
    meta.deletedCollisionTombstones
  )) {
    deletedInvoices.push({
      invoiceNumber: entry.invoiceNumber,
      deletedAtMs: entry.deletedAtMs,
      syncCollisionKey,
      collisionOnly: true,
    });
  }
  for (const entry of Object.values(meta.deletedRecurringTombstones)) {
    deletedInvoices.push({
      invoiceNumber: entry.invoiceNumber,
      deletedAtMs: entry.deletedAtMs,
      recurringScheduleId: entry.recurringScheduleId,
    });
  }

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
  const remappedInvoices: CloudRemappedInvoice[] = [];
  const invOutcome = await updateSecure<InvoiceType[]>(
    SAVED_INVOICES_KEY,
    (current, exists) => {
      remappedInvoices.length = 0;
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
        currentMeta.deletedInvoices,
        currentMeta.deletedInvoiceRecurringIds,
        currentMeta.deletedInvoiceCollisionKeys,
        currentMeta.deletedCollisionTombstones,
        currentMeta.deletedRecurringTombstones,
        remappedInvoices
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
      const nextDeletedRecurring = createNullProtoStringDict();
      const nextDeletedCollisionKeys = createNullProtoStringDict();
      const nextDeletedCollisionTombstones =
        createNullProtoCollisionTombstoneDict();
      const nextDeletedRecurringTombstones =
        createNullProtoRecurringTombstoneDict();
      // Keep only tombstones that occurred AFTER this sync started
      for (const [k, ts] of Object.entries(latestMeta.deletedInvoices)) {
        if (ts > pushTimestampMs) {
          nextDeleted[k] = ts;
          if (
            Object.prototype.hasOwnProperty.call(
              latestMeta.deletedInvoiceRecurringIds,
              k
            )
          ) {
            nextDeletedRecurring[k] = latestMeta.deletedInvoiceRecurringIds[k];
          }
          if (
            Object.prototype.hasOwnProperty.call(
              latestMeta.deletedInvoiceCollisionKeys,
              k
            )
          ) {
            nextDeletedCollisionKeys[k] = latestMeta.deletedInvoiceCollisionKeys[k];
          }
        }
      }
      for (const [ck, entry] of Object.entries(
        latestMeta.deletedCollisionTombstones
      )) {
        if (entry.deletedAtMs > pushTimestampMs) {
          nextDeletedCollisionTombstones[ck] = entry;
        }
      }
      for (const [rk, entry] of Object.entries(
        latestMeta.deletedRecurringTombstones
      )) {
        if (entry.deletedAtMs > pushTimestampMs) {
          nextDeletedRecurringTombstones[rk] = entry;
        }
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
          deletedInvoiceRecurringIds: nextDeletedRecurring,
          deletedInvoiceCollisionKeys: nextDeletedCollisionKeys,
          deletedCollisionTombstones: nextDeletedCollisionTombstones,
          deletedRecurringTombstones: nextDeletedRecurringTombstones,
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

  dispatchCloudSynced(remappedInvoices);

  return {
    ok: true,
    syncedAt,
    invoices: syncedInvoices,
    remappedInvoices,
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
