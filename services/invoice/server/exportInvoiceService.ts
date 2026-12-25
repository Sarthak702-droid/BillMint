import { NextRequest, NextResponse } from "next/server";

// JSON2CSV
import { AsyncParser } from "@json2csv/node";

// XML2JS
import { Builder } from "xml2js";

// Validation
import { InvoiceSchema } from "@/lib/schemas";
import { parseJsonBody } from "@/lib/server/validateRequest";
import { getStateLabel } from "@/lib/indianStates";
import {
  getEffectiveStatus,
  getInvoiceTotal,
  getOutstandingAmount,
  getPaidAmount,
} from "@/lib/invoiceTracker";

// Types
import { ExportTypes, InvoiceType } from "@/types";

export class InvoiceAmountBoundsError extends RangeError {
  constructor(message: string) {
    super(message);
    this.name = "InvoiceAmountBoundsError";
  }
}

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) when CAs open exported
 * CSVs in Excel or Google Sheets.
 */
export const sanitizeCsvCell = (value: string): string => {
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
};

export const sanitizeFilenamePart = (value?: string): string => {
  if (!value) return "";
  return value
    .trim()
    .replace(/[/\\?%*:|"<> ]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
};

const getExportFilename = (invoiceNumber: string | undefined, ext: string) => {
  const sanitized = sanitizeFilenamePart(invoiceNumber);
  return sanitized
    ? `BillMint-Invoice-${sanitized}.${ext}`
    : `BillMint-Invoice.${ext}`;
};

export type GstCsvRow = {
  "Invoice Number": string;
  Date: string;
  "Client Name": string;
  "Client GSTIN": string;
  "Place of Supply": string;
  "HSN/SAC": string;
  "Taxable Value": number;
  CGST: number;
  SGST: number;
  IGST: number;
  "Line Total": number;
  "Total Invoice Value": number;
};

function computeInvoiceLevelTotals(invoice: InvoiceType) {
  const { sender, details } = invoice;
  const items = Array.isArray(details.items) ? details.items : [];
  const isBillOfSupply = details.documentType === "bill_of_supply";
  const effectiveTaxMode: "intra" | "inter" =
    sender?.stateCode && details.placeOfSupply
      ? sender.stateCode === details.placeOfSupply
        ? "intra"
        : "inter"
      : details.taxMode || "intra";

  const rawSubTotal = items.reduce(
    (sum, item) => sum + (Number(item?.total) || 0),
    0
  );

  const discountVal = Number(details.discountDetails?.amount || 0);
  const discountType = details.discountDetails?.amountType || "amount";
  const totalDiscount =
    discountType === "percentage"
      ? rawSubTotal * (discountVal / 100)
      : discountVal;

  const netSubTotal = round2(Math.max(0, rawSubTotal - totalDiscount));

  const taxVal = Number(details.taxDetails?.amount || 0);
  const taxType = details.taxDetails?.amountType || "percentage";
  const rawTax = isBillOfSupply
    ? 0
    : taxType === "percentage"
      ? Math.max(0, netSubTotal * (taxVal / 100))
      : Math.max(0, taxVal);

  const totalTax = round2(rawTax);
  let cgst = 0;
  let sgst = 0;
  let igst = 0;

  if (!isBillOfSupply && totalTax > 0) {
    if (effectiveTaxMode === "intra") {
      cgst = round2(totalTax / 2);
      sgst = round2(totalTax - cgst);
    } else {
      igst = totalTax;
    }
  }

  return {
    taxableValue: netSubTotal,
    cgst,
    sgst,
    igst,
    totalTax,
  };
}

export function buildGstCsvRows(invoice: InvoiceType): GstCsvRow[] {
  const { receiver, details } = invoice;
  const items = Array.isArray(details.items) ? details.items : [];

  const invoiceNumber = details.invoiceNumber || "";
  const date = details.invoiceDate || "";
  const clientName = receiver?.name || "";
  const clientGstin = receiver?.gstin || "";
  const placeOfSupply =
    getStateLabel(details.placeOfSupply) || details.placeOfSupply || "";

  const isBillOfSupply = details.documentType === "bill_of_supply";
  const invoiceTotals = computeInvoiceLevelTotals(invoice);
  const totalInvoiceValue = round2(Number(details.totalAmount || 0));

  if (items.length === 0) {
    return [
      {
        "Invoice Number": invoiceNumber,
        Date: date,
        "Client Name": clientName,
        "Client GSTIN": clientGstin,
        "Place of Supply": placeOfSupply,
        "HSN/SAC": "",
        "Taxable Value": invoiceTotals.taxableValue,
        CGST: invoiceTotals.cgst,
        SGST: invoiceTotals.sgst,
        IGST: invoiceTotals.igst,
        "Line Total": round2(
          invoiceTotals.taxableValue + invoiceTotals.totalTax
        ),
        "Total Invoice Value": totalInvoiceValue,
      },
    ];
  }

  // Integer-paise largest-remainder allocation guarantees every row is >= 0
  // and summed gst-summary.csv columns match computeInvoiceLevelTotals() to the paise.
  const allocatePaise = (targetPaise: number, weights: number[]): number[] => {
    if (weights.length === 0) return [];
    if (!Number.isFinite(targetPaise)) {
      throw new InvoiceAmountBoundsError("Monetary total must be finite.");
    }
    const roundedTarget = Math.round(targetPaise);
    if (!Number.isSafeInteger(roundedTarget)) {
      throw new InvoiceAmountBoundsError(
        "Monetary total exceeds safe integer paise precision."
      );
    }
    const safeTarget = Math.max(0, roundedTarget);
    if (safeTarget === 0) return new Array(weights.length).fill(0);

    const sanitized = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
    const totalWeight = sanitized.reduce((sum, w) => sum + w, 0);
    if (!Number.isFinite(totalWeight)) {
      throw new InvoiceAmountBoundsError("Item weight sum must be finite.");
    }
    const normalized =
      totalWeight > 0
        ? sanitized.map((w) => w / totalWeight)
        : sanitized.map(() => 1 / sanitized.length);

    const exact = normalized.map((w) => w * safeTarget);
    const floors = exact.map((val) => Math.floor(val));
    const remainder = safeTarget - floors.reduce((sum, v) => sum + v, 0);

    if (remainder !== 0) {
      if (
        !Number.isSafeInteger(remainder) ||
        Math.abs(remainder) > weights.length + 1
      ) {
        throw new InvoiceAmountBoundsError(
          "Monetary allocation remainder exceeds item count bounds."
        );
      }

      if (remainder > 0) {
        // Distribute in O(N log N) strictly bounded by weights.length iterations.
        const baseAdd = Math.floor(remainder / weights.length);
        if (baseAdd > 0) {
          for (let i = 0; i < floors.length; i++) {
            floors[i] += baseAdd;
          }
        }
        const extraCount = remainder - baseAdd * weights.length;
        if (extraCount > 0) {
          const order = exact
            .map((val, index) => ({ index, frac: val - floors[index] }))
            .sort((a, b) => b.frac - a.frac || a.index - b.index);
          for (let k = 0; k < extraCount; k++) {
            floors[order[k].index] += 1;
          }
        }
      } else {
        // Rebalance tiny floating-point overshoot (e.g. -1 paisa on 1e15+ totals)
        let excess = -remainder;
        const order = exact
          .map((val, index) => ({ index, frac: val - floors[index] }))
          .sort((a, b) => a.frac - b.frac || b.index - a.index);
        for (const item of order) {
          if (excess <= 0) break;
          if (floors[item.index] > 0) {
            floors[item.index] -= 1;
            excess -= 1;
          }
        }
        if (excess > 0) {
          throw new InvoiceAmountBoundsError(
            "Unable to rebalance negative monetary allocation remainder."
          );
        }
      }
    }

    return floors;
  };

  const lineRawWeights = items.map((item) => Math.max(0, Number(item?.total) || 0));
  const taxablePaise = allocatePaise(
    Math.round(invoiceTotals.taxableValue * 100),
    lineRawWeights
  );
  const taxWeights =
    taxablePaise.some((p) => p > 0) ? taxablePaise : lineRawWeights;

  const cgstPaise = isBillOfSupply
    ? new Array(items.length).fill(0)
    : allocatePaise(Math.round(invoiceTotals.cgst * 100), taxWeights);
  const sgstPaise = isBillOfSupply
    ? new Array(items.length).fill(0)
    : allocatePaise(Math.round(invoiceTotals.sgst * 100), taxWeights);
  const igstPaise = isBillOfSupply
    ? new Array(items.length).fill(0)
    : allocatePaise(Math.round(invoiceTotals.igst * 100), taxWeights);

  const rows = items.map((item, idx) => {
    const lineTaxable = taxablePaise[idx] / 100;
    const cgst = cgstPaise[idx] / 100;
    const sgst = sgstPaise[idx] / 100;
    const igst = igstPaise[idx] / 100;
    const lineTotal =
      (taxablePaise[idx] + cgstPaise[idx] + sgstPaise[idx] + igstPaise[idx]) /
      100;

    return {
      "Invoice Number": invoiceNumber,
      Date: date,
      "Client Name": clientName,
      "Client GSTIN": clientGstin,
      "Place of Supply": placeOfSupply,
      "HSN/SAC": item?.hsnSac || "",
      "Taxable Value": lineTaxable,
      CGST: cgst,
      SGST: sgst,
      IGST: igst,
      "Line Total": lineTotal,
      "Total Invoice Value": totalInvoiceValue,
    };
  });

  return rows;
}

/**
 * Export an invoice in selected format.
 *
 * @param {NextRequest} req - The Next.js request object.
 * @returns {NextResponse} A response object containing the exported data in the requested format.
 */
export async function exportInvoiceService(req: NextRequest) {
  const format = req.nextUrl.searchParams.get("format");

  const parsed = await parseJsonBody(req, InvoiceSchema);
  if (!parsed.ok) return parsed.response;

  const body = parsed.data;
  const invoiceNumber = body.details?.invoiceNumber;

  try {
    switch (format) {
      case ExportTypes.JSON: {
        const jsonData = JSON.stringify(body);
        const filename = getExportFilename(invoiceNumber, "json");
        return new NextResponse(jsonData, {
          headers: {
            "Content-Type": "application/json",
            "Content-Disposition": `attachment; filename="${filename}"`,
          },
          status: 200,
        });
      }
      case ExportTypes.CSV: {
        const rows = buildGstCsvRows(body).map((row) => ({
          ...row,
          "Invoice Number": sanitizeCsvCell(row["Invoice Number"]),
          Date: sanitizeCsvCell(row.Date),
          "Client Name": sanitizeCsvCell(row["Client Name"]),
          "Client GSTIN": sanitizeCsvCell(row["Client GSTIN"]),
          "Place of Supply": sanitizeCsvCell(row["Place of Supply"]),
          "HSN/SAC": sanitizeCsvCell(row["HSN/SAC"]),
        }));
        const parser = new AsyncParser({
          fields: [
            "Invoice Number",
            "Date",
            "Client Name",
            "Client GSTIN",
            "Place of Supply",
            "HSN/SAC",
            "Taxable Value",
            "CGST",
            "SGST",
            "IGST",
            "Line Total",
            "Total Invoice Value",
          ],
        });
        const csv = await parser.parse(rows).promise();
        const filename = getExportFilename(invoiceNumber, "csv");
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${filename}"`,
          },
        });
      }
      case ExportTypes.XML: {
        const builder = new Builder();
        const xml = builder.buildObject(body);
        const filename = getExportFilename(invoiceNumber, "xml");
        return new NextResponse(xml, {
          headers: {
            "Content-Type": "application/xml",
            "Content-Disposition": `attachment; filename="${filename}"`,
          },
        });
      }
      default:
        return NextResponse.json(
          { error: `Unsupported export format: ${format ?? "none"}` },
          { status: 400 }
        );
    }
  } catch (error) {
    if (error instanceof InvoiceAmountBoundsError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("Export error:", error);

    return NextResponse.json(
      { error: "Failed to export invoice" },
      { status: 500 }
    );
  }
}

