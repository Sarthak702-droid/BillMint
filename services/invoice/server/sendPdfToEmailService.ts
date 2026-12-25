import { NextRequest } from "next/server";

// Nodemailer
import nodemailer, { SendMailOptions } from "nodemailer";

// React-email
import { render } from "@react-email/render";

// Components
import SendPdfEmail from "@/app/components/templates/email/SendPdfEmail";
import PaymentReminderEmail from "@/app/components/templates/email/PaymentReminderEmail";

// Helpers
import { fileToBuffer, isValidEmail } from "@/lib/helpers";

// Rate limiting
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";

// Schemas & Types
import { StoredInvoiceSchema } from "@/lib/schemas";
import type { InvoiceType } from "@/types";
import {
    PdfRenderTimeoutError,
    renderPdfBatch,
} from "@/services/invoice/server/generatePdfService";

// Variables
import { NODEMAILER_EMAIL, NODEMAILER_PW } from "@/lib/variables";

// Nodemailer transporter
const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
        user: NODEMAILER_EMAIL,
        pass: NODEMAILER_PW,
    },
});

// Check if email credentials are configured
const isEmailConfigured = () => {
    return !!(NODEMAILER_EMAIL && NODEMAILER_PW);
};

/** Comfortably above a real invoice PDF, well below anything worth relaying. */
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10MB

const MAX_INVOICE_NUMBER_LENGTH = 50;

/** Sends per client, per hour. */
const SEND_LIMIT = 5;
const SEND_WINDOW_MS = 60 * 60 * 1000;

/** Thrown for conditions the caller should surface as a 4xx. */
export class SendPdfRequestError extends Error {
    status: number;

    constructor(message: string, status = 400) {
        super(message);
        this.name = "SendPdfRequestError";
        this.status = status;
    }
}

/**
 * Send a PDF as an email attachment.
 *
 * This endpoint sends mail from the site's own account to an address supplied
 * in the request, with an attachment supplied in the request. Without the
 * checks below that is an open relay: anyone could have the site email
 * arbitrary attachments to arbitrary recipients, which is both a spam/phishing
 * vector and a fast route to the sending account being blocked.
 *
 * @param {NextRequest} req - The Next.js request object.
 * @returns {Promise<boolean>} A Promise that resolves to a boolean, indicating whether the email was sent successfully.
 * @throws {Error} Throws an error if there is an issue with sending the email.
 */
