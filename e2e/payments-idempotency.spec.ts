import { expect, test } from "@playwright/test";

test.describe("Razorpay payment workflow & idempotency", () => {
    test("enforces Idempotency-Key across retry, verifies payment, and activates Pro", async ({
        page,
    }) => {
        let signedIn = true;
        let isPro = false;
        const orderIdempotencyKeys: string[] = [];
        const verifyIdempotencyKeys: string[] = [];
        let reconcileCalls = 0;

        await page.addInitScript(() => {
            (window as unknown as Record<string, unknown>).__rzpCalls = [];
            (window as unknown as Record<string, unknown>).Razorpay = class MockRazorpay {
                options: {
                    order_id: string;
                    handler: (resp: {
                        razorpay_order_id: string;
                        razorpay_payment_id: string;
                        razorpay_signature: string;
                    }) => void;
                    modal?: { ondismiss?: () => void };
                };
                handlers: Record<string, (resp: unknown) => void> = {};

                constructor(options: typeof MockRazorpay.prototype.options) {
                    this.options = options;
                    ((window as unknown as Record<string, unknown[]>).__rzpCalls).push({
                        order_id: options.order_id,
                    });
                }
                on(event: string, cb: (resp: unknown) => void) {
                    this.handlers[event] = cb;
                }
                open() {
                    const attempt = (
                        (window as unknown as Record<string, unknown[]>).__rzpCalls
                    ).length;
                    if (attempt === 1) {
                        // First attempt: simulate user dismissing modal before completing payment
                        setTimeout(() => this.options.modal?.ondismiss?.(), 20);
                    } else {
                        // Second attempt: simulate successful payment callback
                        setTimeout(
                            () =>
                                this.options.handler({
                                    razorpay_order_id: this.options.order_id,
                                    razorpay_payment_id: "pay_test_123456789",
                                    razorpay_signature: "sig_test_verified_abcdef",
                                }),
                            20
                        );
                    }
                }
            };
        });

        await page.route("**/api/auth/get-session*", async (route) => {
            await route.fulfill({
                json: signedIn
                    ? {
                          user: {
                              id: "user-pay-1",
                              email: "payer@studio.in",
                              name: "Studio Payer",
                              emailVerified: true,
                          },
                          session: { id: "sess-pay-1" },
                      }
                    : null,
            });
        });

        await page.route("**/api/pro/entitlement*", async (route) => {
            await route.fulfill({
                json: {
                    ok: true,
                    authenticated: signedIn,
                    user: signedIn
                        ? {
                              id: "user-pay-1",
                              email: "payer@studio.in",
                              name: "Studio Payer",
                              emailVerified: true,
                          }
                        : null,
                    plan: isPro ? "pro_yearly" : "free",
                    tier: isPro ? "pro" : "free",
                    capabilities: {
                        remove_watermark: isPro,
                        payment_tracker: true,
                        ca_pack: true,
                        cloud_sync: isPro,
                        recurring_invoices: isPro,
                        auto_reminders: isPro,
                        multi_brand: false,
                        team_seats: false,
                        bulk_ca_pack: false,
                        priority_reminders: false,
                    },
                    licenseKeyMasked: isPro ? "BM-PRO-••••-9K2P" : null,
                    boundEmail: isPro ? "payer@studio.in" : null,
                    source: isPro ? "db" : "none",
                },
            });
        });

        await page.route("**/api/payments/orders", async (route) => {
            await route.fulfill({
                json: {
                    ok: true,
                    orders: isPro
                        ? [
                              {
                                  id: "11111111-1111-1111-1111-111111111111",
                                  razorpayOrderId: "order_test_001",
                                  razorpayPaymentId: "pay_test_123456789",
                                  plan: "pro_yearly",
                                  billingCycle: "yearly",
                                  amountPaise: 149900,
                                  currency: "INR",
                                  status: "paid",
                                  licenseKeyMasked: "BM-PRO-••••-9K2P",
                                  createdAt: new Date().toISOString(),
                              },
                          ]
                        : [],
                },
            });
        });

        await page.route("**/api/payments/orders/*", async (route) => {
            if (route.request().url().includes("reconcile=1")) {
                reconcileCalls += 1;
            }
            await route.fulfill({
                json: {
                    ok: true,
                    reconciled: false,
                    order: {
                        id: "11111111-1111-1111-1111-111111111111",
                        razorpayOrderId: "order_test_001",
                        razorpayPaymentId: null,
                        plan: "pro_yearly",
                        billingCycle: "yearly",
                        amountPaise: 149900,
                        currency: "INR",
                        status: isPro ? "paid" : "created",
                        licenseKeyMasked: isPro ? "BM-PRO-••••-9K2P" : null,
                        createdAt: new Date().toISOString(),
                    },
                },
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
            const headers = route.request().headers();
            orderIdempotencyKeys.push(headers["idempotency-key"] ?? "");
            expect(headers["x-billmint-user-id"]).toBe("user-pay-1");
            const body = route.request().postDataJSON() as {
                plan: string;
                billingCycle: string;
            };
            expect(body.plan).toBe("pro_yearly");
            expect(body.billingCycle).toBe("yearly");
            await route.fulfill({
                status: orderIdempotencyKeys.length === 1 ? 201 : 200,
                headers:
                    orderIdempotencyKeys.length > 1
                        ? { "X-Idempotency-Replay": "true" }
                        : {},
                json: {
                    ok: true,
                    replayed: orderIdempotencyKeys.length > 1,
                    order: {
                        id: "11111111-1111-1111-1111-111111111111",
                        razorpayOrderId: "order_test_001",
                        razorpayPaymentId: null,
                        plan: "pro_yearly",
                        billingCycle: "yearly",
                        amountPaise: 149900,
                        currency: "INR",
                        status: "created",
                        licenseKeyMasked: null,
                        createdAt: new Date().toISOString(),
                    },
                    checkout: {
                        keyId: "rzp_test_mock",
                        mode: "test",
                        amountPaise: 149900,
                        currency: "INR",
                        razorpayOrderId: "order_test_001",
                        planLabel: "BillMint Pro (Yearly)",
                        description: "Pro tier access for 1 year",
                        prefill: {
                            name: "Studio Payer",
                            email: "payer@studio.in",
                        },
                    },
                },
            });
        });

        await page.route("**/api/payments/verify", async (route) => {
            const headers = route.request().headers();
            verifyIdempotencyKeys.push(headers["idempotency-key"] ?? "");
            isPro = true;
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    alreadyFulfilled: false,
                    status: "paid",
                    plan: "pro_yearly",
                    tier: "pro",
                    licenseKeyMasked: "BM-PRO-••••-9K2P",
                    razorpayOrderId: "order_test_001",
                    razorpayPaymentId: "pay_test_123456789",
                    boundEmail: "payer@studio.in",
                    expiresAt: new Date(
                        Date.now() + 365 * 24 * 60 * 60 * 1000
                    ).toISOString(),
                },
            });
        });

        await page.goto("/en/pricing");
        await page
            .getByRole("button", { name: /Start Pro Yearly — ₹1,499\/yr/i })
            .click();

        await expect(
            page.getByRole("button", { name: /Pay ₹1,499 Securely/i })
        ).toBeVisible();

        // First attempt: user dismisses modal -> reconciles & shows safe retry notice
        await page.getByRole("button", { name: /Pay ₹1,499 Securely/i }).click();
        await expect(
            page.getByText(/without creating a duplicate order/i)
        ).toBeVisible();
        expect(reconcileCalls).toBe(1);
        expect(orderIdempotencyKeys.length).toBe(1);

        // Second attempt: reuses exact same Idempotency-Key & completes payment
        await page.getByRole("button", { name: /Pay ₹1,499 Securely/i }).click();
        await expect(
            page.getByText(/Payment verified — Pro Active/i)
        ).toBeVisible();
        await expect(page.getByRole("dialog").getByText(/BM-PRO-••••-9K2P/i)).toBeVisible();

        expect(orderIdempotencyKeys.length).toBe(2);
        expect(orderIdempotencyKeys[1]).toBe(orderIdempotencyKeys[0]);
        expect(verifyIdempotencyKeys[0]).toBe(
            "verify:order_test_001:pay_test_123456789"
        );

        // Close modal and confirm Pro Active banner shows up on pricing page
        await page.getByRole("button", { name: /Start Using Pro/i }).click();
        await expect(page.getByText("Pro Active").first()).toBeVisible();

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow).toBe(false);
    });
    test("payment and entitlement APIs enforce auth and return X-RateLimit headers", async ({
        request,
    }) => {
        const orderRes = await request.post("/api/payments/create-order", {
            data: { plan: "pro_yearly", billingCycle: "yearly" },
        });
        expect(orderRes.status()).toBe(401);
        expect(orderRes.headers()["x-ratelimit-limit"]).toBeTruthy();
        expect(orderRes.headers()["x-ratelimit-remaining"]).toBeTruthy();
        expect(orderRes.headers()["x-ratelimit-reset"]).toBeTruthy();

        const verifyRes = await request.post("/api/payments/verify", {
            data: {
                razorpay_order_id: "order_fake_123",
                razorpay_payment_id: "pay_fake_123",
                razorpay_signature: "0123456789abcdef0123456789abcdef",
            },
        });
        expect(verifyRes.status()).toBe(401);
        expect(verifyRes.headers()["x-ratelimit-limit"]).toBeTruthy();

        const entRes = await request.get("/api/pro/entitlement");
        expect([200, 503]).toContain(entRes.status());
        expect(entRes.headers()["x-ratelimit-limit"]).toBeTruthy();

        const whRes = await request.post("/api/payments/webhook", {
            headers: { "x-razorpay-signature": "invalid" },
            data: { event: "payment.captured" },
        });
        expect([400, 503]).toContain(whRes.status());
        expect(whRes.headers()["x-ratelimit-limit"]).toBeTruthy();
    });
});
