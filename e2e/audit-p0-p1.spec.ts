import { expect, test } from "@playwright/test";

test.describe("Security & Audit P0/P1 route guards", () => {
    test("POST /api/invoice/send blocks cross-site browser requests with 403", async ({
        request,
    }) => {
        const res = await request.post("/api/invoice/send", {
            headers: {
                "Sec-Fetch-Site": "cross-site",
                "Content-Type": "application/json",
            },
            data: {},
        });
        expect(res.status()).toBe(403);
        const body = (await res.json()) as { error?: string };
        expect(body.error).toMatch(/cross-site/i);
    });

    test("PATCH /api/agency/support/[id] rejects unauthenticated callers with 401", async ({
        request,
    }) => {
        const res = await request.patch(
            "/api/agency/support/00000000-0000-0000-0000-000000000001",
            {
                data: { status: "resolved" },
            }
        );
        expect(res.status()).toBe(401);
    });

    test("POST /api/payments/verify rejects unauthenticated callers with 401", async ({
        request,
    }) => {
        const res = await request.post("/api/payments/verify", {
            data: {
                razorpay_order_id: "order_test123456",
                razorpay_payment_id: "pay_test123456",
                razorpay_signature: "sig_test_1234567890abcdef",
            },
        });
        expect(res.status()).toBe(401);
    });

    test("POST /api/payments/cancel and /resume reject unauthenticated callers with 401", async ({
        request,
    }) => {
        const cancelRes = await request.post("/api/payments/cancel", {
            data: { mode: "period_end" },
        });
        expect(cancelRes.status()).toBe(401);

        const resumeRes = await request.post("/api/payments/resume", {
            data: {},
        });
        expect(resumeRes.status()).toBe(401);
    });

    test("GET /api/payments/founding-status returns valid JSON contract or 503 fail-closed", async ({
        request,
    }) => {
        const res = await request.get("/api/payments/founding-status");
        expect([200, 503]).toContain(res.status());
        const body = (await res.json()) as {
            ok: boolean;
            cap?: number;
            claimed?: number;
            remaining?: number;
            soldOut?: boolean;
        };
        if (res.status() === 200) {
            expect(body.ok).toBe(true);
            expect(typeof body.cap).toBe("number");
            expect(typeof body.claimed).toBe("number");
            expect(typeof body.remaining).toBe("number");
            expect(typeof body.soldOut).toBe("boolean");
            expect((body.claimed ?? 0) + (body.remaining ?? 0)).toBeGreaterThanOrEqual(
                body.cap ?? 0
            );
        } else {
            expect(body.ok).toBe(false);
        }
    });
});
