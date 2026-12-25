import { z } from "zod/v3";

// Variables
import { DATE_OPTIONS, SIGNATURE_FONTS } from "@/lib/variables";
import { GSTIN_REGEX, IFSC_REGEX, UPI_ID_REGEX } from "@/lib/indianStates";

/**
 * Roughly 2MB of binary once base64-decoded — generous for a logo, but bounded.
 */
const MAX_LOGO_CHARS = 3_000_000;

/**
 * The logo is rendered as `<img src>` inside the HTML handed to Puppeteer, so
 * an arbitrary URL here means the server fetches it — a straightforward SSRF
 * into cloud metadata endpoints or internal services. The app only ever
 * produces base64 data URLs (see FormFile), so anything else is rejected.
 */
const imageDataUrl = z
  .string()
  .max(MAX_LOGO_CHARS, { message: "Logo is too large" })
  .refine(
    (value) => value === "" || /^data:image\/[a-z0-9.+-]+;base64,/i.test(value),
    {
      message: "Logo must be an embedded image",
    }
  );

// Field Validators
const ISO_DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function formatCalendarSafeDate(val: Date | string | number): string {
  if (typeof val === "string") {
    const trimmed = val.trim();
    const match = ISO_DATE_ONLY_RE.exec(trimmed);
    if (match) {
      const [, y, m, d] = match;
      const year = Number(y);
      const month = Number(m) - 1;
      const day = Number(d);
      const utc = new Date(Date.UTC(year, month, day));
      if (
        !Number.isNaN(utc.getTime()) &&
        utc.getUTCFullYear() === year &&
        utc.getUTCMonth() === month &&
        utc.getUTCDate() === day
      ) {
        return utc.toLocaleDateString("en-US", {
          ...DATE_OPTIONS,
          timeZone: "UTC",
        });
      }
      return "";
    }
  }
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("en-US", {
    ...DATE_OPTIONS,
    timeZone: "Asia/Kolkata",
  });
}

const fieldValidators = {
  name: z
    .string()
    .min(2, { message: "Must be at least 2 characters" })
    .max(50, { message: "Must be at most 50 characters" }),
  address: z
    .string()
    .min(2, { message: "Must be at least 2 characters" })
    .max(70, { message: "Must be between 2 and 70 characters" }),
  zipCode: z
    .string()
    .min(2, { message: "Must be between 2 and 20 characters" })
    .max(20, { message: "Must be between 2 and 20 characters" }),
  city: z
    .string()
    .min(1, { message: "Must be between 1 and 50 characters" })
    .max(50, { message: "Must be between 1 and 50 characters" }),
  country: z
    .string()
    .min(1, { message: "Must be between 1 and 70 characters" })
    .max(70, { message: "Must be between 1 and 70 characters" }),
  email: z
    .string()
    .optional()
    .refine(
      (v) =>
        !v ||
        (v.length >= 5 &&
          v.length <= 100 &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)),
      { message: "Email must be a valid email" }
    ),
  phone: z
    .string()
    .min(1, { message: "Must be between 1 and 50 characters" })
    .max(50, {
      message: "Must be between 1 and 50 characters",
    }),

  gstin: z
    .string()
    .optional()
    .refine((v) => !v || GSTIN_REGEX.test(v.toUpperCase()), {
      message: "Invalid GSTIN format",
    }),
  stateCode: z.string().optional(),
  ifscCode: z
    .string()
    .optional()
    .refine((v) => !v || IFSC_REGEX.test(v.toUpperCase()), {
      message: "Invalid IFSC code",
    }),
  upiId: z
    .string()
    .optional()
    .refine((v) => !v || UPI_ID_REGEX.test(v.trim()), {
      message: "Invalid UPI ID",
    }),

  /*
   * Dates.
   *
   * On the client react-hook-form holds real Date objects, but JSON has no
   * date type — over the wire these arrive as ISO strings.
   */
  date: z
    .union([z.date(), z.string(), z.number()])
    .transform((val, ctx) => {
      if (val === "" || val === null || val === undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid date" });
        return z.NEVER;
      }
      const formatted = formatCalendarSafeDate(val);
      if (!formatted) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid date" });
        return z.NEVER;
      }
      return formatted;
    }),

  // Items
  quantity: z.coerce
    .number()
    .gt(0, { message: "Must be a number greater than 0" }),
  unitPrice: z.coerce
    .number()
    .gt(0, { message: "Must be a number greater than 0" })
    .lte(Number.MAX_SAFE_INTEGER, {
      message: `Must be ≤ ${Number.MAX_SAFE_INTEGER}`,
    }),

  // Strings
  string: z.string(),
  stringMin1: z.string().min(1, { message: "Must be at least 1 character" }),
  stringToNumber: z.coerce.number().finite().min(0).max(1_000_000_000_000),

  // Charges
  stringToNumberWithMax: z.coerce.number().finite().min(0).max(1000000),

  stringOptional: z.string().optional(),

  nonNegativeNumber: z.coerce.number().nonnegative({
    message: "Must be a positive number",
  }),
};

