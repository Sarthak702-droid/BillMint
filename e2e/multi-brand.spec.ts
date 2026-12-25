import { expect, test } from "@playwright/test";

const TINY_PNG =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

test.describe("Multi-brand seller profiles & logos (Step 7)", () => {
    test("API rejects unauthenticated requests on /api/agency/brands", async ({
        request,
    }) => {
        const getRes = await request.get("/api/agency/brands");
        expect(getRes.status()).toBe(401);

        const postRes = await request.post("/api/agency/brands", {
            data: { name: "Unauthorized Brand" },
        });
        expect(postRes.status()).toBe(401);

        const delRes = await request.delete(
            "/api/agency/brands/00000000-0000-0000-0000-000000000001"
        );
        expect(delRes.status()).toBe(401);
    });

    test("Free plan gates Brands button to Pro/Agency modal without calling brands API", async ({
        page,
    }) => {
        let apiCalls = 0;
        await page.route("**/api/agency/brands*", async (route) => {
            apiCalls += 1;
            await route.fulfill({ status: 403, json: { ok: false } });
        });

        await page.goto("/en/invoices");
        const gateBtn = page.getByRole("button", { name: /Brands · Agency/i });
        await expect(gateBtn).toBeVisible();
        await gateBtn.click();

        await expect(
            page.getByRole("dialog").getByText(/BillMint Pro/i).first()
        ).toBeVisible();
        expect(apiCalls).toBe(0);
    });

    test("Agency user creates, sets default, and deletes a brand without overflow", async ({
        page,
    }) => {
        const brands: Array<Record<string, unknown>> = [
            {
                id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                userId: "user-agency-1",
                name: "Primary Agency",
                isDefault: true,
                logoDataUrl: TINY_PNG,
                sender: { name: "Primary Agency", gstin: "27AABCP1234A1Z5" },
                paymentInformation: { upiId: "primary@okaxis" },
                defaultDocumentType: "tax_invoice",
                invoicePrefix: "PRI",
                createdAt: "2026-12-25T00:00:00.000Z",
                updatedAt: "2026-12-25T00:00:00.000Z",
            },
        ];

        await page.route("**/api/auth/get-session", async (route) => {
            await route.fulfill({
                status: 200,
                json: {
                    user: {
                        id: "user-agency-1",
                        email: "agency@billmint.in",
                        name: "Agency Owner",
                    },
                    session: { id: "sess-agency-1" },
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
                        id: "user-agency-1",
                        email: "agency@billmint.in",
                        name: "Agency Owner",
                    },
                    licenseKeyMasked: "BMAG-****-9999",
                },
            });
        });

        await page.route("**/api/agency/brands", async (route) => {
            expect(route.request().headers()["x-billmint-user-id"]).toBe(
                "user-agency-1"
            );
            if (route.request().method() === "GET") {
                await route.fulfill({
                    status: 200,
                    json: { ok: true, userId: "user-agency-1", brands },
                });
                return;
            }
            const body = route.request().postDataJSON() as Record<string, unknown>;
            const created = {
                id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
                userId: "user-agency-1",
                name: body.name,
                isDefault: false,
                logoDataUrl: body.logoDataUrl ?? null,
                sender: body.sender ?? {},
                paymentInformation: body.paymentInformation ?? {},
                defaultDocumentType: "tax_invoice",
                invoicePrefix: body.invoicePrefix ?? "INV",
                createdAt: "2026-12-25T01:00:00.000Z",
                updatedAt: "2026-12-25T01:00:00.000Z",
            };
            brands.push(created);
            await route.fulfill({
                status: 201,
                json: { ok: true, userId: "user-agency-1", brand: created },
            });
        });

        await page.route("**/api/agency/brands/bbbbbbbb-*", async (route) => {
            expect(route.request().headers()["x-billmint-user-id"]).toBe(
                "user-agency-1"
            );
            if (route.request().method() === "PATCH") {
                for (const b of brands) {
                    b.isDefault = b.id === "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
                }
                await route.fulfill({
                    status: 200,
                    json: { ok: true, userId: "user-agency-1", brand: brands[1] },
                });
                return;
            }
            const idx = brands.findIndex(
                (b) => b.id === "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
            );
            if (idx !== -1) brands.splice(idx, 1);
            await route.fulfill({
                status: 200,
                json: { ok: true, userId: "user-agency-1" },
            });
        });

        await page.goto("/en/invoices");
        const brandsBtn = page.getByRole("button", { name: /^Brands$/i });
        await expect(brandsBtn).toBeVisible();
        await brandsBtn.click();

        const dialog = page.getByRole("dialog");
        await expect(
            dialog.getByText("Multi-Brand Seller Profiles")
        ).toBeVisible();
        await expect(dialog.getByText("Primary Agency")).toBeVisible();

        await dialog.getByLabel("Brand / Legal Name").fill("PixelCraft Labs");
        await dialog.getByLabel("GSTIN (Optional)").fill("29AABCP5678B1Z2");
        await dialog.getByLabel("Invoice Prefix").fill("PCL");
        await dialog.getByLabel("UPI ID (Optional)").fill("pixel@okicici");
        await dialog.getByRole("button", { name: /Save Brand/i }).click();

        await expect(dialog.getByText("PixelCraft Labs")).toBeVisible();
        await dialog.getByRole("button", { name: /Set Default/i }).click();
        await expect(dialog.getByText("Saved Brands (2)")).toBeVisible();

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth
        );
        expect(overflow).toBeLessThanOrEqual(2);

        await dialog.getByRole("button", { name: "Delete PixelCraft Labs" }).click();
        await expect(dialog.getByText("Saved Brands (1)")).toBeVisible();
    });
});
