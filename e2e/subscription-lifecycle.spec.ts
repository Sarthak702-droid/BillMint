import { expect, test } from "@playwright/test";

test.describe("Subscription Lifecycle (Subscribe → Active → Cancel → Resume → Immediate Cancel → Re-subscribe)", () => {
    test("cancel and resume APIs reject unauthenticated requests with 401", async ({
        request,
    }) => {
        const cancelRes = await request.post("/api/payments/cancel", {
            data: { mode: "period_end" },
        });
        expect(cancelRes.status()).toBe(401);

        const resumeRes = await request.post("/api/payments/resume");
        expect(resumeRes.status()).toBe(401);
    });

    test("full subscribe, period-end cancel, resume from banner, immediate cancel, and re-subscribe flow", async ({
        page,
    }) => {
        const expiresIso = "2027-01-25T00:00:00.000Z";
        let orderCounter = 0;
        let state: {
            plan: "free" | "pro_monthly" | "pro_yearly";
            tier: "free" | "pro";
            source: "none" | "db";
            subscriptionState: "free" | "active";
            cancelAtPeriodEnd: boolean;
            cancelledAt: string | null;
            expiresAt: string | null;
            daysRemaining: number | null;
            licenseKeyMasked: string | null;
        } = {
            plan: "free",
            tier: "free",
            source: "none",
            subscriptionState: "free",
            cancelAtPeriodEnd: false,
            cancelledAt: null,
            expiresAt: null,
            daysRemaining: null,
            licenseKeyMasked: null,
        };

        const seenRequests: Array<{ url: string; body?: unknown }> = [];

        await page.addInitScript(() => {
            // Mock Razorpay Checkout SDK so the real ProModal checkout handler runs end-to-end.
            (window as unknown as { Razorpay: unknown }).Razorpay = class MockRazorpay {
                private opts: {
                    order_id: string;
                    handler: (resp: {
                        razorpay_order_id: string;
                        razorpay_payment_id: string;
                        razorpay_signature: string;
                    }) => void;
                };
                constructor(opts: {
                    order_id: string;
                    handler: (resp: {
                        razorpay_order_id: string;
                        razorpay_payment_id: string;
                        razorpay_signature: string;
                    }) => void;
                }) {
                    this.opts = opts;
                }
                on() {}
                open() {
                    setTimeout(() => {
                        this.opts.handler({
                            razorpay_order_id: this.opts.order_id,
                            razorpay_payment_id: `pay_mock_${this.opts.order_id}`,
                            razorpay_signature: "sig_mock_valid_1234567890",
                        });
                    }, 50);
                }
            };
        });

        await page.route("**/api/auth/get-session*", async (route) => {
            await route.fulfill({
                json: {
                    user: {
                        id: "owner-life-1",
                        email: "owner@lifecycle.in",
                        name: "Lifecycle Owner",
                        emailVerified: true,
                    },
                    session: { id: "sess-life-1" },
                },
            });
        });

        await page.route("**/api/pro/entitlement*", async (route) => {
            await route.fulfill({
                json: {
                    ok: true,
                    authenticated: true,
                    user: {
                        id: "owner-life-1",
                        email: "owner@lifecycle.in",
                        name: "Lifecycle Owner",
                    },
                    plan: state.plan,
                    tier: state.tier,
                    source: state.source,
                    boundEmail: state.tier === "pro" ? "owner@lifecycle.in" : null,
                    licenseKeyMasked: state.licenseKeyMasked,
                    expiresAt: state.expiresAt,
                    daysRemaining: state.daysRemaining,
                    isLifetime: false,
                    subscriptionState: state.subscriptionState,
                    isReadOnlyGrace: false,
                    cancelAtPeriodEnd: state.cancelAtPeriodEnd,
                    cancelledAt: state.cancelledAt,
                    workspaceOwnerId: "owner-life-1",
                    workspaceRole: "owner",
                    portalRole: "admin",
                    isTeamMember: false,
                    canManageBilling: true,
                    canManageSettings: true,
                },
            });
        });

        await page.route("**/api/payments/orders*", async (route) => {
            await route.fulfill({
                json: { ok: true, orders: [] },
            });
        });

        await page.route("**/api/payments/create-subscription", async (route) => {
            await route.fulfill({
                status: 501,
                json: {
                    ok: false,
                    code: "subscriptions_not_configured",
                    error: "Recurring subscriptions are not configured.",
                },
            });
        });
        await page.route("**/api/payments/create-order", async (route) => {
            orderCounter += 1;
            const body = route.request().postDataJSON() as { plan: "pro_yearly" | "pro_monthly"; billingCycle: string };
            seenRequests.push({ url: "create-order", body });
            await route.fulfill({
                status: 201,
                json: {
                    ok: true,
                    replayed: false,
                    order: {
                        id: `ord_life_${orderCounter}`,
                        razorpayOrderId: `order_rzp_life_${orderCounter}`,
                        razorpayPaymentId: null,
                        plan: body.plan,
                        billingCycle: body.billingCycle,
                        amountPaise: body.plan === "pro_monthly" ? 19900 : 149900,
                        currency: "INR",
                        status: "created",
                        licenseKeyMasked: null,
                        createdAt: new Date().toISOString(),
                    },
                    checkout: {
                        keyId: "rzp_test_mock",
                        mode: "test",
                        amountPaise: body.plan === "pro_monthly" ? 19900 : 149900,
                        currency: "INR",
                        razorpayOrderId: `order_rzp_life_${orderCounter}`,
                        planLabel: "BillMint Pro Yearly",
                        description: "Annual subscription",
                        prefill: {
                            name: "Lifecycle Owner",
                            email: "owner@lifecycle.in",
                        },
                    },
                },
            });
        });

        await page.route("**/api/payments/verify", async (route) => {
            const payload = route.request().postDataJSON() as {
                razorpay_order_id: string;
                razorpay_payment_id: string;
            };
            seenRequests.push({ url: "verify", body: payload });
            state = {
                plan: "pro_yearly",
                tier: "pro",
                source: "db",
                subscriptionState: "active",
                cancelAtPeriodEnd: false,
                cancelledAt: null,
                expiresAt: expiresIso,
                daysRemaining: 30,
                licenseKeyMasked: `BM-PRO-••••-999${orderCounter}`,
            };
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    status: "paid",
                    plan: state.plan,
                    tier: state.tier,
                    licenseKeyMasked: state.licenseKeyMasked,
                    expiresAt: state.expiresAt,
                    boundEmail: "owner@lifecycle.in",
                    razorpayOrderId: payload.razorpay_order_id,
                    razorpayPaymentId: payload.razorpay_payment_id,
                },
            });
        });

        await page.route("**/api/payments/cancel", async (route) => {
            const body = route.request().postDataJSON() as { mode: "period_end" | "immediate"; reason?: string };
            seenRequests.push({ url: "cancel", body });
            if (body.mode === "period_end") {
                state = {
                    ...state,
                    cancelAtPeriodEnd: true,
                    cancelledAt: new Date().toISOString(),
                };
            } else {
                state = {
                    plan: "free",
                    tier: "free",
                    source: "none",
                    subscriptionState: "free",
                    cancelAtPeriodEnd: false,
                    cancelledAt: null,
                    expiresAt: null,
                    daysRemaining: null,
                    licenseKeyMasked: null,
                };
            }
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    alreadyCancelled: false,
                    mode: body.mode,
                    plan: "pro_yearly",
                    tier: "pro",
                    affectedCount: 1,
                    expiresAt: body.mode === "period_end" ? expiresIso : null,
                    cancelAtPeriodEnd: body.mode === "period_end",
                    cancelledAt: new Date().toISOString(),
                },
            });
        });

        await page.route("**/api/payments/resume", async (route) => {
            seenRequests.push({ url: "resume" });
            state = {
                ...state,
                cancelAtPeriodEnd: false,
                cancelledAt: null,
            };
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    alreadyActive: false,
                    plan: state.plan,
                    tier: state.tier,
                    affectedCount: 1,
                    expiresAt: state.expiresAt,
                },
            });
        });

        await page.route("**/api/admin/overview", async (route) => {
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    admin: {
                        id: "owner-life-1",
                        email: "owner@lifecycle.in",
                        name: "Lifecycle Owner",
                        portalRole: "admin",
                        workspaceRole: "owner",
                    },
                    subscription: {
                        plan: state.plan,
                        tier: state.tier,
                        source: state.source,
                        licenseKeyMasked: state.licenseKeyMasked,
                        boundEmail: state.tier === "pro" ? "owner@lifecycle.in" : null,
                        expiresAt: state.expiresAt,
                        gracePeriodEndsAt: null,
                        daysRemaining: state.daysRemaining,
                        graceDaysRemaining: null,
                        isLifetime: false,
                        subscriptionState: state.subscriptionState,
                        isReadOnlyGrace: false,
                        cancelAtPeriodEnd: state.cancelAtPeriodEnd,
                        cancelledAt: state.cancelledAt,
                    },
                    settings: {
                        workspaceName: "Lifecycle Studio",
                        defaultCurrency: "INR",
                        defaultDocumentType: "tax_invoice",
                        defaultPaymentTerms: "Net 15",
                        invoicePrefix: "LC",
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

        // 1. Subscribe ("subscription lena") on /en/pricing
        await page.goto("/en/pricing");
        await expect(page.getByText(/Free to invoice/i)).toBeVisible();
        await page.getByRole("button", { name: /Start Pro Yearly — ₹1,499\/yr/i }).click();
        await page.getByRole("button", { name: /Pay ₹1,499 Securely/i }).click();
        await expect(page.getByText(/Payment verified/i)).toBeVisible();
        await page.getByRole("button", { name: /Start Using Pro/i }).click();

        // Active subscriber card is shown now
        await expect(page.getByRole("heading", { name: /Your Pro Subscription/i })).toBeVisible();
        await expect(page.getByTestId("subscription-expiry-banner")).toHaveCount(0);

        // 2. Cancel at period end
        await page.getByTestId("pricing-cancel-subscription").click();
        await expect(page.getByTestId("cancel-subscription-dialog")).toBeVisible();
        await page.getByTestId("cancel-mode-period-end").click();
        await page.getByTestId("confirm-cancel-subscription").click();

        // Calm amber CANCELLING banner with Resume Plan CTA appears
        const cancelBanner = page.getByTestId("subscription-expiry-banner");
        await expect(cancelBanner).toBeVisible();
        await expect(cancelBanner).toContainText(/CANCELLING/i);
        await expect(page.getByText("Scheduled to cancel", { exact: true })).toBeVisible();

        // 3. Resume directly from the banner
        await cancelBanner.getByRole("button", { name: /Resume Plan/i }).click();
        await expect(page.getByTestId("subscription-expiry-banner")).toHaveCount(0);
        await expect(page.getByText("Pro Active", { exact: true })).toBeVisible();

        // 4. Open Admin Console and cancel immediately
        await page.goto("/en/admin");
        await expect(page.getByRole("heading", { name: /Pro Admin Console/i })).toBeVisible();
        await page.getByTestId("admin-cancel-subscription").click();
        await page.getByTestId("cancel-mode-immediate").click();
        await page.getByTestId("confirm-cancel-subscription").click();

        // 5. Immediately dropped back to Free; re-subscribe cleanly on /en/pricing
        await page.goto("/en/pricing");
        await expect(page.getByText(/Free to invoice/i)).toBeVisible();
        await expect(page.getByTestId("subscription-expiry-banner")).toHaveCount(0);
        await page.getByRole("button", { name: /Start Pro Yearly — ₹1,499\/yr/i }).click();
        await page.getByRole("button", { name: /Pay ₹1,499 Securely/i }).click();
        await expect(page.getByText(/Payment verified/i)).toBeVisible();
        await page.getByRole("button", { name: /Start Using Pro/i }).click();
        await expect(page.getByRole("heading", { name: /Your Pro Subscription/i })).toBeVisible();
        await expect(page.getByText("Pro Active", { exact: true })).toBeVisible();

        // Verify all backend calls fired in the expected sequence
        expect(seenRequests.map((r) => r.url)).toEqual([
            "create-order",
            "verify",
            "cancel",
            "resume",
            "cancel",
            "create-order",
            "verify",
        ]);
        expect(seenRequests[2].body).toMatchObject({ mode: "period_end" });
        expect(seenRequests[4].body).toMatchObject({ mode: "immediate" });
    });

    test("team user sees calm CANCELLING notice without Resume/Cancel billing actions", async ({
        page,
    }) => {
        await page.route("**/api/auth/get-session*", async (route) => {
            await route.fulfill({
                json: {
                    user: {
                        id: "member-cancel-1",
                        email: "staff@agency.in",
                        name: "Staff",
                        emailVerified: true,
                    },
                    session: { id: "sess-mem-cancel" },
                },
            });
        });

        await page.route("**/api/pro/entitlement*", async (route) => {
            await route.fulfill({
                json: {
                    ok: true,
                    authenticated: true,
                    user: {
                        id: "member-cancel-1",
                        email: "staff@agency.in",
                        name: "Staff",
                    },
                    plan: "agency",
                    tier: "agency",
                    source: "db",
                    expiresAt: "2027-01-25T00:00:00.000Z",
                    daysRemaining: 30,
                    isLifetime: false,
                    subscriptionState: "active",
                    isReadOnlyGrace: false,
                    cancelAtPeriodEnd: true,
                    cancelledAt: "2026-12-26T00:00:00.000Z",
                    workspaceOwnerId: "owner-1",
                    workspaceRole: "editor",
                    portalRole: "user",
                    isTeamMember: true,
                    canManageBilling: false,
                    canManageSettings: false,
                },
            });
        });

        await page.goto("/en/invoices");
        const banner = page.getByTestId("subscription-expiry-banner");
        await expect(banner).toBeVisible();
        await expect(banner).toContainText(/CANCELLING/i);
        await expect(banner.getByRole("button", { name: /Resume/i })).toHaveCount(0);
        await expect(banner.getByRole("link", { name: /Recharge/i })).toHaveCount(0);
    });
});