const CustomInputSchema = z.object({
  key: z.string(),
  value: z.string(),
});

const InvoiceSenderSchema = z.object({
  name: fieldValidators.name,
  address: fieldValidators.address,
  zipCode: fieldValidators.zipCode,
  city: fieldValidators.city,
  country: fieldValidators.country,
  email: fieldValidators.email,
  phone: fieldValidators.phone,
  gstin: fieldValidators.gstin,
  stateCode: fieldValidators.stateCode,
  customInputs: z.array(CustomInputSchema).optional(),
});

const InvoiceReceiverSchema = z.object({
  name: fieldValidators.name,
  address: fieldValidators.address,
  zipCode: fieldValidators.zipCode,
  city: fieldValidators.city,
  country: fieldValidators.country,
  email: fieldValidators.email,
  phone: fieldValidators.phone,
  gstin: fieldValidators.gstin,
  stateCode: fieldValidators.stateCode,
  customInputs: z.array(CustomInputSchema).optional(),
});

const ItemSchema = z.object({
  name: fieldValidators.stringMin1,
  description: fieldValidators.stringOptional,
  hsnSac: fieldValidators.stringOptional,
  quantity: fieldValidators.quantity,
  unitPrice: fieldValidators.unitPrice,
  total: fieldValidators.stringToNumber,
});

const PaymentInformationSchema = z.object({
  bankName: fieldValidators.stringOptional,
  accountName: fieldValidators.stringOptional,
  accountNumber: fieldValidators.stringOptional,
  ifscCode: fieldValidators.ifscCode,
  upiId: fieldValidators.upiId,
  upiPayeeName: fieldValidators.stringOptional,
});

const DiscountDetailsSchema = z.object({
  amount: fieldValidators.stringToNumberWithMax,
  amountType: fieldValidators.string,
});

const TaxDetailsSchema = z.object({
  amount: fieldValidators.stringToNumberWithMax,
  taxID: fieldValidators.string,
  amountType: fieldValidators.string,
});

const ShippingDetailsSchema = z.object({
  cost: fieldValidators.stringToNumberWithMax,
  costType: fieldValidators.string,
});

const SAFE_SIGNATURE_DATA_RE = /^data:image\/[a-z0-9.+-]+;base64,/i;
const PROTOCOL_OR_URL_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

const safeSignatureData = (maxLen: number) =>
  z
    .string()
    .max(maxLen)
    .refine(
      (value) => {
        const trimmed = value.trim();
        if (!trimmed) return true;
        if (SAFE_SIGNATURE_DATA_RE.test(trimmed)) return true;
        return !PROTOCOL_OR_URL_RE.test(trimmed);
      },
      { message: "Signature must be plain text or an embedded base64 image" }
    );

const SignatureSchema = z.object({
  data: safeSignatureData(MAX_LOGO_CHARS),
  fontFamily: z
    .enum(SIGNATURE_FONTS.map((font) => font.name) as [string, ...string[]])
    .optional(),
});

const ThemeSchema = z.object({
  accentColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, { message: "Must be a hex colour" })
    .optional(),
  fontId: z.enum(["outfit", "plexSans", "sourceSerif", "plexMono"]).optional(),
  density: z.enum(["compact", "comfortable", "spacious"]).optional(),
});