export async function buildConsolidatedGstCsv(
  invoices: InvoiceType[]
): Promise<string> {
  const rows = invoices.flatMap((invoice) => {
    const currency = (invoice.details?.currency || "INR").trim().toUpperCase();
    const status = getEffectiveStatus(invoice);
    const paidAmount = round2(getPaidAmount(invoice));
    const balanceDue = round2(getOutstandingAmount(invoice));

    return buildGstCsvRows(invoice).map((row, idx) => ({
      "Invoice Number": sanitizeCsvCell(row["Invoice Number"]),
      Date: sanitizeCsvCell(row.Date),
      "Client Name": sanitizeCsvCell(row["Client Name"]),
      "Client GSTIN": sanitizeCsvCell(row["Client GSTIN"]),
      "Place of Supply": sanitizeCsvCell(row["Place of Supply"]),
      Currency: sanitizeCsvCell(currency),
      "Payment Status": sanitizeCsvCell(status),
      "HSN/SAC": sanitizeCsvCell(row["HSN/SAC"]),
      "Taxable Value": row["Taxable Value"],
      CGST: row.CGST,
      SGST: row.SGST,
      IGST: row.IGST,
      "Line Total": row["Line Total"],
      "Total Invoice Value": idx === 0 ? row["Total Invoice Value"] : "",
      "Paid Amount": idx === 0 ? paidAmount : "",
      "Balance Due": idx === 0 ? balanceDue : "",
    }));
  });

  const parser = new AsyncParser({
    fields: [
      "Invoice Number",
      "Date",
      "Client Name",
      "Client GSTIN",
      "Place of Supply",
      "Currency",
      "Payment Status",
      "HSN/SAC",
      "Taxable Value",
      "CGST",
      "SGST",
      "IGST",
      "Line Total",
      "Total Invoice Value",
      "Paid Amount",
      "Balance Due",
    ],
  });
  return parser.parse(rows).promise();
}

