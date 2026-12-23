import { expect, test } from "@playwright/test";

test.describe("BillMint smoke tests", () => {
    test("homepage renders BillMint builder, logo, and trust copy", async ({ page }) => {
        await page.goto("/en");
        await expect(page).toHaveTitle(/BillMint/i);
        await expect(page.getByText("BillMint").first()).toBeVisible();
        await expect(
            page.getByRole("heading", { name: /Bill in 30 seconds/i })
        ).toBeVisible();
        await expect(
            page.getByRole("button", { name: "Tax Invoice (GST)" })
        ).toBeVisible();
        await expect(
            page.getByRole("button", { name: "Bill of Supply (Non-GST)" })
        ).toBeVisible();
    });

    test("toggling between Tax Invoice (GST) and Bill of Supply (Non-GST) updates form", async ({
        page,
    }) => {
        await page.goto("/en");
        const billOfSupplyBtn = page.getByRole("button", {
            name: "Bill of Supply (Non-GST)",
        });
        await billOfSupplyBtn.click();
        await expect(billOfSupplyBtn).toHaveAttribute("aria-pressed", "true");

        const taxInvoiceBtn = page.getByRole("button", {
            name: "Tax Invoice (GST)",
        });
        await taxInvoiceBtn.click();
        await expect(taxInvoiceBtn).toHaveAttribute("aria-pressed", "true");
    });

    test("pricing, guide, and free mini-tools pages load cleanly", async ({ page }) => {
        const routes = [
            { path: "/en/pricing", heading: /Pricing|Simple, honest pricing/i },
            { path: "/en/guide", heading: /How BillMint works|guide/i },
            { path: "/en/tools", heading: /Free.*Tools|BillMint/i },
            { path: "/en/tools/gst-calculator", heading: /GST Calculator/i },
            { path: "/en/tools/sac-code-finder", heading: /SAC.*Finder|HSN/i },
            { path: "/en/tools/upi-qr-generator", heading: /UPI QR/i },
        ];

        for (const route of routes) {
            const res = await page.goto(route.path);
            expect(res?.status(), `${route.path} HTTP status`).toBe(200);
            await expect(page.getByRole("heading").first()).toBeVisible();
        }
    });

    test("sitemap, robots and manifest are served with BillMint branding", async ({
        request,
    }) => {
        const robots = await request.get("/robots.txt");
        expect(robots.ok()).toBeTruthy();

        const sitemap = await request.get("/sitemap.xml");
        expect(sitemap.ok()).toBeTruthy();
        expect(await sitemap.text()).toContain("/en");

        const manifest = await request.get("/manifest.webmanifest");
        expect(manifest.ok()).toBeTruthy();
        const json = await manifest.json();
        expect(json.short_name).toBe("BillMint");
    });

    test("waitlist API rejects invalid payloads with 400", async ({ request }) => {
        const res = await request.post("/api/waitlist", {
            data: { email: "not-an-email" },
        });
        expect(res.status()).toBe(400);
    });

    test("page renders without horizontal overflow", async ({ page }) => {
        await page.goto("/en");
        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow).toBe(false);
    });
});
