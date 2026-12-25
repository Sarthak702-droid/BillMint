import { expect, Page, test } from "@playwright/test";

async function openPreviewIfMobile(page: Page) {
    const previewBtn = page.getByRole("button", { name: /^Preview$/i });
    if (await previewBtn.isVisible().catch(() => false)) {
        await previewBtn.click();
    }
}

async function closePreviewIfMobile(page: Page) {
    const closeBtn = page.getByRole("button", { name: /^Close$/i });
    if (await closeBtn.isVisible().catch(() => false)) {
        await closeBtn.click();
    }
}

test.describe("UPI QR Generator to Invoice Builder embed flow", () => {
    test("embeds generated UPI QR into a blank invoice, activates QR immediately, and persists across reload", async ({
        page,
    }) => {
        await page.goto("/en/tools/upi-qr-generator");
        await expect(
            page.getByRole("heading", { level: 1, name: /UPI QR Code Generator/i })
        ).toBeVisible();

        await page.getByLabel("UPI ID *").fill("myshop@okaxis");
        await page.getByLabel("Payee Name").fill("My Shop Studio");
        await page.getByLabel(/Amount in/i).fill("1500");
        await page.getByLabel(/Note/i).fill("Logo design");

        const embedLink = page.getByRole("link", {
            name: /Embed QR in GST Invoice/i,
        });
        await expect(embedLink).toBeVisible();
        await embedLink.click();

        // Lands on payment step and strips one-shot UPI embed params from URL
        await expect(page).toHaveURL(/\/en\?step=payment$/);

        // Payment step inputs are populated
        await expect(page.getByPlaceholder("name@okaxis")).toHaveValue(
            "myshop@okaxis"
        );
        await expect(page.getByLabel(/UPI Payee Name/i)).toHaveValue(
            "My Shop Studio"
        );

        // Truthful active QR badge
        await expect(page.getByText("UPI QR active on invoice")).toBeVisible();

        // Live invoice preview renders scannable QR SVG and ₹1,500.00
        await openPreviewIfMobile(page);
        const preview = page.locator(".invoice-live-preview");
        const qrBlock = preview.locator(
            '[data-edit-field="details.paymentInformation.upiId"]'
        );
        await expect(qrBlock).toBeVisible();
        await expect(qrBlock.getByText("Scan & Pay via UPI")).toBeVisible();
        await expect(qrBlock.locator('svg[role="img"]')).toBeVisible();
        await expect(qrBlock.getByText("₹1,500.00").first()).toBeVisible();
        await closePreviewIfMobile(page);

        // Reload and confirm the embedded QR persisted via draft autosave
        await page.waitForTimeout(1200);
        await page.reload();
        await expect(page.getByPlaceholder("name@okaxis")).toHaveValue(
            "myshop@okaxis"
        );
        await openPreviewIfMobile(page);
        await expect(
            page.locator(
                '.invoice-live-preview [data-edit-field="details.paymentInformation.upiId"] svg[role="img"]'
            )
        ).toBeVisible();
    });

    test("preserves existing invoice line items when embedding a new UPI QR", async ({
        page,
    }) => {
        // Start on invoice builder and populate a real line item worth ₹5,000
        await page.goto("/en?step=items");
        await page
            .getByPlaceholder("Item name")
            .first()
            .fill("Website Retainer");
        await page.getByPlaceholder("Quantity").first().fill("1");
        await page.getByPlaceholder("Rate").first().fill("5000");

        // Wait for autosave debounce
        await page.waitForTimeout(1200);

        // Navigate to UPI QR generator and embed a different UPI ID + amount
        await page.goto("/en/tools/upi-qr-generator");
        await page.getByLabel("UPI ID *").fill("agency@okhdfcbank");
        await page.getByLabel("Payee Name").fill("Agency Billing");
        await page.getByLabel(/Amount in/i).fill("999");

        await page
            .getByRole("link", { name: /Embed QR in GST Invoice/i })
            .click();

        await expect(page).toHaveURL(/\/en\?step=payment$/);
        await expect(page.getByPlaceholder("name@okaxis")).toHaveValue(
            "agency@okhdfcbank"
        );
        await expect(page.getByLabel(/UPI Payee Name/i)).toHaveValue(
            "Agency Billing"
        );

        // QR uses existing invoice total (₹5,000.00), NOT the generator's ₹999
        await openPreviewIfMobile(page);
        const qrBlock = page.locator(
            '.invoice-live-preview [data-edit-field="details.paymentInformation.upiId"]'
        );
        await expect(qrBlock).toBeVisible();
        await expect(qrBlock.locator('svg[role="img"]')).toBeVisible();
        await expect(qrBlock.getByText("₹5,000.00").first()).toBeVisible();
        await expect(page.locator(".invoice-live-preview")).toContainText(
            "Website Retainer"
        );
        await expect(page.locator(".invoice-live-preview")).toContainText(
            "agency@okhdfcbank"
        );
    });

    test("disables embed button for invalid UPI ID and shows truthful status on blank invoice", async ({
        page,
    }) => {
        await page.goto("/en/tools/upi-qr-generator");
        await page.getByLabel("UPI ID *").fill("not-a-upi");

        await expect(
            page.getByRole("button", { name: /Embed QR in GST Invoice/i })
        ).toBeDisabled();

        // Direct visit to payment step with valid UPI ID on a blank invoice
        await page.goto("/en?step=payment");
        await page.getByPlaceholder("name@okaxis").fill("blank@okaxis");

        await expect(
            page.getByText("Add item amount (> ₹0) to show QR")
        ).toBeVisible();
        await expect(
            page.getByText("UPI QR active on invoice")
        ).toHaveCount(0);
    });
});
