import { expect, test } from "@playwright/test";

const SAMPLE_PRO_ENTITLEMENT = {
    ok: true,
    authenticated: true,
    user: {
        id: "user-link-pro",
        email: "founder@kalingatech.in",
        name: "Kalinga Tech",
        emailVerified: true,
    },
    plan: "pro_yearly",
    tier: "pro",
    capabilities: {
        remove_watermark: true,
        payment_tracker: true,
        ca_pack: true,
        live_payment_links: true,
        cloud_sync: true,
        recurring_invoices: true,
        auto_reminders: true,
        multi_brand: false,
        team_seats: false,
        bulk_ca_pack: false,
        priority_reminders: false,
    },
    licenseKeyMasked: "BM-PRO-••••-9876",
    boundEmail: "founder@kalingatech.in",
    source: "db",
};

test.describe("1-Click Live Payment Links & View Tracking", () => {
    test("free user sees Pro upgrade hook when clicking Live Link", async ({
        page,
        isMobile,
    }) => {
        test.skip(isMobile, "Desktop toolbar check; mobile uses More menu");

        await page.goto("/en");
        const btn = page.getByTestId("builder-live-link-btn");
        await expect(btn).toBeVisible();
        await btn.click();

        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText(/1-Click Live Payment Link/i);
        await expect(dialog).toContainText(/Viewed 2m ago/i);
        const unlockBtn = dialog.getByRole("button", {
            name: /Unlock Live Payment Links with Pro/i,
        });
        await expect(unlockBtn).toBeVisible();
        await unlockBtn.click();
        await expect(page.getByRole("dialog")).toContainText(/BillMint Pro/i);
    });

    test("pro user creates live link and sees view & UPI tap telemetry", async ({
        page,
        isMobile,
    }) => {
        test.skip(isMobile, "Desktop toolbar check");

        const twoMinAgo = new Date(Date.now() - 2 * 60_000).toISOString();
        const oneMinAgo = new Date(Date.now() - 60_000).toISOString();

        await page.route("**/api/pro/entitlement*", async (route) => {
            await route.fulfill({ json: SAMPLE_PRO_ENTITLEMENT });
        });

        await page.route("**/api/pro/payment-links", async (route) => {
            if (route.request().method() === "POST") {
                await route.fulfill({
                    status: 201,
                    json: {
                        ok: true,
                        created: true,
                        link: {
                            slug: "k9x2P4mQ1z",
                            liveUrl: "http://127.0.0.1:3000/i/k9x2P4mQ1z",
                            invoiceNumber: "INV-001",
                            paymentStatus: "unpaid",
                            paidAmount: 0,
                            totalAmount: 25000,
                            currency: "INR",
                            upiId: "kalinga@okaxis",
                            dueDate: "2026-12-30",
                            hideBranding: true,
                            isActive: true,
                            viewCount: 3,
                            uniqueViewerCount: 2,
                            upiClickCount: 1,
                            firstViewedAt: twoMinAgo,
                            lastViewedAt: twoMinAgo,
                            lastUpiClickAt: oneMinAgo,
                            createdAt: twoMinAgo,
                            updatedAt: oneMinAgo,
                        },
                    },
                });
                return;
            }
            await route.fulfill({ json: { ok: true, links: [] } });
        });

        await page.goto("/en");
        await page.getByTestId("builder-live-link-btn").click();

        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expect(dialog.getByTestId("live-link-url-input")).toHaveValue(
            /\/i\/k9x2P4mQ1z$/
        );
        await expect(dialog.getByTestId("live-link-viewed-badge")).toContainText(
            /Viewed 2m ago/i
        );
        await expect(dialog.getByTestId("live-link-upi-badge")).toContainText(
            /UPI tapped 1m ago/i
        );
        await expect(
            dialog.getByRole("button", { name: /Send on WhatsApp/i })
        ).toBeVisible();
    });

    test("public /i/[slug] returns graceful unavailable state & noindex for missing slugs", async ({
        page,
    }) => {
        await page.goto("/i/noSuch1234");
        await expect(page.getByText(/Invoice link unavailable/i)).toBeVisible();
        const robotsMeta = await page
            .locator('meta[name="robots"]')
            .getAttribute("content");
        expect(robotsMeta || "").toMatch(/noindex/i);
    });

    test("public /api/i/[slug] rejects malformed slugs safely", async ({
        request,
    }) => {
        const getRes = await request.get("/api/i/bad!");
        expect(getRes.status()).toBe(404);

        const postRes = await request.post("/api/i/bad!", {
            data: { eventType: "view" },
        });
        expect(postRes.status()).toBe(404);
    });

    test("free invoice Trojan Horse footer preserves watermark contract with UTM CTA", async ({
        page,
        isMobile,
    }) => {
        await page.goto("/en");
        if (isMobile) {
            await page.getByRole("button", { name: /^Preview$/i }).click();
        }
        const footer = page
            .locator(".invoice-live-preview")
            .first()
            .locator('[data-watermark="footer"]');
        await expect(footer).toBeVisible();
        await expect(footer).toContainText(/GST \+ UPI Invoice made in 15s/i);
        await expect(footer).toContainText(/Free Plan/i);
        const linkHref = await footer.locator("a").getAttribute("href");
        expect(linkHref).toContain("utm_source=invoice_footer");
    });

    test("print media preserves invoice template header while hiding site header", async ({
        page,
        isMobile,
    }) => {
        test.skip(isMobile, "Desktop live preview check");
        await page.goto("/en");
        await page.emulateMedia({ media: "print" });
        const previewHeader = page
            .locator(".invoice-live-preview header")
            .first();
        await expect(previewHeader).toBeVisible();
        const display = await previewHeader.evaluate(
            (el) => getComputedStyle(el).display
        );
        expect(display).not.toBe("none");
    });

    test("robots.txt lets crawlers read page-level noindex on /i/", async ({ request }) => {
        const res = await request.get("/robots.txt");
        expect(res.status()).toBe(200);
        const body = await res.text();
        expect(body).toContain("Disallow: /api/");
        expect(body).not.toContain("Disallow: /i/");
    });
});
