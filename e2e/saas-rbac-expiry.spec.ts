import { expect, test } from "@playwright/test";

test.describe("SaaS RBAC, Expiry Banners & Plan Isolation", () => {
    test("new SaaS APIs enforce 401 for unauthenticated requests", async ({
        request,
    }) => {
        const adminRes = await request.get("/api/admin/overview");
        expect(adminRes.status()).toBe(401);

        const settingsGet = await request.get("/api/workspace/settings");
        expect(settingsGet.status()).toBe(401);

        const settingsPut = await request.put("/api/workspace/settings", {
            data: {
                workspaceName: "Hacked",
                defaultCurrency: "INR",
                defaultDocumentType: "tax_invoice",
                defaultPaymentTerms: "Net 15",
                invoicePrefix: "INV",
                hidePricingFromUsers: true,
                allowUserExports: true,
                allowUserReminders: true,
                expiryBannerEnabled: true,
            },
        });
        expect(settingsPut.status()).toBe(401);

        const portalRes = await request.post("/api/auth/portal-check", {
            data: { portal: "admin" },
        });
        expect(portalRes.status()).toBe(401);
    });

    test("Zomato-style urgent red expiry banner shows Recharge Now ONLY to Admin, never to Team User", async ({
        page,
    }) => {
        // 1) Admin expiring in 2 days
        await page.route("**/api/auth/get-session*", async (route) => {
            await route.fulfill({
                json: {
                    user: {
                        id: "admin-exp-1",
                        email: "owner@billmint.in",
                        name: "Owner",
                        emailVerified: true,
                    },
                    session: { id: "sess-admin-1" },
                },
            });
        });

        await page.route("**/api/pro/entitlement*", async (route) => {
            await route.fulfill({
                json: {
                    ok: true,
                    authenticated: true,
                    user: {
                        id: "admin-exp-1",
                        email: "owner@billmint.in",
                        name: "Owner",
                    },
                    plan: "pro_monthly",
                    tier: "pro",
                    source: "db",
                    daysRemaining: 2,
                    isLifetime: false,
                    subscriptionState: "expiring_soon",
                    isReadOnlyGrace: false,
                    workspaceOwnerId: "admin-exp-1",
                    workspaceRole: "owner",
                    portalRole: "admin",
                    isTeamMember: false,
                    canManageBilling: true,
                    canManageSettings: true,
                },
            });
        });

        await page.goto("/en/invoices");
        const adminBanner = page.getByTestId("subscription-expiry-banner");
        await expect(adminBanner).toBeVisible();
        await expect(adminBanner).toContainText(/2 din ka mehmaan|2D LEFT/i);
        await expect(adminBanner.getByRole("link", { name: /Recharge Now/i })).toBeVisible();

        // Pro separation: Agency upsell buttons hidden on Pro tracker
        await expect(page.getByRole("button", { name: /Bulk Pack/i })).toHaveCount(0);
        await expect(page.getByRole("button", { name: /Brands/i })).toHaveCount(0);
        await expect(page.getByRole("button", { name: /^Team(\s*·\s*Agency)?$/i })).toHaveCount(0);
        await expect(page.getByRole("button", { name: /^Join Team$/i })).toBeVisible();

        // Navbar hides Pricing link for active paid Admin & shows Admin link
        const header = page.locator("header");
        await expect(header.getByRole("link", { name: /^Pricing$/i })).toHaveCount(0);
        await expect(header.getByRole("link", { name: /^Admin$/i })).toBeVisible();

        // 2) Switch to invited Team User expiring in 2 days
        await page.route("**/api/pro/entitlement*", async (route) => {
            await route.fulfill({
                json: {
                    ok: true,
                    authenticated: true,
                    user: {
                        id: "member-exp-1",
                        email: "staff@billmint.in",
                        name: "Staff",
                    },
                    plan: "pro_monthly",
                    tier: "pro",
                    source: "db",
                    daysRemaining: 2,
                    isLifetime: false,
                    subscriptionState: "expiring_soon",
                    isReadOnlyGrace: false,
                    workspaceOwnerId: "admin-exp-1",
                    workspaceRole: "editor",
                    portalRole: "user",
                    isTeamMember: true,
                    canManageBilling: false,
                    canManageSettings: false,
                },
            });
        });

        await page.reload();
        const userBanner = page.getByTestId("subscription-expiry-banner");
        await expect(userBanner).toBeVisible();
        await expect(userBanner).toContainText(/Admin/i);
        // Zero payment/recharge CTA for Team User
        await expect(userBanner.getByRole("link", { name: /Recharge Now/i })).toHaveCount(0);

        // Team User blocked from /pricing and /admin
        await page.goto("/en/pricing");
        await expect(page.getByTestId("pricing-blocked-user")).toBeVisible();
        await expect(page.getByText(/Billing Managed by Your Admin/i)).toBeVisible();

        await page.goto("/en/admin");
        await expect(page.getByTestId("admin-access-denied")).toBeVisible();
    });

    test("Login portal box verifies role server-side and blocks Admin escalation for Team Users", async ({
        page,
    }) => {
        await page.route("**/api/auth/get-session*", async (route) => {
            await route.fulfill({
                json: {
                    user: {
                        id: "member-login-1",
                        email: "staff@agency.in",
                        name: "Staff Member",
                        emailVerified: true,
                    },
                    session: { id: "sess-login-1" },
                },
            });
        });

        await page.route("**/api/pro/entitlement*", async (route) => {
            await route.fulfill({
                json: {
                    ok: true,
                    authenticated: true,
                    user: {
                        id: "member-login-1",
                        email: "staff@agency.in",
                        name: "Staff Member",
                    },
                    plan: "agency",
                    tier: "agency",
                    source: "db",
                    subscriptionState: "active",
                    portalRole: "user",
                    workspaceRole: "editor",
                    isTeamMember: true,
                    canManageBilling: false,
                    canManageSettings: false,
                },
            });
        });

        await page.route("**/api/auth/portal-check", async (route) => {
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    verified: false,
                    roleMismatch: true,
                    requestedPortal: "admin",
                    actualPortal: "user",
                    workspaceRole: "editor",
                    redirectTo: "/invoices",
                    message:
                        "This account is registered as a Team User (no Admin/Billing access). Redirecting you safely to your workspace.",
                },
            });
        });

        await page.goto("/en/login");
        await page.getByTestId("portal-select-admin").click();
        await page.getByRole("button", { name: /Enter Admin Portal/i }).click();
        await expect(page.locator("main").getByRole("alert")).toContainText(/Team User/i);
    });

    test("Paid Pro Admin sees Subscription card on /pricing and Pro-only Admin Console on /admin", async ({
        page,
    }) => {
        await page.route("**/api/auth/get-session*", async (route) => {
            await route.fulfill({
                json: {
                    user: {
                        id: "pro-admin-1",
                        email: "pro@freelancer.in",
                        name: "Pro Freelancer",
                        emailVerified: true,
                    },
                    session: { id: "sess-pro-1" },
                },
            });
        });

        await page.route("**/api/pro/entitlement*", async (route) => {
            await route.fulfill({
                json: {
                    ok: true,
                    authenticated: true,
                    user: {
                        id: "pro-admin-1",
                        email: "pro@freelancer.in",
                        name: "Pro Freelancer",
                    },
                    plan: "pro_yearly",
                    tier: "pro",
                    source: "db",
                    expiresAt: "2027-12-25T00:00:00.000Z",
                    daysRemaining: 364,
                    isLifetime: false,
                    subscriptionState: "active",
                    isReadOnlyGrace: false,
                    portalRole: "admin",
                    workspaceRole: "owner",
                    isTeamMember: false,
                    canManageBilling: true,
                    canManageSettings: true,
                    licenseKeyMasked: "BM-PRO-••••-1234",
                },
            });
        });

        await page.route("**/api/admin/overview", async (route) => {
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    admin: {
                        id: "pro-admin-1",
                        email: "pro@freelancer.in",
                        name: "Pro Freelancer",
                        portalRole: "admin",
                        workspaceRole: "owner",
                    },
                    subscription: {
                        plan: "pro_yearly",
                        tier: "pro",
                        licenseKeyMasked: "BM-PRO-••••-1234",
                        boundEmail: "pro@freelancer.in",
                        expiresAt: "2027-12-25T00:00:00.000Z",
                        gracePeriodEndsAt: null,
                        daysRemaining: 364,
                        graceDaysRemaining: null,
                        isLifetime: false,
                        subscriptionState: "active",
                        isReadOnlyGrace: false,
                    },
                    settings: {
                        workspaceName: "Pro Studio",
                        defaultCurrency: "INR",
                        defaultDocumentType: "tax_invoice",
                        defaultPaymentTerms: "Net 15",
                        invoicePrefix: "PRO",
                        hidePricingFromUsers: true,
                        allowUserExports: true,
                        allowUserReminders: true,
                        expiryBannerEnabled: true,
                    },
                    settingsPersisted: true,
                    orders: [],
                    auditLogs: [],
                    auditLogsUnavailable: false,
                    team: {
                        enabled: false,
                        maxSeats: 0,
                        activeCount: 0,
                        invitedCount: 0,
                        totalCount: 0,
                    },
                },
            });
        });

        // No red banner when 364 days remain
        await page.goto("/en/pricing");
        await expect(page.getByTestId("subscription-expiry-banner")).toHaveCount(0);
        await expect(page.getByRole("heading", { name: /Your Pro Subscription/i })).toBeVisible();
        await expect(page.getByText(/Free to invoice/i)).toHaveCount(0);

        // Pro Admin Console shows ONLY Pro features (no Agency Team/Brand modules)
        await page.goto("/en/admin");
        await expect(page.getByRole("heading", { name: /Pro Admin Console/i })).toBeVisible();
        await expect(page.getByText(/Multi-Brand Profiles/i)).toHaveCount(0);
        await expect(page.getByText(/Team Seats & RBAC/i)).toHaveCount(0);
    });
});
