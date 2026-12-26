import { expect, test } from "@playwright/test";

test.describe("Plan Tier Enforcement & License Binding (Step 3)", () => {
    test("entitlement and verify APIs enforce free tier and reject invalid/unrecognized keys", async ({
        request,
    }) => {
        const entitlementRes = await request.get("/api/pro/entitlement");
        expect(entitlementRes.ok()).toBeTruthy();
        const entitlement = await entitlementRes.json();
        expect(entitlement.ok).toBe(true);
        expect(entitlement.authenticated).toBe(false);
        expect(entitlement.plan).toBe("free");
        expect(entitlement.tier).toBe("free");
        expect(entitlement.capabilities).toMatchObject({
            remove_watermark: false,
            ca_pack: false,
            cloud_sync: false,
            recurring_invoices: false,
            auto_reminders: false,
            multi_brand: false,
            team_seats: false,
            bulk_ca_pack: false,
            priority_reminders: false,
        });

        const badFormatRes = await request.post("/api/pro/verify", {
            data: { licenseKey: "NOT-A-KEY" },
        });
        expect(badFormatRes.status()).toBe(400);

        const unknownProRes = await request.post("/api/pro/verify", {
            data: { licenseKey: "BM-PRO-0000-0000" },
        });
        expect(unknownProRes.ok()).toBeTruthy();
        const unknownPro = await unknownProRes.json();
        expect(unknownPro.valid).toBe(false);
        expect(unknownPro.tier).toBe("free");

        const unknownAgencyRes = await request.post("/api/pro/verify", {
            data: { licenseKey: "BM-AGY-0000-0000" },
        });
        expect(unknownAgencyRes.ok()).toBeTruthy();
        const unknownAgency = await unknownAgencyRes.json();
        expect(unknownAgency.valid).toBe(false);
        expect(unknownAgency.tier).toBe("free");
    });

    test("validates Pro & Agency keys against server, surfaces 403 account conflict, and updates tier badges without overflow", async ({
        page,
    }) => {
        let signedIn = true;
        let activeServerTier: "free" | "pro" | "agency" = "free";
        let activeServerPlan: "free" | "founding_lifetime" | "agency" = "free";
        let activeMaskedKey: string | null = null;

        await page.route("**/api/auth/get-session*", async (route) => {
            await route.fulfill({
                json: signedIn
                    ? {
                          user: {
                              id: "user-step3-test",
                              email: "founder@studio.in",
                              name: "Studio Founder",
                              emailVerified: true,
                          },
                          session: { id: "sess-step3-test" },
                      }
                    : null,
            });
        });

        await page.route("**/api/auth/sign-out*", async (route) => {
            signedIn = false;
            await route.fulfill({ json: { success: true } });
        });

        await page.route("**/api/pro/entitlement*", async (route) => {
            const effectiveTier = signedIn ? activeServerTier : "free";
            const effectivePlan = signedIn ? activeServerPlan : "free";
            await route.fulfill({
                json: {
                    ok: true,
                    authenticated: signedIn,
                    user: signedIn
                        ? {
                              id: "user-step3-test",
                              email: "founder@studio.in",
                              name: "Studio Founder",
                              emailVerified: true,
                          }
                        : null,
                    plan: effectivePlan,
                    tier: effectiveTier,
                    capabilities: {
                        remove_watermark: effectiveTier !== "free",
                        payment_tracker: true,
                        ca_pack: effectiveTier !== "free",
                        cloud_sync: effectiveTier !== "free",
                        recurring_invoices: effectiveTier !== "free",
                        auto_reminders: effectiveTier !== "free",
                        multi_brand: effectiveTier === "agency",
                        team_seats: effectiveTier === "agency",
                        bulk_ca_pack: effectiveTier === "agency",
                        priority_reminders: effectiveTier === "agency",
                    },
                    licenseKeyMasked: signedIn ? activeMaskedKey : null,
                    boundEmail:
                        effectiveTier === "free" ? null : "founder@studio.in",
                    source: effectiveTier === "free" ? "none" : "db",
                },
            });
        });

        await page.route("**/api/pro/verify", async (route) => {
            const body = route.request().postDataJSON() as {
                licenseKey?: string;
            };
            const key = (body.licenseKey ?? "").trim().toUpperCase();

            if (key === "BM-PRO-CONFLICT" || key === "BM-PRO-9999-9999") {
                await route.fulfill({
                    status: 403,
                    json: {
                        ok: false,
                        valid: false,
                        error: "This license key is already linked to a different BillMint account.",
                    },
                });
                return;
            }

            if (key === "BM-PRO-ABCD-1234") {
                activeServerTier = "pro";
                activeServerPlan = "founding_lifetime";
                activeMaskedKey = "BM-PRO-••••-1234";
                await route.fulfill({
                    status: 200,
                    json: {
                        ok: true,
                        valid: true,
                        plan: "founding_lifetime",
                        tier: "pro",
                        boundToUser: true,
                        boundEmail: "founder@studio.in",
                        licenseKeyMasked: activeMaskedKey,
                        source: "db",
                    },
                });
                return;
            }

            if (key === "BM-AGY-WXYZ-5678") {
                activeServerTier = "agency";
                activeServerPlan = "agency";
                activeMaskedKey = "BM-AGY-••••-5678";
                await route.fulfill({
                    status: 200,
                    json: {
                        ok: true,
                        valid: true,
                        plan: "agency",
                        tier: "agency",
                        boundToUser: true,
                        boundEmail: "founder@studio.in",
                        licenseKeyMasked: activeMaskedKey,
                        source: "db",
                    },
                });
                return;
            }

            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    valid: false,
                    plan: "free",
                    tier: "free",
                    error: "License key not recognized, revoked, or expired.",
                },
            });
        });

        await page.goto("/en/pricing");
        await page.getByRole("button", { name: /Have a Key\?/i }).click();

        // 1. Account conflict (403) must fail cleanly without activating
        await page.getByLabel("License key").fill("BM-PRO-9999-9999");
        await page.getByRole("button", { name: /Activate Key/i }).click();
        await expect(
            page.getByText(/already linked to a different BillMint account/i)
        ).toBeVisible();

        // 2. Activate Pro key
        await page.getByLabel("License key").fill("BM-PRO-ABCD-1234");
        await page.getByRole("button", { name: /Activate Key/i }).click();
        await expect(
            page.getByText(/Pro Active \(Founding Lifetime\)/i)
        ).toBeVisible();
        await expect(
            page.getByText("Linked to founder@studio.in").first()
        ).toBeVisible();

        // 3. Upgrade to Agency key
        await page.getByLabel("License key").fill("BM-AGY-WXYZ-5678");
        await page.getByRole("button", { name: /Activate Key/i }).click();
        await expect(
            page.getByText(/Agency Active \(Agency \/ Studio\)/i)
        ).toBeVisible();

        // Close modal and verify Current Plan badge on Pricing page
        await page.keyboard.press("Escape");
        await expect(page.getByText("Current Plan").first()).toBeVisible();
        await expect(
            page.getByText("Agency Active").first()
        ).toBeVisible();

        const pricingOverflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(pricingOverflow).toBe(false);

        // 4. Verify Invoice Tracker picks up Agency Active tier
        await page.goto("/en/invoices");
        await expect(
            page.getByText("Agency Active").first()
        ).toBeVisible();

        const trackerOverflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(trackerOverflow).toBe(false);

        // 5. Clear local key on this device: immediately re-syncs account-bound entitlement from server (never falsely drops to Free)
        await page.goto("/en/pricing");
        await page.getByRole("button", { name: /Manage License/i }).click();
        await expect(
            page.getByText(/Agency Active \(Agency \/ Studio\)/i)
        ).toBeVisible();
        await expect(page.getByText("BM-AGY-WXYZ-5678")).toBeVisible();
        await page.getByRole("button", { name: "Clear Key", exact: true }).click();
        await expect(page.getByText("BM-AGY-WXYZ-5678")).not.toBeVisible();
        await expect(page.getByText("BM-AGY-••••-5678").first()).toBeVisible();
        await expect(
            page.getByText(/account-bound subscription is still active/i).first()
        ).toBeVisible();
        await page.keyboard.press("Escape");

        // Reload while still signed in keeps the account-bound Agency entitlement active
        await page.reload();
        await expect(
            page.getByRole("button", { name: /Manage License/i })
        ).toBeVisible();

        // Sign out drops account-bound entitlement back to Free across reload
        await page.getByRole("button", { name: /Manage License/i }).click();
        await page.getByRole("button", { name: /Sign out/i }).click();
        await page.keyboard.press("Escape");
        await expect(page.getByText("Current Plan")).toHaveCount(0);
        await page.reload();
        await expect(page.getByText("Current Plan")).toHaveCount(0);
    });
});