export async function buildInvoiceRegisterCsv(
  invoices: InvoiceType[]
): Promise<string> {
  const rows = invoices.map((invoice) => {
    const {
      taxableValue: taxableTotal,
      cgst: cgstTotal,
      sgst: sgstTotal,
      igst: igstTotal,
      totalTax,
    } = computeInvoiceLevelTotals(invoice);
    const currency = (invoice.details?.currency || "INR").trim().toUpperCase();
    const status = getEffectiveStatus(invoice);
    const totalValue = round2(getInvoiceTotal(invoice));
    const paidAmount = round2(getPaidAmount(invoice));
    const balanceDue = round2(getOutstandingAmount(invoice));
    const placeOfSupply =
      getStateLabel(invoice.details?.placeOfSupply) ||
      invoice.details?.placeOfSupply ||
      "";

    return {
      "Invoice Number": sanitizeCsvCell(invoice.details?.invoiceNumber || ""),
      Date: sanitizeCsvCell(invoice.details?.invoiceDate || ""),
      "Due Date": sanitizeCsvCell(invoice.details?.dueDate || ""),
      "Client Name": sanitizeCsvCell(invoice.receiver?.name || ""),
      "Client GSTIN": sanitizeCsvCell(invoice.receiver?.gstin || ""),
      "Place of Supply": sanitizeCsvCell(placeOfSupply),
      Currency: sanitizeCsvCell(currency),
      "Payment Status": sanitizeCsvCell(status),
      "Taxable Value": taxableTotal,
      CGST: cgstTotal,
      SGST: sgstTotal,
      IGST: igstTotal,
      "Total Tax": totalTax,
      "Total Invoice Value": totalValue,
      "Paid Amount": paidAmount,
      "Balance Due": balanceDue,
    };
  });

  const parser = new AsyncParser({
    fields: [
      "Invoice Number",
      "Date",
      "Due Date",
      "Client Name",
      "Client GSTIN",
      "Place of Supply",
      "Currency",
      "Payment Status",
      "Taxable Value",
      "CGST",
      "SGST",
      "IGST",
      "Total Tax",
      "Total Invoice Value",
      "Paid Amount",
      "Balance Due",
    ],
  });
  return parser.parse(rows).promise();
}
