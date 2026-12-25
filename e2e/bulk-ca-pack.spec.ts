import { expect, test } from "@playwright/test";

test.describe("Bulk Monthly CA Packs across brands (Step 9)", () => {
    test("API rejects unauthenticated POST /api/agency/bulk-ca-pack", async ({
        request,
    }) => {
        const res = await request.post("/api/agency/bulk-ca-pack", {
            data: { month: "2026-12", brandKeys: [] },
        });
        expect(res.status()).toBe(401);
    });

    test("Free plan gates Bulk Pack button to Pro/Agency modal without calling API", async ({
        page,
    }) => {
        let apiCalls = 0;
        await page.route("**/api/agency/bulk-ca-pack*", async (route) => {
            apiCalls += 1;
            await route.fulfill({ status: 403, json: { ok: false } });
        });

        await page.goto("/en/invoices");
        const gateBtn = page.getByRole("button", { name: /Bulk Pack · Agency/i });
        await expect(gateBtn).toBeVisible();
        await gateBtn.click();

        await expect(
            page.getByRole("dialog").getByText(/BillMint Pro/i).first()
        ).toBeVisible();
        expect(apiCalls).toBe(0);
    });

    test("Agency user selects multiple brands and downloads Bulk CA Pack ZIP without overflow", async ({
        page,
    }) => {
        await page.clock.install({ time: new Date("2026-12-20T10:00:00.000Z") });
        await page.addInitScript(() => {
            const invoices = [
                {
                    sender: { name: "Alpha Studio", gstin: "27AABCA1111A1Z1" },
                    receiver: { name: "Client One" },
                    details: {
                        invoiceNumber: "ALP-001",
                        invoiceDate: "2026-12-05",
                        dueDate: "2026-12-20",
                        currency: "INR",
                        paymentStatus: "paid",
                        totalAmount: 11800,
                        subTotal: 10000,
                        items: [{ name: "Design", quantity: 1, unitPrice: 10000, total: 10000 }],
                        savedAtMs: Date.parse("2026-12-05T10:00:00.000Z"),
                    },
                },
                {
                    sender: { name: "Beta Labs", gstin: "29AABCB2222B1Z2" },
                    receiver: { name: "Client Two" },
                    details: {
                        invoiceNumber: "BET-002",
                        invoiceDate: "2026-12-10",
                        dueDate: "2026-12-25",
                        currency: "INR",
                        paymentStatus: "unpaid",
                        totalAmount: 23600,
                        subTotal: 20000,
                        items: [{ name: "Retainer", quantity: 1, unitPrice: 20000, total: 20000 }],
                        savedAtMs: Date.parse("2026-12-10T10:00:00.000Z"),
                    },
                },
            ];
            localStorage.setItem("savedInvoices", JSON.stringify(invoices));
        });

        await page.route("**/api/auth/get-session", async (route) => {
            await route.fulfill({
                status: 200,
                json: {
                    user: {
                        id: "user-agency-bulk",
                        email: "bulk@billmint.in",
                        name: "Agency Owner",
                    },
                    session: { id: "sess-agency-bulk" },
                },
            });
        });

        await page.route("**/api/pro/entitlement", async (route) => {
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    tier: "agency",
                    plan: "agency",
                    isPro: true,
                    isAgency: true,
                    authenticated: true,
                    user: {
                        id: "user-agency-bulk",
                        email: "bulk@billmint.in",
                        name: "Agency Owner",
                    },
                    licenseKeyMasked: "BMAG-****-7777",
                },
            });
        });

        await page.route("**/api/agency/brands", async (route) => {
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    userId: "user-agency-bulk",
                    brands: [
                        {
                            id: "11111111-1111-4111-8111-111111111111",
                            userId: "user-agency-bulk",
                            name: "Alpha Studio",
                            isDefault: true,
                            logoDataUrl: null,
                            sender: { name: "Alpha Studio", gstin: "27AABCA1111A1Z1" },
                            paymentInformation: {},
                            defaultDocumentType: "tax_invoice",
                            invoicePrefix: "ALP",
                            createdAt: "2026-12-01T00:00:00.000Z",
                            updatedAt: "2026-12-01T00:00:00.000Z",
                        },
                    ],
                },
            });
        });

        const captured: { payload: Record<string, unknown> | null } = { payload: null };
        await page.route("**/api/agency/bulk-ca-pack", async (route) => {
            expect(route.request().headers()["x-billmint-user-id"]).toBe(
                "user-agency-bulk"
            );
            captured.payload = route.request().postDataJSON() as Record<string, unknown>;
            await route.fulfill({
                status: 200,
                contentType: "application/zip",
                headers: {
                    "Content-Disposition":
                        'attachment; filename="BillMint-Bulk-CA-Pack-2026-12.zip"',
                    "X-Bulk-CA-Brands": "2",
                    "X-Bulk-CA-Invoices": "2",
                },
                body: Buffer.from("PK\x03\x04mock-zip"),
            });
        });

        await page.goto("/en/invoices");
        const bulkBtn = page.getByRole("button", { name: /^Bulk CA Pack$/i });
        await expect(bulkBtn).toBeVisible();
        await bulkBtn.click();

        const dialog = page.getByRole("dialog");
        await expect(dialog.getByText("Bulk Monthly CA Pack")).toBeVisible();
        await expect(dialog.getByText("Alpha Studio")).toBeVisible();
        await expect(dialog.getByText("Beta Labs")).toBeVisible();
        await expect(
            dialog.getByText(/2 brand\(s\) · 2 invoice\(s\) selected/i)
        ).toBeVisible();

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth
        );
        expect(overflow).toBeLessThanOrEqual(2);

        const [download] = await Promise.all([
            page.waitForEvent("download"),
            dialog.getByRole("button", { name: /Download Bulk ZIP/i }).click(),
        ]);
        expect(download.suggestedFilename()).toBe("BillMint-Bulk-CA-Pack-2026-12.zip");
        expect(captured.payload).not.toBeNull();
        expect(captured.payload?.month).toBe("2026-12");
        expect((captured.payload?.brandKeys as string[])?.length).toBe(2);
    });
});
