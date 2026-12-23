import type { InvoiceType } from "@/types";

/**
 * Generates the default Indian Financial Year (April–March) invoice number,
 * e.g. December 2026 -> `BM/26-27/001`, February 2027 -> `BM/26-27/001`,
 * April 2027 -> `BM/27-28/001`.
 */
export function getDefaultInvoiceNumber(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = date.getMonth(); // 0 = Jan, 3 = Apr
  const fyStartFull = month >= 3 ? year : year - 1;
  const fyStart = String(fyStartFull).slice(-2);
  const fyEnd = String(fyStartFull + 1).slice(-2);
  return `BM/${fyStart}-${fyEnd}/001`;
}

const TRAILING_DIGITS = /^(.*?)(\d+)(\D*)$/;

export const FALLBACK_INVOICE_NUMBER = getDefaultInvoiceNumber();

export function incrementInvoiceNumber(previous: string): string {
  const match = previous.trim().match(TRAILING_DIGITS);
  if (!match) {
    return previous.trim()
      ? `${previous.trim()}-2`
      : getDefaultInvoiceNumber();
  }

  const [, prefix, digits, suffix] = match;
  const next = String(Number(digits) + 1);
  // Preserve zero padding, but let the number outgrow it.
  const padded = next.padStart(digits.length, "0");
  return `${prefix}${padded}${suffix}`;
}

/**
 * The number to suggest for a new invoice, given everything saved so far.
 */
export function nextInvoiceNumber(saved: InvoiceType[]): string {
  for (let i = saved.length - 1; i >= 0; i--) {
    const number = saved[i]?.details?.invoiceNumber;
    if (typeof number === "string" && number.trim()) {
      return incrementInvoiceNumber(number);
    }
  }
  return getDefaultInvoiceNumber();
}
