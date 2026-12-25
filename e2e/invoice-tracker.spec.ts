import { expect, test } from "@playwright/test";

test.describe("Invoice Tracker (Paid / Unpaid / Overdue)", () => {
    test("tracks Paid, Partial, and Unpaid transitions on /en/invoices without overflow", async ({
        page,
    }) => {
        // Fill client name on Step 1 and line item on Step 3
        await page.goto("/en");
        await page.locator('input[name="receiver.name"]').fill("Apex Retail India LLP");

        // Jump to Step 3 (Line Items) via wizard step progress
        await page.locator('nav[aria-label="Invoice form steps"] ol li button').nth(2).click();
        await page.getByPlaceholder("Item name").fill("Consulting");
        await page.getByLabel("Quantity:").fill("1");
        await page.getByLabel("Rate:").fill("100000");

        // Wait for total calculation to settle
        await expect(page.getByText("₹1,00,000.00").first()).toBeVisible();

        // Navigate via client-side link to /en/invoices
        await page.locator('header a[href$="/invoices"]:visible').first().click();
        await expect(
            page.getByRole("heading", { name: "Invoice Tracker" })
        ).toBeVisible();

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow).toBe(false);

        await page
            .getByRole("button", { name: /Save Current Draft/i })
            .first()
            .click();

        await expect(
            page.getByRole("button", { name: /Mark Paid/i }).first()
        ).toBeVisible();
        await expect(
            page.getByText("Apex Retail India LLP").filter({ visible: true }).first()
        ).toBeVisible();

        // Mark as Paid
        await page.getByRole("button", { name: /Mark Paid/i }).first().click();
        await page.getByRole("button", { name: /^Paid \d+$/i }).click();
        await expect(
            page.getByText("Apex Retail India LLP").filter({ visible: true }).first()
        ).toBeVisible();

        // Record Partial payment
        await page.getByRole("button", { name: /Partial/i }).last().click();
        await page.getByPlaceholder("Amount received").fill("50000");
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await page.getByRole("button", { name: /^Partial \d+$/i }).click();
        await expect(
            page.getByText("Apex Retail India LLP").filter({ visible: true }).first()
        ).toBeVisible();

        // Mark back to Paid, then toggle back to Unpaid and verify Unpaid filter
        await page.getByRole("button", { name: /Mark Paid/i }).first().click();
        await page.getByRole("button", { name: /^Paid \d+$/i }).click();
        await page
            .getByRole("button", { name: /^(Mark )?Unpaid$/i })
            .first()
            .click();
        await page.getByRole("button", { name: /^Unpaid \d+$/i }).click();
        await expect(
            page.getByText("Apex Retail India LLP").filter({ visible: true }).first()
        ).toBeVisible();
        await expect(
            page.getByRole("button", { name: /Mark Paid/i }).first()
        ).toBeVisible();
    });
});
