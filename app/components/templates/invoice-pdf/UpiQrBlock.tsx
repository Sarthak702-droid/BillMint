import React from "react";
import { QRCodeSVG } from "qrcode.react";

// Helpers
import { formatINR } from "@/lib/helpers";
import { isValidUpiId } from "@/lib/indianStates";

export type UpiQrBlockProps = {
    upiId?: string;
    payeeName?: string;
    amount: number;
    invoiceNumber?: string;
    currency?: string;
    accentColor?: string;
};

/**
 * Pure server-safe component (no React hooks) that renders a dynamic NPCI UPI
 * QR code card for INR invoices. Uses SVG so Puppeteer PDFs and print output
 * remain razor-sharp at any zoom level.
 */
export function UpiQrBlock({
    upiId,
    payeeName,
    amount,
    invoiceNumber,
    currency,
    accentColor = "#2563eb",
}: UpiQrBlockProps) {
    if (
        !upiId ||
        !isValidUpiId(upiId) ||
        !(amount > 0) ||
        (currency && currency !== "INR")
    ) {
        return null;
    }

    const cleanUpiId = upiId.trim();
    const formattedAmount = formatINR(amount);
    const upiUri = `upi://pay?pa=${encodeURIComponent(cleanUpiId)}&pn=${encodeURIComponent(
        payeeName || "Merchant"
    )}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
        invoiceNumber || "Invoice"
    )}`;

    return (
        <div
            className="relative z-20 mt-3 inline-flex flex-col items-center rounded-md border border-gray-200 bg-white p-3 text-center"
            style={{ pageBreakInside: "avoid", breakInside: "avoid" }}
            data-edit-field="details.paymentInformation.upiId"
        >
            <p
                className="mb-2 text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: accentColor }}
            >
                Scan &amp; Pay via UPI
            </p>
            <div className="rounded border border-gray-100 bg-white p-1.5">
                <QRCodeSVG
                    value={upiUri}
                    size={96}
                    level="M"
                    includeMargin={false}
                />
            </div>
            <p className="mt-2 text-xs font-bold tabular-nums text-gray-900">
                {formattedAmount}
            </p>
            <p className="mt-0.5 text-[9px] text-gray-500">
                GPay • PhonePe • Paytm • BHIM
            </p>
            <a
                href={upiUri}
                className="mt-2 inline-block rounded px-2.5 py-1 text-[10px] font-semibold text-white no-underline print:hidden"
                style={{ backgroundColor: accentColor }}
            >
                Pay {formattedAmount} via UPI
            </a>
        </div>
    );
}
