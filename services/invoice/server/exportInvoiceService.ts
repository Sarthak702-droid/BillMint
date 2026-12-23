import { NextRequest, NextResponse } from "next/server";

// JSON2CSV
import { AsyncParser } from "@json2csv/node";

// XML2JS
import { Builder } from "xml2js";

// Validation
import { InvoiceSchema } from "@/lib/schemas";
import { parseJsonBody } from "@/lib/server/validateRequest";
import { getStateLabel } from "@/lib/indianStates";

// Types
import { ExportTypes, InvoiceType } from "@/types";

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) when CAs open exported
 * CSVs in Excel or Google Sheets.
 */
const sanitizeCsvCell = (value: string): string => {
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
};

const sanitizeFilenamePart = (value?: string): string => {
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

type GstCsvRow = {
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

function buildGstCsvRows(invoice: InvoiceType): GstCsvRow[] {
  const { sender, receiver, details } = invoice;
  const items = Array.isArray(details.items) ? details.items : [];

  const invoiceNumber = details.invoiceNumber || "";
  const date = details.invoiceDate || "";
  const clientName = receiver?.name || "";
  const clientGstin = receiver?.gstin || "";
  const placeOfSupply =
    getStateLabel(details.placeOfSupply) || details.placeOfSupply || "";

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

  const netSubTotal = Math.max(0, rawSubTotal - totalDiscount);

  const taxVal = Number(details.taxDetails?.amount || 0);
  const taxType = details.taxDetails?.amountType || "percentage";
  const totalTax = isBillOfSupply
    ? 0
    : taxType === "percentage"
      ? Math.max(0, netSubTotal * (taxVal / 100))
      : Math.max(0, taxVal);

  const totalInvoiceValue = round2(Number(details.totalAmount || 0));

  if (items.length === 0) {
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    if (totalTax > 0) {
      if (effectiveTaxMode === "intra") {
        cgst = round2(totalTax / 2);
        sgst = round2(totalTax - cgst);
      } else {
        igst = round2(totalTax);
      }
    }
    return [
      {
        "Invoice Number": invoiceNumber,
        Date: date,
        "Client Name": clientName,
        "Client GSTIN": clientGstin,
        "Place of Supply": placeOfSupply,
        "HSN/SAC": "",
        "Taxable Value": round2(netSubTotal),
        CGST: cgst,
        SGST: sgst,
        IGST: igst,
        "Line Total": round2(netSubTotal + cgst + sgst + igst),
        "Total Invoice Value": totalInvoiceValue,
      },
    ];
  }

  return items.map((item) => {
    const lineRaw = Number(item?.total) || 0;
    const weight =
      rawSubTotal > 0 ? lineRaw / rawSubTotal : 1 / Math.max(1, items.length);
    const lineTaxable = round2(Math.max(0, lineRaw - totalDiscount * weight));
    const lineTax =
      totalTax > 0
        ? taxType === "percentage"
          ? round2(lineTaxable * (taxVal / 100))
          : round2(totalTax * weight)
        : 0;

    let cgst = 0;
    let sgst = 0;
    let igst = 0;

    if (!isBillOfSupply && lineTax > 0) {
      if (effectiveTaxMode === "intra") {
        cgst = round2(lineTax / 2);
        sgst = round2(lineTax - cgst);
      } else {
        igst = lineTax;
      }
    }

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
      "Line Total": round2(lineTaxable + cgst + sgst + igst),
      "Total Invoice Value": totalInvoiceValue,
    };
  });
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
    console.error("Export error:", error);

    return NextResponse.json(
      { error: "Failed to export invoice" },
      { status: 500 }
    );
  }
}
