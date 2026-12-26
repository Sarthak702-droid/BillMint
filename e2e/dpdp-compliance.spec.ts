import { expect, test } from "@playwright/test";

test.describe("DPDP Rules, 2025 Compliance & Legal Readiness", () => {
    test("new DPDP account/consent APIs enforce strict auth & validation", async ({
        request,
    }) => {
        const exportRes = await request.get("/api/account/export");
        expect(exportRes.status()).toBe(401);

        const exportZipRes = await request.get("/api/account/export?format=zip");
        expect(exportZipRes.status()).toBe(401);

        const deleteRes = await request.post("/api/account/delete", {
            data: { confirmText: "DELETE", acknowledgePermanent: true },
        });
        expect(deleteRes.status()).toBe(401);

        const consentGet = await request.get("/api/consent");
        expect(consentGet.status()).toBe(401);

        // Non-waitlist consent requires authenticated user
        const consentPostAuth = await request.post("/api/consent", {
            data: { purpose: "account_auth", accepted: true },
        });
        expect(consentPostAuth.status()).toBe(401);

        // Waitlist strictly rejects missing Rule 3 consent checkbox
        const waitlistNoConsent = await request.post("/api/waitlist", {
            data: { email: "dpdp-test@example.com", plan: "pro_yearly" },
        });
        expect(waitlistNoConsent.status()).toBe(400);
    });

    test("all legal pages render cleanly without horizontal overflow and sitemap includes them", async ({
        page,
        request,
    }) => {
        const routes = [
            { path: "/en/privacy", heading: /Privacy Notice/i },
            { path: "/en/terms", heading: /Terms of Service/i },
            { path: "/en/refund-policy", heading: /Cancellation & Refund Policy/i },
            { path: "/en/contact", heading: /Contact & Grievance Redressal/i },
        ];

        for (const { path, heading } of routes) {
            await page.goto(path);
            await expect(
                page.getByRole("heading", { level: 1, name: heading })
            ).toBeVisible();
            const overflow = await page.evaluate(
                () => document.documentElement.scrollWidth > window.innerWidth + 1
            );
            expect(overflow).toBe(false);
        }

        // Standalone Privacy Notice verifies Rule 9 Grievance Officer + Rule 11 panel
        await page.goto("/en/privacy");
        await expect(page.getByText(/Grievance Contact Person/i)).toBeVisible();
        await expect(page.getByTestId("dpdp-data-privacy-section")).toBeVisible();

        // Footer exposes all 4 legal links
        const footer = page.locator("footer");
        await expect(footer.getByRole("link", { name: /^Privacy$/i })).toBeVisible();
        await expect(footer.getByRole("link", { name: /^Terms$/i })).toBeVisible();
        await expect(footer.getByRole("link", { name: /^Refunds$/i })).toBeVisible();
        await expect(footer.getByRole("link", { name: /^Contact$/i })).toBeVisible();

        // Sitemap advertises legal pages for SEO & Razorpay verification
        const sitemap = await request.get("/sitemap.xml");
        expect(sitemap.ok()).toBeTruthy();
        const xml = await sitemap.text();
        expect(xml).toContain("/en/privacy");
        expect(xml).toContain("/en/terms");
        expect(xml).toContain("/en/refund-policy");
        expect(xml).toContain("/en/contact");
    });

    test("login page requires explicit unchecked DPDP consent before Google Sign-in", async ({
        page,
    }) => {
        await page.goto("/en/login");
        const checkbox = page.getByTestId("login-privacy-consent");
        await expect(checkbox).toBeVisible();
        await expect(checkbox).not.toBeChecked();

        const signInBtn = page.getByRole("button", {
            name: /Continue as Admin with Google/i,
        });
        await expect(signInBtn).toBeDisabled();

        await checkbox.check();
        await expect(signInBtn).toBeEnabled();
    });

    test("signed-in Privacy page supports data export & guarded DELETE confirmation", async ({
        page,
    }) => {
        let deleteCalled = false;
        let exportFormatSeen = "";

        await page.route("**/api/auth/get-session*", async (route) => {
            await route.fulfill({
                json: {
                    user: {
                        id: "dpdp-user-1",
                        email: "user@billmint.in",
                        name: "DPDP Tester",
                        emailVerified: true,
                    },
                    session: { id: "sess-dpdp-1" },
                },
            });
        });

        await page.route("**/api/consent*", async (route) => {
            await route.fulfill({
                json: {
                    ok: true,
                    noticeVersion: "2026-12-26",
                    logs: [
                        {
                            id: "c1",
                            noticeVersion: "2026-12-26",
                            purpose: "account_auth",
                            action: "granted",
                            accepted: true,
                            source: "portal_check",
                            createdAt: "2026-12-26T10:00:00.000Z",
                        },
                    ],
                },
            });
        });

        await page.route("**/api/account/export*", async (route) => {
            const url = new URL(route.request().url());
            exportFormatSeen = url.searchParams.get("format") ?? "json";
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({ schemaVersion: "1.0", data: {} }),
            });
        });

        await page.route("**/api/account/delete", async (route) => {
            const body = route.request().postDataJSON();
            expect(body.confirmText).toBe("DELETE");
            expect(body.acknowledgePermanent).toBe(true);
            deleteCalled = true;
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    erasedAt: "2026-12-26T12:00:00.000Z",
                    counts: { cloud_invoices: 3 },
                },
            });
        });

        await page.route("**/api/auth/sign-out*", async (route) => {
            await route.fulfill({ status: 200, json: { success: true } });
        });

        await page.goto("/en/privacy");
        await expect(page.getByText(/Google Sign-In & Account Authentication/i)).toBeVisible();

        // Trigger export JSON
        await page.getByTestId("export-account-json").click();
        await expect.poll(() => exportFormatSeen).toBe("json");

        // Guarded hard-delete modal requires checkbox + typing DELETE
        await page.getByTestId("open-delete-account-dialog").click();
        const confirmBtn = page.getByTestId("confirm-delete-account-btn");
        await expect(confirmBtn).toBeDisabled();

        await page.getByTestId("delete-ack-checkbox").check();
        await expect(confirmBtn).toBeDisabled();

        await page.getByTestId("delete-confirm-input").fill("DELETE");
        await expect(confirmBtn).toBeEnabled();

        await confirmBtn.click();
        await expect.poll(() => deleteCalled).toBe(true);
        await expect(page.getByRole("status").filter({ hasText: /permanently erased/i }).first()).toBeVisible();
    });
});
