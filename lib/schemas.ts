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
    .pipe(z.coerce.date())
    .transform((date) =>
      new Date(date).toLocaleDateString("en-US", DATE_OPTIONS)
    ),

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
  stringToNumber: z.coerce.number(),

  // Charges
  stringToNumberWithMax: z.coerce.number().max(1000000),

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

const SignatureSchema = z.object({
  data: fieldValidators.string,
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
  pdfTemplate: z.number(),
});

const InvoiceSchema = z.object({
  sender: InvoiceSenderSchema,
  receiver: InvoiceReceiverSchema,
  details: InvoiceDetailsSchema,
});

export { InvoiceSchema, ItemSchema };
