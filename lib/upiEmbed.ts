import { isValidUpiId } from "@/lib/indianStates";

export const UPI_EMBED_PARAM_KEYS = [
    "upiId",
    "upiPayeeName",
    "upiAmount",
    "upiNote",
] as const;

const MAX_PAYEE_NAME_LEN = 150;
const MAX_NOTE_LEN = 120;
const MAX_AMOUNT = 1_000_000_000_000;

export type UpiEmbedPayload = {
    upiId: string;
    upiPayeeName?: string;
    upiAmount?: number;
    upiNote?: string;
};

/**
 * Parses a numeric value safely even if it arrived as a comma-formatted string.
 */
export function parseInvoiceAmount(value: unknown): number {
    if (typeof value === "number") {
        return Number.isFinite(value) ? value : 0;
    }
    if (typeof value === "string") {
        const cleaned = value.replace(/,/g, "").trim();
        if (!cleaned) return 0;
        const parsed = Number(cleaned);
        return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
}

/**
 * Builds the deep-link URL from the standalone UPI QR Generator into the
 * Invoice Builder's Payment Information step. Returns null for invalid UPI IDs.
 */
export function buildUpiEmbedUrl(
    locale: string,
    input: {
        upiId: string;
        payeeName?: string;
        amount?: number;
        note?: string;
    }
): string | null {
    const cleanUpiId = input.upiId.trim();
    if (!isValidUpiId(cleanUpiId)) return null;

    const params = new URLSearchParams({
        step: "payment",
        upiId: cleanUpiId,
    });

    const cleanPayee = input.payeeName?.trim().slice(0, MAX_PAYEE_NAME_LEN);
    if (cleanPayee) {
        params.set("upiPayeeName", cleanPayee);
    }

    if (
        typeof input.amount === "number" &&
        Number.isFinite(input.amount) &&
        input.amount > 0 &&
        input.amount <= MAX_AMOUNT
    ) {
        params.set("upiAmount", String(Number(input.amount.toFixed(2))));
    }

    const cleanNote = input.note?.trim().slice(0, MAX_NOTE_LEN);
    if (cleanNote) {
        params.set("upiNote", cleanNote);
    }

    return `/${locale}?${params.toString()}`;
}

/**
 * Extracts and validates one-shot UPI embed parameters from a URL query string.
 */
export function parseUpiEmbedParams(search: string): UpiEmbedPayload | null {
    const params = new URLSearchParams(search);
    const rawUpiId = params.get("upiId")?.trim() ?? "";
    if (!isValidUpiId(rawUpiId)) return null;

    const rawPayee = params.get("upiPayeeName")?.trim() ?? "";
    const rawNote = params.get("upiNote")?.trim() ?? "";
    const rawAmount = params.get("upiAmount")?.trim() ?? "";

    const parsedAmount = rawAmount ? Number(rawAmount) : NaN;
    const upiAmount =
        Number.isFinite(parsedAmount) &&
        parsedAmount > 0 &&
        parsedAmount <= MAX_AMOUNT
            ? Number(parsedAmount.toFixed(2))
            : undefined;

    return {
        upiId: rawUpiId,
        upiPayeeName: rawPayee ? rawPayee.slice(0, MAX_PAYEE_NAME_LEN) : undefined,
        upiAmount,
        upiNote: rawNote ? rawNote.slice(0, MAX_NOTE_LEN) : undefined,
    };
}

/**
 * Removes consumed one-shot UPI embed query parameters while keeping all other
 * parameters (such as `?step=payment`) intact.
 */
export function stripUpiEmbedParams(href: string): string {
    const url = new URL(href);
    for (const key of UPI_EMBED_PARAM_KEYS) {
        url.searchParams.delete(key);
    }
    return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Returns true if the invoice already has at least one populated line item or
 * positive total amount, so incoming UPI embeds do not overwrite real work.
 */
export function hasPopulatedInvoiceItems(
    items: unknown,
    totalAmount?: unknown
): boolean {
    if (parseInvoiceAmount(totalAmount) > 0) return true;
    if (!Array.isArray(items)) return false;

    return items.some((item) => {
        if (!item || typeof item !== "object") return false;
        const row = item as Record<string, unknown>;
        const name = typeof row.name === "string" ? row.name.trim() : "";
        return (
            name.length > 0 ||
            parseInvoiceAmount(row.quantity) > 0 ||
            parseInvoiceAmount(row.unitPrice) > 0 ||
            parseInvoiceAmount(row.total) > 0
        );
    });
}