export async function sendPdfToEmailService(
    req: NextRequest
): Promise<boolean> {
    // Check if email service is configured
    if (!isEmailConfigured()) {
        console.error(
            "Email service not configured. Please set NODEMAILER_EMAIL and NODEMAILER_PW environment variables."
        );
        throw new Error(
            "Email service not configured. Please contact the administrator."
        );
    }

    const limit = await checkRateLimit(
        `send-pdf:${getClientKey(req)}`,
        SEND_LIMIT,
        SEND_WINDOW_MS
    );
    if (!limit.allowed) {
        throw new SendPdfRequestError(
            `Too many emails sent. Try again in ${limit.retryAfterSeconds} seconds.`,
            429
        );
    }

    const fd = await req.formData();

    // Get form data values
    const email = fd.get("email");
    const invoicePdf = fd.get("invoicePdf");
    const invoiceNumber = fd.get("invoiceNumber");

    /*
     * `isValidEmail` already existed but was only ever called in the browser,
     * so the address reached nodemailer's `to` completely unchecked.
     */
    if (typeof email !== "string" || !isValidEmail(email)) {
        throw new SendPdfRequestError("A valid email address is required");
    }

    if (
        typeof invoiceNumber !== "string" ||
        invoiceNumber.length === 0 ||
        invoiceNumber.length > MAX_INVOICE_NUMBER_LENGTH
    ) {
        throw new SendPdfRequestError("A valid invoice number is required");
    }

    if (!(invoicePdf instanceof File) || invoicePdf.size === 0) {
        throw new SendPdfRequestError("An invoice PDF is required");
    }

    if (invoicePdf.size > MAX_ATTACHMENT_BYTES) {
        throw new SendPdfRequestError("The attached PDF is too large", 413);
    }

    if (invoicePdf.type && invoicePdf.type !== "application/pdf") {
        throw new SendPdfRequestError("The attachment must be a PDF");
    }

    // Convert file to buffer
    const invoiceBuffer = await fileToBuffer(invoicePdf);

    // Reject anything that isn't actually a PDF, regardless of declared type
    if (invoiceBuffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
        throw new SendPdfRequestError("The attachment must be a PDF");
    }

    const safeInvoiceNumber = invoiceNumber
        .replace(/[\r\n"\\/\x00-\x1F]+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "")
        .trim();

    if (!safeInvoiceNumber) {
        throw new SendPdfRequestError("A valid invoice number is required");
    }

    // Get email html content
    const emailHTML = await Promise.resolve(
        render(SendPdfEmail({ invoiceNumber: safeInvoiceNumber }))
    );

    try {
        const mailOptions: SendMailOptions = {
            // A bare display name with no address can be rewritten or flagged
            // by receiving providers.
            from: `"BillMint" <${NODEMAILER_EMAIL}>`,
            to: email,
            subject: `BillMint Invoice Ready: #${safeInvoiceNumber}`,
            html: emailHTML,
            attachments: [
                {
                    filename: `BillMint-Invoice-${safeInvoiceNumber}.pdf`,
                    content: invoiceBuffer,
                    contentType: "application/pdf",
                },
            ],
        };

        await transporter.sendMail(mailOptions);
        return true;
    } catch (error) {
        console.error("Error sending email", error);
        return false;
    }
}

export async function sendInvoiceEmailFromServer(
    invoice: InvoiceType,
    recipientEmail: string,
    options?: { deadlineMs?: number }
): Promise<{ sent: boolean; deferred?: boolean; skippedReason?: string; error?: string }> {
    if (!isEmailConfigured()) {
        return { sent: false, skippedReason: "not_configured" };
    }

    const trimmedEmail = recipientEmail.trim();
    if (!trimmedEmail || !isValidEmail(trimmedEmail)) {
        return { sent: false, skippedReason: "invalid_email" };
    }

    const parsed = StoredInvoiceSchema.safeParse(invoice);
    if (!parsed.success) {
        return { sent: false, error: "Invalid invoice payload for email." };
    }

    const rawNumber = parsed.data.details.invoiceNumber || "INV";
    const safeInvoiceNumber = rawNumber
        .slice(0, MAX_INVOICE_NUMBER_LENGTH)
        .replace(/[\r\n"\\/\x00-\x1F]+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "")
        .trim();

    if (!safeInvoiceNumber) {
        return { sent: false, error: "Missing valid invoice number." };
    }

    const hardDeadlineMs = options?.deadlineMs ?? Date.now() + 25_000;
    const pdfRemainingMs = Math.max(0, Math.min(25_000, hardDeadlineMs - Date.now()));
    if (pdfRemainingMs < 1_000) {
        return { sent: false, deferred: true, error: "Email delivery deadline exceeded before PDF render." };
    }

    let deadlineTransport: nodemailer.Transporter | null = null;
    try {
        const { pdfs } = await renderPdfBatch(
            [
                {
                    body: parsed.data as unknown as InvoiceType,
                    locale: "en",
                    hideWatermark: true,
                },
            ],
            { deadlineMs: Date.now() + pdfRemainingMs }
        );
        const pdfBytes = pdfs[0];
        if (!pdfBytes || pdfBytes.length === 0) {
            return { sent: false, error: "Generated PDF buffer was empty." };
        }

        const emailHTML = await Promise.resolve(
            render(SendPdfEmail({ invoiceNumber: safeInvoiceNumber }))
        );

        const smtpRemainingMs = hardDeadlineMs - Date.now();
        if (smtpRemainingMs < 1_000) {
            return { sent: false, deferred: true, error: "Email delivery deadline exceeded before SMTP send." };
        }
        const socketTimeoutMs = Math.min(15_000, Math.max(1_000, smtpRemainingMs));
        deadlineTransport = nodemailer.createTransport({
            service: "gmail",
            auth: {
                user: NODEMAILER_EMAIL,
                pass: NODEMAILER_PW,
            },
            connectionTimeout: socketTimeoutMs,
            greetingTimeout: socketTimeoutMs,
            socketTimeout: socketTimeoutMs,
        });

        await deadlineTransport.sendMail({
            from: `"BillMint" <${NODEMAILER_EMAIL}>`,
            to: trimmedEmail,
            subject: `BillMint Invoice Ready: #${safeInvoiceNumber}`,
            html: emailHTML,
            attachments: [
                {
                    filename: `BillMint-Invoice-${safeInvoiceNumber}.pdf`,
                    content: Buffer.from(pdfBytes),
                    contentType: "application/pdf",
                },
            ],
        });
        return { sent: true };
    } catch (error) {
        if (error instanceof PdfRenderTimeoutError) {
            return {
                sent: false,
                deferred: true,
                error: "Email delivery deadline exceeded during PDF render.",
            };
        }
        console.error("[billmint:recurring-email] failed:", error);
        return { sent: false, error: "Email dispatch failed." };
    } finally {
        deadlineTransport?.close();
    }
}

/**
 * Sends a payment reminder email without blocking on PDF generation.
 * Used by both manual "Run Reminders Now" and /api/cron/reminders.
 */
export async function sendPaymentReminderEmailFromServer(params: {
    to: string;
    invoiceNumber: string;
    sellerName: string;
    clientName: string;
    amountDueText: string;
    dueDateText: string;
    statusLabel: string;
    messageText: string;
}): Promise<{ sent: boolean; unconfigured?: boolean; error?: string }> {
    if (!isEmailConfigured()) {
        return {
            sent: false,
            unconfigured: true,
            error: "Email service is not configured on this server.",
        };
    }

    const trimmedEmail = params.to.trim();
    if (!isValidEmail(trimmedEmail)) {
        return { sent: false, error: "Invalid recipient email address." };
    }

    const sanitizeHeader = (value: string, maxLen: number) =>
        value.replace(/[\r\n\x00-\x1F]+/g, " ").trim().slice(0, maxLen);

    const safeInvoiceNumber =
        sanitizeHeader(params.invoiceNumber, MAX_INVOICE_NUMBER_LENGTH) || "INV";
    const safeSellerName = sanitizeHeader(params.sellerName, 120) || "BillMint User";
    const safeClientName = sanitizeHeader(params.clientName, 120) || "Customer";
    const safeAmountText = sanitizeHeader(params.amountDueText, 60) || "Due";
    const safeDueDate = sanitizeHeader(params.dueDateText, 40) || "—";
    const safeStatus = sanitizeHeader(params.statusLabel, 40) || "Payment Due";
    const safeMessage = params.messageText.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]+/g, "").trim().slice(0, 1200);

    try {
        const emailHTML = await Promise.resolve(
            render(
                PaymentReminderEmail({
                    invoiceNumber: safeInvoiceNumber,
                    sellerName: safeSellerName,
                    clientName: safeClientName,
                    amountDueText: safeAmountText,
                    dueDateText: safeDueDate,
                    statusLabel: safeStatus,
                    messageText: safeMessage,
                })
            )
        );
        await transporter.sendMail({
            from: `"BillMint" <${NODEMAILER_EMAIL}>`,
            to: trimmedEmail,
            subject: `Payment Reminder: Invoice #${safeInvoiceNumber} (${safeAmountText}) — ${safeSellerName}`,
            html: emailHTML,
        });
        return { sent: true };
    } catch (error) {
        console.error("[billmint:reminder-email] failed:", error);
        return { sent: false, error: "Email dispatch failed." };
    }
}
