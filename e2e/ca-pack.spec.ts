import { expect, test } from "@playwright/test";

test.describe("Monthly CA Zip Pack (Pro-only paywall)", () => {
    test("API blocks unauthenticated / Free tier requests with 403", async ({
        request,
    }) => {
        const res = await request.post("/api/pro/ca-pack", {
            data: { periodLabel: "2026-12", invoices: [] },
        });
        expect(res.status()).toBe(403);
        const body = await res.json();
        expect(body.requiredTier).toBe("pro");
    });

    test("Free user sees live CA Pack preview locked behind Pro upsell in /en/invoices modal", async ({
        page,
    }) => {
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
            page.getByRole("heading", { name: /Monthly CA Zip Pack/i })
        ).toBeVisible();
        await expect(page.getByText("gst-summary.csv")).toBeVisible();
        await expect(
            page.getByRole("button", { name: /Unlock CA Pack — ₹1,499\/yr/i })
        ).toBeVisible();
        await expect(
            page.getByRole("button", { name: /Download CA Zip Pack/i })
        ).toHaveCount(0);
    });
});
