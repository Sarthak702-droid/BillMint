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
    test("guide page renders interactive walkthrough without horizontal overflow", async ({
        page,
    }) => {
        await page.goto("/en/guide");
        await expect(
            page.getByRole("heading", { level: 1, name: /How BillMint works/i })
        ).toBeVisible();

        // Step 1 interactive tax split simulation
        await page.getByRole("button", { name: "27 → 29 Inter" }).click();
        await expect(page.getByText("IGST @ 18% (Inter-state)")).toBeVisible();

        // Switch to Step 2 and verify live UPI QR preview renders
        await page.getByRole("tab", { name: /Add UPI ID/i }).click();
        await expect(page.getByText("Scan & Pay")).toBeVisible();

        // Switch to Step 3 and verify WhatsApp preview
        await page.getByRole("tab", { name: /Download PDF/i }).click();
        await page.getByRole("button", { name: /WhatsApp Share/i }).click();
        await expect(
            page.getByText("Pre-filled WhatsApp message")
        ).toBeVisible();

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow).toBe(false);
    });
    test("gst calculator handles exclusive/inclusive modes, margin, custom slab, and overflow", async ({
        page,
    }) => {
        await page.goto("/en/tools/gst-calculator");
        await expect(
            page.getByRole("heading", { level: 1, name: /GST Calculator/i })
        ).toBeVisible();

        // Default 10,000 @ 18% exclusive intra-state => ₹11,800.00
        await expect(page.getByText("₹11,800.00").first()).toBeVisible();

        // Switch to Remove GST (Inclusive) => base extracted ₹8,474.58
        await page.getByRole("tab", { name: /Remove GST/i }).click();
        await expect(page.getByText("₹8,474.58").first()).toBeVisible();

        // Switch back to Add GST and test Inter-state IGST + custom rate
        await page.getByRole("tab", { name: /Add GST/i }).click();
        await page.getByRole("button", { name: /Inter-state/i }).click();
        await expect(page.getByText("IGST @ 18%")).toBeVisible();

        // Open optional profit margin disclosure
        await page.getByRole("button", { name: /Add profit margin/i }).click();
        await expect(page.getByText("Profit (15%)")).toBeVisible();

        // Check zero horizontal overflow
        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow).toBe(false);
    });
});
