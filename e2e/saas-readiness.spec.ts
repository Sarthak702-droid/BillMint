import { expect, test } from "@playwright/test";

test.describe("SaaS backend readiness & fail-closed guards", () => {
    test("GET /api/health returns minimal public liveness payload", async ({ request }) => {
        const res = await request.get("/api/health");
        expect(res.status()).toBe(200);
        const body = await res.json();
        expect(body).toEqual({ ok: true, status: "healthy" });
        expect(Object.keys(body).sort()).toEqual(["ok", "status"]);
    });

    test("GET /api/health/ready rejects unauthenticated and invalid bearer requests", async ({
        request,
    }) => {
        const unauth = await request.get("/api/health/ready");
        expect(unauth.status()).toBe(401);

        const badBearer = await request.get("/api/health/ready", {
            headers: { Authorization: "Bearer definitely-wrong-secret" },
        });
        expect(badBearer.status()).toBe(401);
    });

    test("POST /api/agency/team rejects unauthenticated invite attempts", async ({
        request,
    }) => {
        const res = await request.post("/api/agency/team", {
            data: {
                email: "teammate@example.com",
                displayName: "Teammate",
                role: "editor",
            },
        });
        expect(res.status()).toBe(401);
    });

    test("cron endpoints reject unauthorized requests", async ({ request }) => {
        for (const path of ["/api/cron/recurring", "/api/cron/reminders"]) {
            const res = await request.post(path, {
                headers: { Authorization: "Bearer invalid-cron-secret" },
            });
            expect([401, 503]).toContain(res.status());
        }
    });
});
