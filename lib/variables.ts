// Types
import { SignatureColor, SignatureFont } from "@/types";
import { getDefaultInvoiceNumber } from "@/lib/invoiceNumber";

/**
 * Environment
 */
export const ENV = process.env.NODE_ENV;

/**
 * Websites
 */
export const BASE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://billmint.app"
).replace(/\/$/, "");
export const AUTHOR_WEBSITE = "";
export const AUTHOR_GITHUB = "";

/**
 * API endpoints
 */
export const GENERATE_PDF_API = "/api/invoice/generate";
export const SEND_PDF_API = "/api/invoice/send";
export const EXPORT_INVOICE_API = "/api/invoice/export";
export const WARM_BROWSER_API = "/api/invoice/warm";

/**
 * External API endpoints
 */
export const CURRENCIES_API =
  "https://openexchangerates.org/api/currencies.json";

/**
 * Local storage
 */
export const LOCAL_STORAGE_INVOICE_DRAFT_KEY = "billmint:invoiceDraft";

/**
 * Trailing debounce for the draft autosave.
 */
export const DRAFT_SAVE_DEBOUNCE_MS = 600;

/**
 * Tailwind
 */
export const TAILWIND_CDN =
  "https://cdn.jsdelivr.net/npm/tailwindcss@2.2.19/dist/tailwind.min.css";

/**
 * Google
 */
export const GOOGLE_SC_VERIFICATION = process.env.GOOGLE_SC_VERIFICATION;

/**
 * Nodemailer
 */
export const NODEMAILER_EMAIL = process.env.NODEMAILER_EMAIL;
export const NODEMAILER_PW = process.env.NODEMAILER_PW;

/**
 * I18N
 */
export const LOCALES = [{ code: "en", name: "English (India)" }];
export const DEFAULT_LOCALE = "en";

export const RTL_LOCALES = new Set(["ar", "he"]);

export const dirForLocale = (locale: string): "rtl" | "ltr" =>
  RTL_LOCALES.has(locale) ? "rtl" : "ltr";

/**
 * Signature variables
 */
export const SIGNATURE_COLORS: SignatureColor[] = [
  { name: "black", label: "Black", color: "rgb(0, 0, 0)" },
  { name: "dark blue", label: "Dark Blue", color: "rgb(0, 0, 128)" },
  {
    name: "crimson",
    label: "Crimson",
    color: "#DC143C",
  },
];

export const SIGNATURE_FONTS: SignatureFont[] = [
  {
    name: "Dancing Script",
    variable: "var(--font-dancing-script)",
  },
  { name: "Parisienne", variable: "var(--font-parisienne)" },
  {
    name: "Great Vibes",
    variable: "var(--font-great-vibes)",
  },
  {
    name: "Alex Brush",
    variable: "var(--font-alex-brush)",
  },
];

/**
 * Form date options
 */
export const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "long",
  day: "numeric",
};

export const SHORT_DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
};

/**
 * Form defaults
 */
export const FORM_DEFAULT_VALUES = {
  sender: {
    name: "",
    address: "",
    zipCode: "",
    city: "",
    country: "India",
    email: "",
    phone: "",
    gstin: "",
    stateCode: "",
    customInputs: [],
  },
  receiver: {
    name: "",
    address: "",
    zipCode: "",
    city: "",
    country: "India",
    email: "",
    phone: "",
    gstin: "",
    stateCode: "",
    customInputs: [],
  },
  details: {
    invoiceLogo: "",
    documentType: "tax_invoice" as const,
    placeOfSupply: "",
    reverseCharge: false,
    taxMode: "intra" as const,
    invoiceNumber: getDefaultInvoiceNumber(),
    invoiceDate: "",
    dueDate: "",
    items: [
      {
        name: "",
        description: "",
        hsnSac: "",
        quantity: 0,
        unitPrice: 0,
        total: 0,
      },
    ],
    currency: "INR",
    language: "English",
    taxDetails: {
      amount: 0,
      amountType: "percentage",
      taxID: "",
    },
    discountDetails: {
      amount: 0,
      amountType: "amount",
    },
    shippingDetails: {
      cost: 0,
      costType: "amount",
    },
    paymentInformation: {
      bankName: "",
      accountName: "",
      accountNumber: "",
      ifscCode: "",
      upiId: "",
      upiPayeeName: "",
    },
    additionalNotes: "",
    paymentTerms: "",
    totalAmountInWords: "",
    paymentStatus: "unpaid" as const,
    paidAmount: 0,
    paidAt: "",
    pdfTemplate: 1,
    theme: {
      accentColor: "#10B981",
      fontId: "outfit",
      density: "comfortable",
    } as const,
  },
};

/**
 * ? DEV Only
 * Form auto fill values for testing
 */
export const FORM_FILL_VALUES = {
  sender: {
    name: "Kalinga Tech Solutions Pvt Ltd",
    address: "Plot 12, Infocity Avenue, Patia",
    zipCode: "751024",
    city: "Bhubaneswar",
    country: "India",
    email: "billing@kalingatech.in",
    phone: "9876543210",
    gstin: "21AAACK1234A1Z5",
    stateCode: "21",
  },
  receiver: {
    name: "Apex Retail India LLP",
    address: "42 MG Road, Indiranagar",
    zipCode: "560038",
    city: "Bengaluru",
    country: "India",
    email: "accounts@apexretail.in",
    phone: "9123456780",
    gstin: "29AABCA5678B1Z2",
    stateCode: "29",
  },
  details: {
    invoiceLogo: "",
    documentType: "tax_invoice" as const,
    placeOfSupply: "29",
    reverseCharge: false,
    taxMode: "inter" as const,
    invoiceNumber: getDefaultInvoiceNumber(),
    invoiceDate: new Date(),
    dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    items: [
      {
        name: "GST Billing SaaS Setup",
        description: "Initial onboarding and configuration",
        hsnSac: "998314",
        quantity: 1,
        unitPrice: 50000,
        total: 50000,
      },
      {
        name: "Monthly Cloud Hosting",
        description: "Dedicated India region cluster",
        hsnSac: "998315",
        quantity: 3,
        unitPrice: 15000,
        total: 45000,
      },
      {
        name: "Priority Support Retainer",
        description: "24x7 SLA support",
        hsnSac: "998313",
        quantity: 1,
        unitPrice: 30000,
        total: 30000,
      },
    ],
    currency: "INR",
    language: "English",
    taxDetails: {
      amount: 18,
      amountType: "percentage",
      taxID: "21AAACK1234A1Z5",
    },
    discountDetails: {
      amount: 0,
      amountType: "amount",
    },
    shippingDetails: {
      cost: 0,
      costType: "amount",
    },
    paymentInformation: {
      bankName: "HDFC Bank",
      accountName: "Kalinga Tech Solutions Pvt Ltd",
      accountNumber: "50200012345678",
      ifscCode: "HDFC0001234",
      upiId: "kalingatech@okhdfcbank",
      upiPayeeName: "Kalinga Tech Solutions",
    },
    additionalNotes: "Thank you for your business!",
    paymentTerms: "Net 30",
    signature: {
      data: "",
    },
    subTotal: "125000",
    totalAmount: "147500",
    totalAmountInWords: "Rupees One Lakh Forty-Seven Thousand Five Hundred Only",
    paymentStatus: "unpaid" as const,
    paidAmount: 0,
    paidAt: "",
    pdfTemplate: 1,
    theme: {
      accentColor: "#10B981",
      fontId: "outfit",
      density: "comfortable",
    } as const,
  },
};
