import { touchCloudSyncEntity } from "@/lib/cloudSyncMeta";
import { readSecure, updateSecure } from "@/lib/secureStore";

import type { InvoiceType } from "@/types";

/**
 * Saved parties — the people at each end of an invoice — kept in the browser.
 *
 * This started as a receiver-only address book ("clients"). It is now keyed by
 * which end of the invoice the entry belongs to, because "Bill From" needs the
 * same thing: anyone invoicing from more than one entity, or simply on a second
 * device, retypes seven fields to identify themselves.
 *
 * Same place and same shape of storage as the saved invoices this app already
 * keeps — nothing is sent to a server, because there is no account to send it
 * to. Isolated here as plain functions so both pickers read one
 * implementation, and so the parsing stays defensive: this is user data that
 * may have been written by an older version of the app, or edited by hand in
 * devtools.
 *
 * Encrypted at rest through lib/secureStore, which is why every function here
 * is async. An address book is names, postal addresses, emails and phone
 * numbers; see that module for exactly what the encryption does and does not
 * protect.
 */

/** Which end of the invoice an entry belongs to. */
export type PartyKind = "sender" | "receiver";

/**
 * The receiver key is unchanged from when this was clients-only, so address
 * books saved by an earlier version are still found.
 */
const STORAGE_KEYS: Record<PartyKind, string> = {
    receiver: "billmint:clients",
    sender: "billmint:senders",
};

const SKIPPED_CONCURRENT_ERR = "__BILLMINT_SYNC_SKIPPED_CONCURRENT__";

const partyEpochs: Record<PartyKind, number> = {
    sender: 0,
    receiver: 0,
};

export function getPartyMutationEpoch(kind: PartyKind): number {
    return partyEpochs[kind];
}

export const partyStorageKey = (kind: PartyKind) => STORAGE_KEYS[kind];

/** Sender and receiver carry the same fields; one shape serves both. */
export type SavedParty = InvoiceType["receiver"] & {
    /** Stable id, so renaming a party does not orphan it. */
    id: string;
};

export type SyncPartyReplaceResult = {
    ok: boolean;
    skipped?: boolean;
    parties: SavedParty[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null;

/** Accepts only entries that have the shape we can actually render. */
function normalise(entry: unknown): SavedParty | null {
    if (!isRecord(entry)) return null;
    const name = entry.name;
    if (typeof name !== "string" || name.trim().length === 0) return null;

    const str = (key: string) =>
        typeof entry[key] === "string" ? (entry[key] as string) : "";

    return {
        id:
            typeof entry.id === "string" && entry.id
                ? entry.id
                : crypto.randomUUID(),
        name,
        address: str("address"),
        zipCode: str("zipCode"),
        city: str("city"),
        country: str("country"),
        email: str("email"),
        phone: str("phone"),
        ...(typeof entry.gstin === "string" ? { gstin: entry.gstin } : {}),
        ...(typeof entry.stateCode === "string"
            ? { stateCode: entry.stateCode }
            : {}),
        customInputs: Array.isArray(entry.customInputs)
            ? (entry.customInputs as SavedParty["customInputs"])
            : [],
    };
}

export async function readParties(kind: PartyKind): Promise<SavedParty[]> {
    const parsed = await readSecure<unknown>(STORAGE_KEYS[kind]);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalise).filter((p): p is SavedParty => p !== null);
}

export async function replacePartiesFromSync(
    kind: PartyKind,
    parties: SavedParty[],
    expectedEpoch?: number
): Promise<SyncPartyReplaceResult> {
    const cleaned = parties
        .map(normalise)
        .filter((p): p is SavedParty => p !== null);
    const outcome = await updateSecure<SavedParty[]>(
        STORAGE_KEYS[kind],
        () => {
            if (expectedEpoch !== undefined && partyEpochs[kind] !== expectedEpoch) {
                return { ok: false, error: SKIPPED_CONCURRENT_ERR };
            }
            return { ok: true, value: cleaned };
        }
    );
    if (!outcome.ok && outcome.error === SKIPPED_CONCURRENT_ERR) {
        return { ok: true, skipped: true, parties: [] };
    }
    return { ok: outcome.ok, parties: cleaned };
}

/**
 * Saves a party, replacing any existing entry with the same name.
 *
 * Matching on name rather than always appending, because the realistic mistake
 * is invoicing the same client twice and ending up with two near-identical
 * rows in the picker.
 */
export async function saveParty(
    kind: PartyKind,
    party: InvoiceType["receiver"] | InvoiceType["sender"]
): Promise<SavedParty[]> {
    const candidate = normalise({ ...party, id: undefined });
    if (!candidate) return readParties(kind);

    partyEpochs[kind] += 1;
    let fallbackList: SavedParty[] = [];
    const outcome = await updateSecure<SavedParty[]>(
        STORAGE_KEYS[kind],
        (current) => {
            partyEpochs[kind] += 1;
            const existing = Array.isArray(current)
                ? current
                      .map(normalise)
                      .filter((p): p is SavedParty => p !== null)
                : [];
            const index = existing.findIndex(
                (entry) =>
                    entry.name.trim().toLowerCase() ===
                    candidate.name.trim().toLowerCase()
            );

            if (index === -1) {
                fallbackList = [...existing, candidate];
            } else {
                fallbackList = [...existing];
                fallbackList[index] = { ...candidate, id: existing[index].id };
            }
            return { ok: true, value: fallbackList };
        }
    );

    if (outcome.ok) {
        await touchCloudSyncEntity(
            kind === "sender" ? "senders" : "receivers"
        ).catch(() => {});
        return outcome.value;
    }
    return fallbackList;
}

export async function deleteParty(
    kind: PartyKind,
    id: string
): Promise<SavedParty[]> {
    partyEpochs[kind] += 1;
    let fallbackList: SavedParty[] = [];
    const outcome = await updateSecure<SavedParty[]>(
        STORAGE_KEYS[kind],
        (current) => {
            partyEpochs[kind] += 1;
            const existing = Array.isArray(current)
                ? current
                      .map(normalise)
                      .filter((p): p is SavedParty => p !== null)
                : [];
            fallbackList = existing.filter((entry) => entry.id !== id);
            return { ok: true, value: fallbackList };
        }
    );

    if (outcome.ok) {
        await touchCloudSyncEntity(
            kind === "sender" ? "senders" : "receivers"
        ).catch(() => {});
        return outcome.value;
    }
    return fallbackList;
}