const InvoiceDetailsSchema = z.object({
  theme: ThemeSchema.optional(),
  invoiceLogo: imageDataUrl.optional(),
  documentType: z.enum(["tax_invoice", "bill_of_supply"]).optional(),
  placeOfSupply: fieldValidators.stringOptional,
  reverseCharge: z.boolean().optional(),
  taxMode: z.enum(["intra", "inter"]).optional(),
  invoiceNumber: fieldValidators.stringMin1,
  invoiceDate: fieldValidators.date,
  dueDate: fieldValidators.date,
  purchaseOrderNumber: fieldValidators.stringOptional,
  currency: fieldValidators.string,
  language: fieldValidators.string,
  items: z.array(ItemSchema),
  paymentInformation: PaymentInformationSchema.optional(),
  taxDetails: TaxDetailsSchema.optional(),
  discountDetails: DiscountDetailsSchema.optional(),
  shippingDetails: ShippingDetailsSchema.optional(),
  subTotal: fieldValidators.nonNegativeNumber,
  totalAmount: fieldValidators.nonNegativeNumber,
  totalAmountInWords: fieldValidators.string,
  additionalNotes: fieldValidators.stringOptional,
  paymentTerms: fieldValidators.stringMin1,
  signature: SignatureSchema.optional(),
  updatedAt: fieldValidators.stringOptional,
  paymentStatus: z.enum(["unpaid", "paid", "partial", "draft"]).optional(),
  paidAmount: fieldValidators.nonNegativeNumber.optional(),
  paidAt: fieldValidators.stringOptional,
  savedAtMs: z.number().optional(),
  recurringScheduleId: z.string().max(120).optional(),
  clientInvoiceId: z.string().max(128).optional(),
  syncCollisionKey: z.string().max(160).optional(),
  pdfTemplate: z.number(),
});

const InvoiceSchema = z.object({
  sender: InvoiceSenderSchema,
  receiver: InvoiceReceiverSchema,
  details: InvoiceDetailsSchema,
});


const optionalFormattedDate = z
  .union([z.date(), z.string(), z.number()])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null || val === "") return "";
    return formatCalendarSafeDate(val);
  });

const StoredPartySchema = z.object({
  name: z.string().max(150).default(""),
  address: z.string().max(250).default(""),
  zipCode: z.string().max(32).default(""),
  city: z.string().max(100).default(""),
  country: z.string().max(100).default(""),
  email: z.string().max(150).optional(),
  phone: z.string().max(64).default(""),
  gstin: z.string().max(32).optional(),
  stateCode: z.string().max(16).optional(),
  customInputs: z.array(CustomInputSchema).max(20).optional(),
});

const StoredItemSchema = z.object({
  name: z.string().max(250).default(""),
  description: z.string().max(1500).optional(),
  hsnSac: z.string().max(32).optional(),
  quantity: z.coerce.number().min(0).default(0),
  unitPrice: z.coerce
    .number()
    .min(0)
    .lte(Number.MAX_SAFE_INTEGER)
    .default(0),
  total: z.coerce.number().finite().min(0).max(1_000_000_000_000).default(0),
});

const StoredPaymentInformationSchema = z.object({
  bankName: z.string().max(150).optional(),
  accountName: z.string().max(150).optional(),
  accountNumber: z.string().max(64).optional(),
  ifscCode: z.string().max(32).optional(),
  upiId: z.string().max(120).optional(),
  upiPayeeName: z.string().max(150).optional(),
});

const StoredSignatureSchema = z.object({
  data: safeSignatureData(MAX_LOGO_CHARS),
  fontFamily: z
    .enum(SIGNATURE_FONTS.map((font) => font.name) as [string, ...string[]])
    .optional(),
});

