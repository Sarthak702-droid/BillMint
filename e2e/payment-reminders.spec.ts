import { expect, test } from "@playwright/test";

test.describe("Auto WhatsApp & email payment reminders (Step 6)", () => {
    test("API enforces auth on /api/pro/reminders and CRON_SECRET on /api/cron/reminders", async ({
        request,
    }) => {
        const getRes = await request.get("/api/pro/reminders");
        expect(getRes.status()).toBe(401);

        const putRes = await request.put("/api/pro/reminders", {
            data: {
                enabled: true,
                emailEnabled: true,
                whatsappEnabled: true,
                remindBeforeDays: 3,
                remindOnDueDate: true,
                overdueIntervalDays: 3,
                maxRemindersPerInvoice: 5,
                customNote: "",
            },
        });
        expect(putRes.status()).toBe(401);

        const runRes = await request.post("/api/pro/reminders/run", {
            data: {},
        });
        expect(runRes.status()).toBe(401);

        const patchRes = await request.patch(
            "/api/pro/reminders/00000000-0000-0000-0000-000000000001",
            { data: { status: "sent" } }
        );
        expect(patchRes.status()).toBe(401);

        const cronRes = await request.get("/api/cron/reminders");
        expect([401, 503]).toContain(cronRes.status());

        const badCronRes = await request.get("/api/cron/reminders", {
            headers: { Authorization: "Bearer wrong-secret-token" },
        });
        expect([401, 503]).toContain(badCronRes.status());
    });

    test("Free plan gates Reminders button to Pro modal without calling reminders API", async ({
        page,
    }) => {
        let apiCalls = 0;
        await page.route("**/api/pro/reminders*", async (route) => {
            apiCalls += 1;
            await route.fulfill({ status: 403, json: { ok: false } });
        });

        await page.goto("/en/invoices");
        const gateBtn = page.getByRole("button", { name: /Reminders · Pro/i });
        await expect(gateBtn).toBeVisible();
        await gateBtn.click();

        await expect(
            page.getByRole("dialog").getByText(/BillMint Pro/i).first()
        ).toBeVisible();
        expect(apiCalls).toBe(0);
    });

    test("Pro user saves rules, runs reminders, marks WhatsApp follow-up sent without overflow", async ({
        page,
    }) => {
        let settings = {
            enabled: false,
            emailEnabled: true,
            whatsappEnabled: true,
            remindBeforeDays: 3,
            remindOnDueDate: true,
            overdueIntervalDays: 3,
            maxRemindersPerInvoice: 5,
            customNote: "",
            updatedAt: null as string | null,
        };
        const logs: Array<Record<string, unknown>> = [];

        await page.route("**/api/auth/get-session", async (route) => {
            await route.fulfill({
                status: 200,
                json: {
                    user: {
                        id: "user-rem-1",
                        email: "owner@billmint.in",
                        name: "BillMint Owner",
                    },
                    session: { id: "sess-rem-1" },
                },
            });
        });

        await page.route("**/api/pro/entitlement", async (route) => {
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    tier: "pro",
                    plan: "pro_yearly",
                    isPro: true,
                    isAgency: false,
                    authenticated: true,
                    user: {
                        id: "user-rem-1",
                        email: "owner@billmint.in",
                        name: "BillMint Owner",
                    },
                    licenseKeyMasked: "BMPRO-****-1234",
                },
            });
        });

        await page.route("**/api/pro/reminders", async (route) => {
            expect(route.request().headers()["x-billmint-user-id"]).toBe(
                "user-rem-1"
            );
            if (route.request().method() === "GET") {
                await route.fulfill({
                    status: 200,
                    json: {
                        ok: true,
                        userId: "user-rem-1",
                        settings,
                        logs,
                        summary: {
                            queuedWhatsappCount: logs.filter(
                                (l) => l.status === "queued_whatsapp"
                            ).length,
                            sentTodayCount: logs.filter((l) => l.status === "sent")
                                .length,
                            failedCount: 0,
                            eligibleInvoicesCount: 1,
                        },
                    },
                });
                return;
            }
            const body = route.request().postDataJSON() as typeof settings;
            settings = { ...settings, ...body, updatedAt: new Date().toISOString() };
            await route.fulfill({
                status: 200,
                json: { ok: true, userId: "user-rem-1", settings },
            });
        });

        await page.route("**/api/pro/reminders/run", async (route) => {
            expect(route.request().headers()["x-billmint-user-id"]).toBe(
                "user-rem-1"
            );
            const waLog = {
                id: "11111111-1111-4111-8111-111111111111",
                userId: "user-rem-1",
                invoiceNumber: "INV-2026-042",
                clientName: "Acme Studio",
                recipientEmail: "accounts@acme.in",
                recipientPhone: "919876543210",
                channel: "whatsapp",
                triggerKind: "overdue",
                daysDelta: 5,
                amountDue: 15000,
                currency: "INR",
                sentDateIst: "2026-12-25",
                status: "queued_whatsapp",
                messageText:
                    "Hi Acme Studio, friendly payment reminder for invoice INV-2026-042 (Overdue by 5 days).",
                whatsappUrl:
                    "https://wa.me/919876543210?text=Hi%20Acme%20Studio",
                errorMessage: null,
                attempts: 0,
                sentAt: null,
                createdAt: "2026-12-25T03:00:00.000Z",
                updatedAt: "2026-12-25T03:00:00.000Z",
            };
            const emailLog = {
                id: "22222222-2222-4222-8222-222222222222",
                userId: "user-rem-1",
                invoiceNumber: "INV-2026-042",
                clientName: "Acme Studio",
                recipientEmail: "accounts@acme.in",
                recipientPhone: "919876543210",
                channel: "email",
                triggerKind: "overdue",
                daysDelta: 5,
                amountDue: 15000,
                currency: "INR",
                sentDateIst: "2026-12-25",
                status: "sent",
                messageText:
                    "Hi Acme Studio, friendly payment reminder for invoice INV-2026-042 (Overdue by 5 days).",
                whatsappUrl: null,
                errorMessage: null,
                attempts: 1,
                sentAt: "2026-12-25T03:00:01.000Z",
                createdAt: "2026-12-25T03:00:01.000Z",
                updatedAt: "2026-12-25T03:00:01.000Z",
            };
            logs.splice(0, logs.length, waLog, emailLog);
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    userId: "user-rem-1",
                    createdCount: 2,
                    emailsSent: 1,
                    emailsFailed: 0,
                    whatsappQueued: 1,
                    skippedCount: 0,
                    logs,
                },
            });
        });

        await page.route("**/api/pro/reminders/11111111-*", async (route) => {
            expect(route.request().headers()["x-billmint-user-id"]).toBe(
                "user-rem-1"
            );
            const body = route.request().postDataJSON() as { status: string };
            const updated = {
                ...logs[0],
                status: body.status,
                sentAt: "2026-12-25T03:05:00.000Z",
            };
            logs[0] = updated;
            await route.fulfill({
                status: 200,
                json: { ok: true, userId: "user-rem-1", log: updated },
            });
        });

        await page.goto("/en/invoices");
        const remindersBtn = page.getByRole("button", { name: /^Reminders$/i });
        await expect(remindersBtn).toBeVisible();
        await remindersBtn.click();

        const dialog = page.getByRole("dialog");
        await expect(dialog.getByText("Auto Payment Reminders")).toBeVisible();

        await dialog.getByLabel("Enable Daily Auto Reminders").click();
        await dialog.getByTestId("reminders-consent-checkbox").check();
        await dialog.getByLabel("Optional Note Appended to Reminders").fill(
            "Please share UTR after payment."
        );
        await dialog.getByRole("button", { name: /Save Rules/i }).click();
        await expect.poll(() => settings.enabled).toBe(true);
        expect(settings.customNote).toBe("Please share UTR after payment.");

        await dialog.getByRole("button", { name: /Run Now/i }).click();
        const waLink = dialog.getByRole("link", { name: /Open WhatsApp/i });
        await expect(waLink).toBeVisible();
        await expect(waLink).toHaveAttribute(
            "href",
            /^https:\/\/wa\.me\/919876543210\?text=/
        );

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth
        );
        expect(overflow).toBeLessThanOrEqual(2);

        await dialog.getByRole("button", { name: /Mark Sent/i }).click();
        await expect(
            dialog.getByText("WhatsApp Follow-ups Waiting")
        ).toBeHidden();
        await expect(dialog.getByText(/INV-2026-042/i).first()).toBeVisible();
    });
});
