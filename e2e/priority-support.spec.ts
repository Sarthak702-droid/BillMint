import { expect, test } from "@playwright/test";

test.describe("Priority reminder delivery & support (Step 10)", () => {
    test("API rejects unauthenticated requests on /api/agency/support", async ({
        request,
    }) => {
        const getRes = await request.get("/api/agency/support");
        expect(getRes.status()).toBe(401);

        const postRes = await request.post("/api/agency/support", {
            data: {
                subject: "Unauthorized ticket",
                category: "technical",
                priority: "high",
                message: "Should reject unauthenticated requests.",
            },
        });
        expect(postRes.status()).toBe(401);

        const patchRes = await request.patch(
            "/api/agency/support/00000000-0000-0000-0000-000000000001",
            { data: { status: "resolved" } }
        );
        expect(patchRes.status()).toBe(401);
    });

    test("Free plan gates Support button to Pro/Agency modal without calling support API", async ({
        page,
    }) => {
        let apiCalls = 0;
        await page.route("**/api/agency/support*", async (route) => {
            apiCalls += 1;
            await route.fulfill({ status: 403, json: { ok: false } });
        });

        await page.goto("/en/invoices");
        const gateBtn = page.getByRole("button", { name: /Support · Agency/i });
        await expect(gateBtn).toBeVisible();
        await gateBtn.click();

        await expect(
            page.getByRole("dialog").getByText(/BillMint Pro/i).first()
        ).toBeVisible();
        expect(apiCalls).toBe(0);
    });

    test("Agency user sees priority delivery status, submits ticket, and resolves it without overflow", async ({
        page,
    }) => {
        const tickets: Array<Record<string, unknown>> = [];

        await page.route("**/api/auth/get-session", async (route) => {
            await route.fulfill({
                status: 200,
                json: {
                    user: {
                        id: "user-agency-sup",
                        email: "support@billmint.in",
                        name: "Agency Owner",
                    },
                    session: { id: "sess-agency-sup" },
                },
            });
        });

        await page.route("**/api/pro/entitlement", async (route) => {
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    tier: "agency",
                    plan: "agency",
                    isPro: true,
                    isAgency: true,
                    authenticated: true,
                    user: {
                        id: "user-agency-sup",
                        email: "support@billmint.in",
                        name: "Agency Owner",
                    },
                    licenseKeyMasked: "BMAG-****-8888",
                },
            });
        });

        await page.route("**/api/agency/support", async (route) => {
            expect(route.request().headers()["x-billmint-user-id"]).toBe(
                "user-agency-sup"
            );
            if (route.request().method() === "GET") {
                await route.fulfill({
                    status: 200,
                    json: {
                        ok: true,
                        userId: "user-agency-sup",
                        priorityDeliveryActive: true,
                        slaHours: 4,
                        tickets,
                    },
                });
                return;
            }
            const body = route.request().postDataJSON() as Record<string, unknown>;
            const created = {
                id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
                userId: "user-agency-sup",
                subject: body.subject,
                category: body.category,
                priority: body.priority,
                message: body.message,
                status: "open",
                slaTargetAt: "2026-12-25T16:00:00.000Z",
                createdAt: "2026-12-25T12:00:00.000Z",
                updatedAt: "2026-12-25T12:00:00.000Z",
            };
            tickets.unshift(created);
            await route.fulfill({
                status: 201,
                json: { ok: true, userId: "user-agency-sup", ticket: created },
            });
        });

        await page.route("**/api/agency/support/cccccccc-*", async (route) => {
            expect(route.request().headers()["x-billmint-user-id"]).toBe(
                "user-agency-sup"
            );
            const body = route.request().postDataJSON() as { status: string };
            tickets[0].status = body.status;
            await route.fulfill({
                status: 200,
                json: { ok: true, userId: "user-agency-sup", ticket: tickets[0] },
            });
        });

        await page.goto("/en/invoices");
        const supportBtn = page.getByRole("button", { name: /^Priority Support$/i });
        await expect(supportBtn).toBeVisible();
        await supportBtn.click();

        const dialog = page.getByRole("dialog");
        await expect(dialog.getByText("Priority Delivery & Support")).toBeVisible();
        await expect(
            dialog.getByText("Priority Reminder Delivery Active")
        ).toBeVisible();

        await dialog.getByLabel("Subject").fill("Verify DKIM for Brand B");
        await dialog
            .getByLabel("Details")
            .fill("Please confirm priority retry queue status for Brand B client reminders.");
        await dialog.getByRole("button", { name: /Submit Ticket/i }).click();

        await expect(dialog.getByText("Verify DKIM for Brand B")).toBeVisible();
        await expect(dialog.getByText("Your Priority Tickets (1)")).toBeVisible();

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth
        );
        expect(overflow).toBeLessThanOrEqual(2);

        await dialog.getByRole("button", { name: /Mark Resolved/i }).click();
        await expect(dialog.getByText("Resolved")).toBeVisible();
    });
});