const StoredInvoiceDetailsSchema = z.object({
  theme: ThemeSchema.optional(),
  invoiceLogo: imageDataUrl.optional(),
  documentType: z.enum(["tax_invoice", "bill_of_supply"]).optional(),
  placeOfSupply: z.string().max(64).optional(),
  reverseCharge: z.boolean().optional(),
  taxMode: z.enum(["intra", "inter"]).optional(),
  invoiceNumber: z.string().max(120).default(""),
  invoiceDate: optionalFormattedDate,
  dueDate: optionalFormattedDate,
  purchaseOrderNumber: z.string().max(120).optional(),
  currency: z.string().max(16).default("INR"),
  language: z.string().max(32).default("English"),
  items: z.array(StoredItemSchema).max(200).default([]),
  paymentInformation: StoredPaymentInformationSchema.optional(),
  taxDetails: TaxDetailsSchema.optional(),
  discountDetails: DiscountDetailsSchema.optional(),
  shippingDetails: ShippingDetailsSchema.optional(),
  subTotal: z.coerce.number().finite().min(0).max(1_000_000_000_000).default(0),
  totalAmount: z.coerce.number().finite().min(0).max(1_000_000_000_000).default(0),
  totalAmountInWords: z.string().max(500).default(""),
  additionalNotes: z.string().max(2000).optional(),
  paymentTerms: z.string().max(500).default(""),
  signature: StoredSignatureSchema.optional(),
  updatedAt: z.string().max(64).optional(),
  paymentStatus: z.enum(["unpaid", "paid", "partial", "draft"]).optional(),
  paidAmount: z.coerce.number().min(0).optional(),
  paidAt: z.string().max(64).optional(),
  savedAtMs: z.number().optional(),
  recurringScheduleId: z.string().max(120).optional(),
  clientInvoiceId: z.string().max(128).optional(),
  syncCollisionKey: z.string().max(160).optional(),
  pdfTemplate: z.coerce.number().int().min(1).max(50).default(1),
});

/**
 * Schema for saved/synced/batch-exported invoices (such as Monthly CA Zip Pack
 * and Cloud Sync). Enforces all SSRF, payload-size, and type bounds while
 * permitting drafts that lack optional party/date fields.
 */
const StoredInvoiceSchema = z.object({
  sender: StoredPartySchema,
  receiver: StoredPartySchema,
  details: StoredInvoiceDetailsSchema,
});

const CloudSyncPartySchema = StoredPartySchema.extend({
  id: z.string().min(1).max(120),
});

const CloudSyncBusinessProfileSchema = z.object({
  sender: StoredPartySchema.partial().optional(),
  paymentInformation: StoredPaymentInformationSchema.partial().optional(),
  defaultDocumentType: z.enum(["tax_invoice", "bill_of_supply"]).optional(),
});

const CloudSyncDeletedInvoiceSchema = z.object({
  invoiceNumber: z
    .string()
    .min(1)
    .max(120)
    .refine((val) => val.trim().length > 0, {
      message: "Invoice number cannot be blank.",
    }),
  deletedAtMs: z.coerce.number().int().min(0).max(9_999_999_999_999),
  recurringScheduleId: z.string().max(120).optional(),
  syncCollisionKey: z.string().max(160).optional(),
  collisionOnly: z.boolean().optional(),
});

const CloudSyncPushSchema = z.object({
  invoices: z.array(StoredInvoiceSchema).max(500).default([]),
  deletedInvoices: z.array(CloudSyncDeletedInvoiceSchema).max(500).default([]),
  businessProfile: CloudSyncBusinessProfileSchema.nullable().optional(),
  businessProfileUpdatedAtMs: z.coerce
    .number()
    .int()
    .min(0)
    .max(9_999_999_999_999)
    .default(0),
  senders: z.array(CloudSyncPartySchema).max(5000).optional(),
  sendersUpdatedAtMs: z.coerce
    .number()
    .int()
    .min(0)
    .max(9_999_999_999_999)
    .default(0),
  receivers: z.array(CloudSyncPartySchema).max(5000).optional(),
  receiversUpdatedAtMs: z.coerce
    .number()
    .int()
    .min(0)
    .max(9_999_999_999_999)
    .default(0),
});

const CalendarDateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, {
    message: "Date must be in YYYY-MM-DD format.",
  })
  .refine((val) => {
    const [y, m, d] = val.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (
      !Number.isNaN(dt.getTime()) &&
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    );
  }, {
    message: "Invalid calendar date.",
  });

