// Next
import { NextResponse } from "next/server";

// Utils
import numberToWords from "number-to-words";

// Currencies
import currenciesDetails from "@/public/assets/data/currencies.json";
import { CurrencyDetails, InvoiceType } from "@/types";

// Variables
import { DATE_OPTIONS } from "@/lib/variables";

/**
 * Formats a number with Indian-style commas and 2 decimal places (e.g. 1,25,000.00).
 *
 * @param {number} number - Number to format
 * @returns {string} A styled number to be displayed on the invoice
 */
const formatNumberWithCommas = (number: number) => {
  const safe = Number.isFinite(number) ? number : 0;
  return safe.toLocaleString("en-IN", {
    style: "decimal",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

/**
 * Formats a number as Indian Rupees with the ₹ symbol and Indian grouping.
 *
 * @param {number} value - Number to format
 * @returns {string} e.g. "₹1,25,000.00"
 */
const formatINR = (value: number): string => {
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe < 0 ? "-" : "";
  return `${sign}₹${formatNumberWithCommas(Math.abs(safe))}`;
};

/**
 * Indian numbering system (Ones, Tens, Hundreds, Thousands, Lakhs, Crores).
 */
const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];

const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

const twoDigitsToWords = (n: number): string => {
  if (n < 20) return ONES[n];
  const ten = Math.floor(n / 10);
  const one = n % 10;
  return one > 0 ? `${TENS[ten]}-${ONES[one]}` : TENS[ten];
};

const threeDigitsToWords = (n: number): string => {
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundred > 0) parts.push(`${ONES[hundred]} Hundred`);
  if (rest > 0) parts.push(twoDigitsToWords(rest));
  return parts.join(" ");
};

const numberToIndianWords = (num: number): string => {
  const n = Math.floor(Math.abs(num));
  if (n === 0) return "Zero";

  const parts: string[] = [];
  const crores = Math.floor(n / 10_000_000);
  let remainder = n % 10_000_000;

  if (crores > 0) {
    parts.push(`${numberToIndianWords(crores)} Crore`);
  }

  const lakhs = Math.floor(remainder / 100_000);
  remainder %= 100_000;
  if (lakhs > 0) {
    parts.push(`${twoDigitsToWords(lakhs)} Lakh`);
  }

  const thousands = Math.floor(remainder / 1_000);
  remainder %= 1_000;
  if (thousands > 0) {
    parts.push(`${twoDigitsToWords(thousands)} Thousand`);
  }

  if (remainder > 0) {
    parts.push(threeDigitsToWords(remainder));
  }

  return parts.join(" ");
};

const fetchCurrencyDetails = (currency: string): CurrencyDetails | null => {
  const data = currenciesDetails as Record<string, CurrencyDetails>;
  const currencyDetails = data[currency];
  return currencyDetails || null;
};

/**
 * Turns a number into words for invoices.
 * For INR, outputs Indian numbering in Lakhs & Crores (e.g. "Rupees One Lakh Twenty-Five Thousand Only").
 *
 * @param {number} price - Number to format
 * @param {string} currency - Currency code (e.g. "INR", "USD")
 * @returns {string} Number in words
 */
const formatPriceToString = (price: number, currency: string): string => {
  const safePrice = Number.isFinite(price) ? price : 0;

  if (currency === "INR") {
    const isNegative = safePrice < 0;
    const rounded = parseFloat(Math.abs(safePrice).toFixed(2));
    const integerPart = Math.floor(rounded);
    const paisePart = Math.round((rounded - integerPart) * 100);

    if (integerPart === 0 && paisePart === 0) {
      return "Zero";
    }

    const prefix = isNegative ? "Minus " : "";
    const rupeesText =
      integerPart > 0 ? `Rupees ${numberToIndianWords(integerPart)}` : "";
    const paiseText =
      paisePart > 0 ? `${twoDigitsToWords(paisePart)} Paise` : "";

    if (rupeesText && paiseText) {
      return `${prefix}${rupeesText} and ${paiseText} Only`;
    }
    if (rupeesText) {
      return `${prefix}${rupeesText} Only`;
    }
    return `${prefix}${paiseText} Only`;
  }

  // Initialize variables
  let decimals: number;
  let beforeDecimal: string | null = null;
  let afterDecimal: string | null = null;

  const currencyDetails = fetchCurrencyDetails(currency);

  if (currencyDetails) {
    decimals = currencyDetails.decimals;
    beforeDecimal = currencyDetails.beforeDecimal;
    afterDecimal = currencyDetails.afterDecimal;
  } else {
    const priceString = safePrice.toString();
    const decimalIndex = priceString.indexOf(".");
    decimals = decimalIndex !== -1 ? priceString.split(".")[1].length : 0;
  }

  const roundedPrice = parseFloat(safePrice.toFixed(decimals));
  const integerPart = Math.floor(roundedPrice);
  const fractionalMultiplier = Math.pow(10, decimals);
  const fractionalPart = Math.round(
    (roundedPrice - integerPart) * fractionalMultiplier
  );

  const integerPartInWords = numberToWords
    .toWords(integerPart)
    .replace(/^\w/, (c) => c.toUpperCase());

  const fractionalPartInWords =
    fractionalPart > 0 ? numberToWords.toWords(fractionalPart) : null;

  if (integerPart === 0 && fractionalPart === 0) {
    return "Zero";
  }

  let result = integerPartInWords;

  if (beforeDecimal !== null) {
    result += ` ${beforeDecimal}`;
  }

  if (fractionalPartInWords) {
    if (afterDecimal !== null) {
      result += ` and ${fractionalPartInWords} ${afterDecimal}`;
    } else {
      result += ` point ${fractionalPartInWords}`;
    }
  }

  return result;
};

/**
 * Builds a WhatsApp share URL (`wa.me`) prefilled with Indian invoice details and UPI ID.
 */
const buildWhatsAppShareUrl = (invoice: InvoiceType): string => {
  const rawPhone = (invoice?.receiver?.phone || "").replace(/\D/g, "");
  const phone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;

  const clientName = invoice?.receiver?.name?.trim() || "Customer";
  const sellerName = invoice?.sender?.name?.trim() || "BillMint User";
  const invoiceNo = invoice?.details?.invoiceNumber?.trim() || "—";
  const totalAmount = Number(invoice?.details?.totalAmount || 0);
  const formattedTotal = formatNumberWithCommas(totalAmount);
  const dueDate = formatDate(invoice?.details?.dueDate, "en-IN", "—");
  const upiId = invoice?.details?.paymentInformation?.upiId?.trim() || "";

  const upiClause = upiId
    ? ` You can scan the UPI QR on the attached PDF or pay directly to UPI ID: ${upiId}.`
    : "";

  const message = `Hi ${clientName}, please find your invoice ${invoiceNo} from ${sellerName} for ₹${formattedTotal} (Due: ${dueDate}).${upiClause} Thank you!`;

  const encoded = encodeURIComponent(message);
  return phone
    ? `https://wa.me/${phone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
};

/**
 * This method flattens a nested object. It is used for xlsx export
 *
 * @param {Record<string, T>} obj - A nested object to flatten
 * @param {string} parentKey - The parent key
 * @returns {Record<string, T>} A flattened object
 */
const flattenObject = <T>(
  obj: Record<string, T>,
  parentKey = ""
): Record<string, T> => {
  const result: Record<string, T> = {};

  for (const key in obj) {
    if (typeof obj[key] === "object" && !Array.isArray(obj[key])) {
      const flattened = flattenObject(
        obj[key] as Record<string, T>,
        parentKey + key + "_"
      );
      for (const subKey in flattened) {
        result[parentKey + subKey] = flattened[subKey];
      }
    } else {
      result[parentKey + key] = obj[key];
    }
  }

  return result;
};

/**
 * A method to validate an email address
 *
 * @param {string} email - Email to validate
 * @returns {boolean} A boolean indicating if the email is valid
 */
const isValidEmail = (email: string) => {
  const emailRegex = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
  return emailRegex.test(email);
};

/**
 * A method to check if a string is a data URL
 *
 * @param {string} str - String to check
 * @returns {boolean} Boolean indicating if the string is a data URL
 */
const isDataUrl = (str: string) => str.startsWith("data:");

/**
 * Retrieves an invoice template component by id.
 *
 * @param {number} templateId - The ID of the invoice template.
 * @returns A promise resolving to the template component, or null if unknown.
 */
const getInvoiceTemplate = async (templateId: number) => {
  const { getTemplateEntry } = await import(
    "@/app/components/templates/invoice-pdf/registry"
  );

  const entry = getTemplateEntry(templateId);
  if (!entry) {
    console.error(`Unknown invoice template id: ${templateId}`);
    return null;
  }

  try {
    const templateModule = await entry.load();
    return templateModule.default;
  } catch (err) {
    console.error(`Error importing template ${entry.name}: ${err}`);
    return null;
  }
};

/**
 * Convert a file to a buffer. Used for sending invoice as email attachment.
 * @param {File} file - The file to convert to a buffer.
 * @returns {Promise<Buffer>} A promise that resolves to a buffer.
 */
const fileToBuffer = async (file: File) => {
  const arrayBuffer = await new NextResponse(file).arrayBuffer();
  return Buffer.from(arrayBuffer);
};

const AZ_MONTHS = [
  "yanvar",
  "fevral",
  "mart",
  "aprel",
  "may",
  "iyun",
  "iyul",
  "avqust",
  "sentyabr",
  "oktyabr",
  "noyabr",
  "dekabr",
];

const formatAzerbaijaniDate = (date: Date): string =>
  `${date.getDate()} ${AZ_MONTHS[date.getMonth()]} ${date.getFullYear()}`;

const formatDate = (
  value: string | Date | undefined | null,
  locale = "en-IN",
  fallback = "—"
): string => {
  if (!value) return fallback;

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;

  if (locale.startsWith("az")) return formatAzerbaijaniDate(date);

  try {
    return date.toLocaleDateString(locale, DATE_OPTIONS);
  } catch {
    return date.toLocaleDateString("en-IN", DATE_OPTIONS);
  }
};

export {
  formatNumberWithCommas,
  formatINR,
  formatDate,
  formatPriceToString,
  buildWhatsAppShareUrl,
  flattenObject,
  isValidEmail,
  isDataUrl,
  getInvoiceTemplate,
  fileToBuffer,
};
