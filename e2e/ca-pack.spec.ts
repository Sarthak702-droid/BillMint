import { expect, test } from "@playwright/test";
import JSZip from "jszip";

test.describe("Monthly CA Zip Pack", () => {
    test("API rejects empty invoices and builds valid ZIP with PDFs and GST CSV", async ({
        request,
    }) => {
        const badRes = await request.post("/api/pro/ca-pack", {
            data: { periodLabel: "2026-12", invoices: [] },
        });
        expect(badRes.status()).toBe(400);

        const payload = {
            periodLabel: "2026-12",
            locale: "en",
            invoices: [
                {
                    sender: {
                        name: "Kalinga Tech Pvt Ltd",
                        address: "Infocity Patia",
                        zipCode: "751024",
                        city: "Bhubaneswar",
                        country: "India",
                        phone: "9876543210",
                        gstin: "21AABCK1234F1Z5",
                        stateCode: "21",
                    },
                    receiver: {
                        name: "=SUM(1+1)",
                        address: "MG Road",
                        zipCode: "560001",
                        city: "Bengaluru",
                        country: "India",
                        phone: "9988776655",
                        gstin: "29AABCA9999B1Z2",
                        stateCode: "29",
                    },
                    details: {
                        invoiceNumber: "INV-2026-101",
                        invoiceDate: "2026-12-05",
                        dueDate: "2026-12-20",
                        currency: "INR",
                        language: "English",
                        documentType: "tax_invoice",
                        placeOfSupply: "29",
                        taxMode: "inter",
                        items: [
                            {
                                name: "SaaS Retainer",
                                hsnSac: "998314",
                                quantity: 1,
                                unitPrice: 10000,
                                total: 10000,
                            },
                        ],
                        taxDetails: {
                            amount: 18,
                            amountType: "percentage",
                            taxID: "GST",
                        },
                        subTotal: 10000,
                        totalAmount: 11800,
                        totalAmountInWords: "Eleven Thousand Eight Hundred",
                        paymentTerms: "Net 15",
                        paymentStatus: "paid",
                        paidAmount: 11800,
                        pdfTemplate: 1,
                    },
                },
                {
                    sender: {
                        name: "Kalinga Tech Pvt Ltd",
                        address: "",
                        zipCode: "",
                        city: "",
                        country: "India",
                        phone: "",
                    },
                    receiver: {
                        name: "Odisha Foods LLP",
                        address: "",
                        zipCode: "",
                        city: "",
                        country: "India",
                        phone: "",
                    },
                    details: {
                        invoiceNumber: "INV-2026-102",
                        invoiceDate: "2026-12-12",
                        dueDate: "2026-12-28",
                        currency: "INR",
                        language: "English",
                        documentType: "bill_of_supply",
                        items: [
                            {
                                name: "Advisory",
                                hsnSac: "998311",
                                quantity: 1,
                                unitPrice: 5000,
                                total: 5000,
                            },
                        ],
                        subTotal: 5000,
                        totalAmount: 5000,
                        totalAmountInWords: "Five Thousand",
                        paymentTerms: "",
                        paymentStatus: "unpaid",
                        paidAmount: 0,
                        pdfTemplate: 1,
                    },
                },
                {
                    sender: {
                        name: "",
                        address: "",
                        zipCode: "",
                        city: "",
                        country: "",
                        phone: "",
                    },
                    receiver: {
                        name: "",
                        address: "",
                        zipCode: "",
                        city: "",
                        country: "",
                        phone: "",
                    },
                    details: {
                        invoiceNumber: "DRAFT-001",
                        invoiceDate: "",
                        dueDate: "",
                        currency: "INR",
                        language: "English",
                        documentType: "tax_invoice",
                        items: [
                            {
                                name: "Draft Service",
                                hsnSac: "",
                                quantity: 1,
                                unitPrice: 1000,
                                total: 1000,
                            },
                        ],
                        subTotal: 1000,
                        totalAmount: 1000,
                        totalAmountInWords: "",
                        paymentTerms: "",
                        paymentStatus: "draft",
                        pdfTemplate: 1,
                    },
                },
                {
                    sender: {},
                    receiver: {},
                    details: {
                        paymentStatus: "draft",
                        items: [{}],
                    },
                },
            ],
        };

        const res = await request.post("/api/pro/ca-pack", { data: payload });
        expect(res.status()).toBe(200);
        expect(res.headers()["content-type"]).toContain("application/zip");
        expect(res.headers()["x-ca-pack-count"]).toBe("4");

        const zipBuffer = await res.body();
        expect(zipBuffer.subarray(0, 2).toString("utf8")).toBe("PK");

        const zip = await JSZip.loadAsync(zipBuffer);
        const fileNames = Object.keys(zip.files);
        expect(fileNames).toContain("pdfs/INV-2026-101.pdf");
        expect(fileNames).toContain("pdfs/INV-2026-102.pdf");
        expect(fileNames).toContain("pdfs/DRAFT-001.pdf");
        expect(fileNames).toContain("pdfs/invoice-4.pdf");
        expect(fileNames).toContain("gst-summary.csv");
        expect(fileNames).toContain("invoice-register.csv");
        expect(fileNames).toContain("manifest.json");

        const pdf1 = await zip.file("pdfs/INV-2026-101.pdf")!.async("uint8array");
        expect(Buffer.from(pdf1.subarray(0, 5)).toString("utf8")).toBe("%PDF-");
        const draftPdf = await zip.file("pdfs/DRAFT-001.pdf")!.async("uint8array");
        expect(Buffer.from(draftPdf.subarray(0, 5)).toString("utf8")).toBe("%PDF-");

        const gstCsv = await zip.file("gst-summary.csv")!.async("string");
        const parseCsvRow = (line: string): string[] => {
            const cells: string[] = [];
            let cur = "";
            let inQuotes = false;
            for (let i = 0; i < line.length; i++) {
                const ch = line[i];
                if (ch === '"') {
                    if (inQuotes && line[i + 1] === '"') {
                        cur += '"';
                        i += 1;
                    } else {
                        inQuotes = !inQuotes;
                    }
                } else if (ch === "," && !inQuotes) {
                    cells.push(cur);
                    cur = "";
                } else {
                    cur += ch;
                }
            }
            cells.push(cur);
            return cells;
        };
        const csvLines = gstCsv.trim().split(/\r?\n/).map(parseCsvRow);
        const headers = csvLines[0];
        const inv101Row = csvLines.find(
            (r) => r[headers.indexOf("Invoice Number")] === "INV-2026-101"
        );
        expect(inv101Row).toBeTruthy();
        expect(inv101Row![headers.indexOf("Client Name")]).toBe("'=SUM(1+1)");
        expect(inv101Row![headers.indexOf("CGST")]).toBe("0");
        expect(inv101Row![headers.indexOf("SGST")]).toBe("0");
        expect(inv101Row![headers.indexOf("IGST")]).toBe("1800");

        const manifestRaw = await zip.file("manifest.json")!.async("string");
        const manifest = JSON.parse(manifestRaw) as { invoiceCount: number };
        expect(manifest.invoiceCount).toBe(4);
    });

    test("downloads CA Zip Pack from /en/invoices modal", async ({ page }) => {
        await page.goto("/en");
        await page
            .locator('input[name="receiver.name"]')
            .fill("CA Pack Client Pvt Ltd");
        await page
            .locator('nav[aria-label="Invoice form steps"] ol li button')
            .nth(2)
            .click();
        await page.getByPlaceholder("Item name").fill("Monthly Retainer");
        await page.getByLabel("Quantity:").fill("1");
        await page.getByLabel("Rate:").fill("25000");
        await expect(page.getByText("₹25,000.00").first()).toBeVisible();

        await page.locator('header a[href$="/invoices"]:visible').first().click();
        await expect(
            page.getByRole("heading", { name: "Invoice Tracker" })
        ).toBeVisible();

        await page
            .getByRole("button", { name: /Save Current Draft/i })
            .first()
            .click();
        await expect(
            page
                .getByText("CA Pack Client Pvt Ltd")
                .filter({ visible: true })
                .first()
        ).toBeVisible();
        await page.getByRole("button", { name: /Mark Paid/i }).first().click();

        await page.getByRole("button", { name: /CA Zip Pack/i }).click();
        await expect(
            page.getByRole("heading", { name: "Monthly CA Zip Pack" })
        ).toBeVisible();

        const downloadPromise = page.waitForEvent("download");
        await page
            .getByRole("button", { name: /Download CA Zip Pack/i })
            .click();
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toMatch(
            /^BillMint-CA-Pack-.*\.zip$/
        );
    });
});