const RecurringFrequencySchema = z.enum([
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
]);

const RecurringStatusSchema = z.enum(["active", "paused", "completed"]);

const RecurringScheduleCreateSchema = z.object({
  frequency: RecurringFrequencySchema,
  invoicePrefix: z
    .string()
    .trim()
    .min(1)
    .max(24)
    .regex(/^[A-Za-z0-9_-]+$/, {
      message: "Prefix can contain only letters, numbers, hyphens, and underscores.",
    })
    .default("RET"),
  nextSequence: z.coerce.number().int().min(1).max(999_999).default(1),
  dueDaysAfterIssue: z.coerce.number().int().min(0).max(365).default(15),
  nextRunDate: CalendarDateStringSchema,
  endDate: CalendarDateStringSchema.nullable().optional(),
  autoEmail: z.boolean().default(false),
  templateInvoice: StoredInvoiceSchema,
});

const RecurringScheduleUpdateSchema = z.object({
  frequency: RecurringFrequencySchema.optional(),
  invoicePrefix: z
    .string()
    .trim()
    .min(1)
    .max(24)
    .regex(/^[A-Za-z0-9_-]+$/, {
      message: "Prefix can contain only letters, numbers, hyphens, and underscores.",
    })
    .optional(),
  nextSequence: z.coerce.number().int().min(1).max(999_999).optional(),
  dueDaysAfterIssue: z.coerce.number().int().min(0).max(365).optional(),
  nextRunDate: CalendarDateStringSchema.optional(),
  endDate: CalendarDateStringSchema.nullable().optional(),
  status: z.enum(["active", "paused"]).optional(),
  autoEmail: z.boolean().optional(),
  templateInvoice: StoredInvoiceSchema.optional(),
});

const ReminderSettingsUpdateSchema = z.object({
  enabled: z.boolean(),
  emailEnabled: z.boolean(),
  whatsappEnabled: z.boolean(),
  remindBeforeDays: z.coerce.number().int().min(0).max(30),
  remindOnDueDate: z.boolean(),
  overdueIntervalDays: z.coerce.number().int().min(1).max(30),
  maxRemindersPerInvoice: z.coerce.number().int().min(1).max(20),
  customNote: z.string().max(400).default(""),
});

const ReminderLogPatchSchema = z.object({
  status: z.enum(["sent", "dismissed"]),
});

const ReminderRunSchema = z.object({
  invoiceNumber: z.string().trim().min(1).max(120).optional(),
});

const SafeRasterLogoSchema = z
  .string()
  .max(700_000, { message: "Logo must be smaller than 500 KB." })
  .refine(
    (value) =>
      value === "" ||
      /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value),
    {
      message: "Logo must be a base64-encoded PNG, JPEG, or WebP image.",
    }
  );

const BrandSenderSchema = z.object({
  name: z.string().max(120).optional(),
  address: z.string().max(250).optional(),
  zipCode: z.string().max(24).optional(),
  city: z.string().max(80).optional(),
  country: z.string().max(80).optional(),
  email: z.string().max(150).optional(),
  phone: z.string().max(40).optional(),
  gstin: z.string().max(20).optional(),
  pan: z.string().max(20).optional(),
  stateCode: z.string().max(8).optional(),
});

const BrandPaymentInfoSchema = z.object({
  bankName: z.string().max(120).optional(),
  accountName: z.string().max(120).optional(),
  accountNumber: z.string().max(64).optional(),
  ifscCode: z.string().max(32).optional(),
  upiId: z.string().max(120).optional(),
});

const BrandProfileCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  isDefault: z.boolean().default(false),
  logoDataUrl: SafeRasterLogoSchema.nullable().optional(),
  sender: BrandSenderSchema.default({}),
  paymentInformation: BrandPaymentInfoSchema.default({}),
  defaultDocumentType: z
    .enum(["tax_invoice", "bill_of_supply"])
    .default("tax_invoice"),
  invoicePrefix: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .regex(/^[A-Za-z0-9_-]+$/, {
      message: "Prefix can contain only letters, numbers, hyphens, and underscores.",
    })
    .default("INV"),
});

const BrandProfileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  isDefault: z.boolean().optional(),
  logoDataUrl: SafeRasterLogoSchema.nullable().optional(),
  sender: BrandSenderSchema.optional(),
  paymentInformation: BrandPaymentInfoSchema.optional(),
  defaultDocumentType: z.enum(["tax_invoice", "bill_of_supply"]).optional(),
  invoicePrefix: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .regex(/^[A-Za-z0-9_-]+$/, {
      message: "Prefix can contain only letters, numbers, hyphens, and underscores.",
    })
    .optional(),
});

const AssignableTeamRoleSchema = z.enum(["admin", "editor", "viewer"]);

const TeamMemberInviteSchema = z.object({
  email: z.string().trim().email().max(254),
  displayName: z.string().trim().max(120).default(""),
  role: AssignableTeamRoleSchema.default("editor"),
});

const TeamMemberUpdateSchema = z.object({
  role: AssignableTeamRoleSchema,
});

const TeamInviteAcceptSchema = z.object({
  inviteToken: z.string().trim().min(16, "Enter a valid invite token.").max(256),
});

const BulkCaPackRequestSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, "Select a valid billing month (YYYY-MM)."),
  locale: z.string().trim().max(16).optional(),
  brandKeys: z.array(z.string().trim().min(1).max(200)).max(15).optional(),
  brandIds: z.array(z.string().uuid()).max(15).optional(),
  invoices: z.array(StoredInvoiceSchema).max(40).optional(),
});

const SupportTicketCategorySchema = z.enum([
  "billing",
  "reminders",
  "gst_compliance",
  "brands_team",
  "technical",
  "other",
]);

const SupportTicketPrioritySchema = z.enum(["high", "urgent"]);

const SupportTicketCreateSchema = z.object({
  subject: z.string().trim().min(3, "Subject must be at least 3 characters.").max(160),
  category: SupportTicketCategorySchema.default("other"),
  priority: SupportTicketPrioritySchema.default("high"),
  message: z.string().trim().min(10, "Message must be at least 10 characters.").max(3000),
});

const SupportTicketUpdateSchema = z.object({
  status: z.enum(["open", "resolved"]),
});


const WorkspaceSettingsUpdateSchema = z.object({
  workspaceName: z.string().trim().min(1, "Workspace name is required.").max(120),
  defaultCurrency: z.string().trim().min(3).max(8).regex(/^[A-Z]{3,8}$/, "Use a 3-letter currency code like INR."),
  defaultDocumentType: z.enum(["tax_invoice", "bill_of_supply"]),
  defaultPaymentTerms: z.string().trim().max(200).default("Net 15"),
  invoicePrefix: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9_-]+$/, "Prefix can contain only letters, numbers, hyphens, and underscores."),
  hidePricingFromUsers: z.boolean().default(true),
  allowUserExports: z.boolean().default(true),
  allowUserReminders: z.boolean().default(true),
  expiryBannerEnabled: z.boolean().default(true),
});

const PortalCheckSchema = z.object({
  portal: z.enum(["admin", "user"]),
});

export {
  PortalCheckSchema,
  WorkspaceSettingsUpdateSchema,
  SupportTicketCategorySchema,
  SupportTicketCreateSchema,
  SupportTicketPrioritySchema,
  SupportTicketUpdateSchema,
  BulkCaPackRequestSchema,
  formatCalendarSafeDate,
  BrandPaymentInfoSchema,
  BrandProfileCreateSchema,
  BrandProfileUpdateSchema,
  BrandSenderSchema,
  CloudSyncBusinessProfileSchema,
  CloudSyncPartySchema,
  CloudSyncPushSchema,
  InvoiceSchema,
  ItemSchema,
  RecurringFrequencySchema,
  RecurringScheduleCreateSchema,
  RecurringScheduleUpdateSchema,
  RecurringStatusSchema,
  ReminderLogPatchSchema,
  ReminderRunSchema,
  ReminderSettingsUpdateSchema,
  AssignableTeamRoleSchema,
  StoredInvoiceSchema,
  TeamInviteAcceptSchema,
  TeamMemberInviteSchema,
  TeamMemberUpdateSchema,
};

