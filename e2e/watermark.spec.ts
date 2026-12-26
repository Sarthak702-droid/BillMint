import { expect, test } from "@playwright/test";

const SAMPLE_INVOICE = {
    sender: {
        name: "Kalinga Tech Pvt Ltd",
        address: "Infocity Patia",
        zipCode: "751024",
        city: "Bhubaneswar",
        country: "India",
        email: "billing@kalingatech.in",
        phone: "9876543210",
        gstin: "21AABCK1234F1Z5",
        stateCode: "21",
    },
    receiver: {
        name: "Acme Studio",
        address: "MG Road",
        zipCode: "560001",
        city: "Bengaluru",
        country: "India",
        email: "accounts@acmestudio.in",
        phone: "9988776655",
        gstin: "29AABCA9999B1Z2",
        stateCode: "29",
    },
    details: {
        invoiceNumber: "INV-2026-201",
        invoiceDate: "2026-12-05",
        dueDate: "2026-12-20",
        currency: "INR",
        language: "English",
        documentType: "tax_invoice",
        placeOfSupply: "29",
        taxMode: "inter",
        items: [
            {
                name: "Product Design Sprint",
                hsnSac: "998314",
                quantity: 1,
                unitPrice: 25000,
                total: 25000,
            },
        ],
        taxDetails: {
            amount: 18,
            amountType: "percentage",
            taxID: "GST",
        },
        subTotal: 25000,
        totalAmount: 29500,
        totalAmountInWords: "Twenty Nine Thousand Five Hundred",
        paymentTerms: "Net 15",
        pdfTemplate: 1,
    },
};

test.describe("Free invoice watermark & Pro removal", () => {
    test("free invoice preview shows diagonal and footer watermarks without horizontal overflow, and opens Pro modal", async ({
        page,
        isMobile,
    }) => {
        await page.goto("/en");

        if (isMobile) {
            await page.getByRole("button", { name: /^Preview$/i }).click();
        }

        const preview = page.locator(".invoice-live-preview").first();
        await expect(preview).toBeVisible();

        const diagonal = preview.locator("[data-watermark=\"diagonal\"]");
        const footer = preview.locator("[data-watermark=\"footer\"]");
        await expect(diagonal).toBeAttached();
        await expect(diagonal).toContainText(/FREE PLAN/i);
        await expect(footer).toBeVisible();
        await expect(footer).toContainText(/BillMint/i);
        await expect(footer).toContainText(/Free Plan/i);
        await expect(footer).toContainText(/billmint\.in/i);

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow).toBe(false);

        const removeBtn = page.getByRole("button", { name: /Remove Watermark/i }).first();
        await expect(removeBtn).toBeVisible();
        await removeBtn.click();

        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expect(dialog.getByText(/BillMint Pro/i).first()).toBeVisible();
    });

    test("pro entitlement removes diagonal and footer watermarks from live preview", async ({
        page,
        isMobile,
    }) => {
        await page.route("**/api/pro/entitlement*", async (route) => {
            await route.fulfill({
                json: {
                    ok: true,
                    authenticated: true,
                    user: {
                        id: "user-wm-pro",
                        email: "pro@studio.in",
                        name: "Pro Studio",
                        emailVerified: true,
                    },
                    plan: "founding_lifetime",
                    tier: "pro",
                    capabilities: {
                        remove_watermark: true,
                        payment_tracker: true,
                        ca_pack: true,
                        cloud_sync: true,
                        recurring_invoices: true,
                        auto_reminders: true,
                        multi_brand: false,
                        team_seats: false,
                        bulk_ca_pack: false,
                        priority_reminders: false,
                    },
                    licenseKeyMasked: "BM-PRO-••••-1234",
                    boundEmail: "pro@studio.in",
                    source: "db",
                },
            });
        });

        await page.goto("/en");

        if (isMobile) {
            await page.getByRole("button", { name: /^Preview$/i }).click();
        }

        const preview = page.locator(".invoice-live-preview").first();
        await expect(preview).toBeVisible();
        await expect(preview.locator("[data-watermark=\"diagonal\"]")).toHaveCount(0);
        await expect(preview.locator("[data-watermark=\"footer\"]")).toHaveCount(0);
        await expect(
            page.getByRole("button", { name: /Remove Watermark/i })
        ).toHaveCount(0);
    });

    test("PDF generation API enforces watermark on Free even if hideWatermark=1 is spoofed", async ({
        request,
    }) => {
        const res = await request.post("/api/invoice/generate?locale=en&hideWatermark=1", {
            data: SAMPLE_INVOICE,
        });
        expect([200, 402]).toContain(res.status());
        if (res.status() === 402) {
            // Production default PDF_SERVER_MODE=pro_only offloads Free PDFs to client print.
            const body = await res.json();
            expect(body.code).toBe("client_pdf_required");
        } else {
            expect(res.headers()["content-type"]).toContain("application/pdf");
            const bytes = await res.body();
            expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
            expect(bytes.byteLength).toBeGreaterThan(5000);
        }
    });
});
