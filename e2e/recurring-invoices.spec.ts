import { expect, test } from "@playwright/test";

test.describe("Recurring invoices for retainer clients (Step 5)", () => {
    test("API enforces auth on /api/pro/recurring and CRON_SECRET on /api/cron/recurring", async ({
        request,
    }) => {
        const listRes = await request.get("/api/pro/recurring");
        expect(listRes.status()).toBe(401);

        const createRes = await request.post("/api/pro/recurring", {
            data: {},
        });
        expect(createRes.status()).toBe(401);

        const cronRes = await request.get("/api/cron/recurring");
        expect([401, 503]).toContain(cronRes.status());

        const badCronRes = await request.get("/api/cron/recurring", {
            headers: { Authorization: "Bearer wrong-secret-token" },
        });
        expect([401, 503]).toContain(badCronRes.status());
    });

    test("Free plan gates Recurring button to Pro modal without calling recurring API", async ({
        page,
    }) => {
        let apiCalls = 0;
        await page.route("**/api/pro/recurring*", async (route) => {
            apiCalls += 1;
            await route.fulfill({ status: 403, json: { ok: false } });
        });

        await page.goto("/en/invoices");
        const recurringGateBtn = page.getByRole("button", {
            name: /Recurring · Pro/i,
        });
        await expect(recurringGateBtn).toBeVisible();

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow).toBe(false);

        await recurringGateBtn.click();
        await expect(page.getByRole("dialog")).toBeVisible();
        expect(apiCalls).toBe(0);
    });

    test("Pro user creates, generates now, pauses, resumes, and deletes a recurring retainer schedule without overflow", async ({
        page,
    }) => {
        type MockSchedule = {
            id: string;
            userId: string;
            clientName: string;
            clientEmail: string | null;
            frequency: "weekly" | "monthly" | "quarterly" | "yearly";
            invoicePrefix: string;
            nextSequence: number;
            dueDaysAfterIssue: number;
            nextRunDate: string;
            lastRunDate: string | null;
            endDate: string | null;
            status: "active" | "paused" | "completed";
            autoEmail: boolean;
            templateInvoice: Record<string, unknown>;
            generatedCount: number;
            lastGeneratedInvoiceNumber: string | null;
            createdAt: string;
            updatedAt: string;
        };

        const schedules: MockSchedule[] = [];

        await page.route("**/api/auth/get-session*", async (route) => {
            await route.fulfill({
                json: {
                    user: {
                        id: "user-recurring-1",
                        email: "retainer@studio.in",
                        name: "Retainer Studio",
                        emailVerified: true,
                    },
                    session: { id: "sess-recurring-1" },
                },
            });
        });

        await page.route("**/api/pro/entitlement*", async (route) => {
            await route.fulfill({
                json: {
                    ok: true,
                    authenticated: true,
                    user: {
                        id: "user-recurring-1",
                        email: "retainer@studio.in",
                        name: "Retainer Studio",
                        emailVerified: true,
                    },
                    plan: "pro_yearly",
                    tier: "pro",
                    capabilities: {
                        remove_watermark: true,
                        payment_tracker: true,
                        ca_pack: true,
                        cloud_sync: true,
                        recurring_invoices: true,
                        auto_reminders: true,
                        multi_brand: false,
                        team_seats: false,
                        bulk_ca_pack: false,
                        priority_reminders: false,
                    },
                    licenseKeyMasked: "BM-PRO-••••-RECR",
                    boundEmail: "retainer@studio.in",
                    source: "db",
                },
            });
        });

        await page.route("**/api/pro/sync*", async (route) => {
            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    userId: "user-recurring-1",
                    syncedAt: Date.now(),
                    invoices: [],
                    deletedInvoices: [],
                    businessProfile: null,
                    businessProfileUpdatedAtMs: 0,
                    senders: [],
                    sendersUpdatedAtMs: 0,
                    receivers: [],
                    receiversUpdatedAtMs: 0,
                },
            });
        });

        await page.route("**/api/pro/recurring", async (route) => {
            if (route.request().method() === "GET") {
                await route.fulfill({
                    status: 200,
                    json: { ok: true, userId: "user-recurring-1", schedules },
                });
                return;
            }

            const body = route.request().postDataJSON() as {
                frequency: MockSchedule["frequency"];
                invoicePrefix: string;
                dueDaysAfterIssue: number;
                nextRunDate: string;
                endDate?: string | null;
                autoEmail?: boolean;
                templateInvoice: {
                    receiver?: { name?: string; email?: string };
                };
            };

            const created: MockSchedule = {
                id: "11111111-1111-4111-8111-111111111111",
                userId: "user-recurring-1",
                clientName: body.templateInvoice.receiver?.name || "Retainer Client",
                clientEmail: body.templateInvoice.receiver?.email || null,
                frequency: body.frequency,
                invoicePrefix: body.invoicePrefix || "RET",
                nextSequence: 1,
                dueDaysAfterIssue: body.dueDaysAfterIssue ?? 15,
                nextRunDate: body.nextRunDate,
                lastRunDate: null,
                endDate: body.endDate ?? null,
                status: "active",
                autoEmail: Boolean(body.autoEmail),
                templateInvoice: body.templateInvoice as Record<string, unknown>,
                generatedCount: 0,
                lastGeneratedInvoiceNumber: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            };
            schedules.unshift(created);
            await route.fulfill({
                status: 201,
                json: { ok: true, userId: "user-recurring-1", schedule: created },
            });
        });

        await page.route("**/api/pro/recurring/*", async (route) => {
            const url = new URL(route.request().url());
            const id = url.pathname.split("/").pop() ?? "";
            const idx = schedules.findIndex((s) => s.id === id);
            if (idx === -1) {
                await route.fulfill({ status: 404, json: { ok: false, error: "Not found" } });
                return;
            }

            const method = route.request().method();
            if (method === "DELETE") {
                schedules.splice(idx, 1);
                await route.fulfill({
                    status: 200,
                    json: { ok: true, userId: "user-recurring-1" },
                });
                return;
            }

            if (method === "PATCH") {
                const patch = route.request().postDataJSON() as Partial<MockSchedule>;
                schedules[idx] = { ...schedules[idx], ...patch };
                await route.fulfill({
                    status: 200,
                    json: {
                        ok: true,
                        userId: "user-recurring-1",
                        schedule: schedules[idx],
                    },
                });
                return;
            }

            if (method === "POST") {
                const sched = schedules[idx];
                const invNum = `${sched.invoicePrefix}-2026-${String(sched.nextSequence).padStart(4, "0")}`;
                const tpl = JSON.parse(JSON.stringify(sched.templateInvoice)) as {
                    details: Record<string, unknown>;
                    receiver: Record<string, unknown>;
                    sender: Record<string, unknown>;
                };
                tpl.details = {
                    ...tpl.details,
                    invoiceNumber: invNum,
                    invoiceDate: "December 25, 2026",
                    dueDate: "January 9, 2027",
                    paymentStatus: "unpaid",
                    paidAmount: 0,
                    paidAt: "",
                    savedAtMs: Date.now(),
                };
                schedules[idx] = {
                    ...sched,
                    nextSequence: sched.nextSequence + 1,
                    generatedCount: sched.generatedCount + 1,
                    lastGeneratedInvoiceNumber: invNum,
                    lastRunDate: "2026-12-25",
                    nextRunDate: "2027-01-25",
                };
                await route.fulfill({
                    status: 200,
                    json: {
                        ok: true,
                        userId: "user-recurring-1",
                        schedule: schedules[idx],
                        generatedInvoice: tpl,
                        invoiceNumber: invNum,
                    },
                });
            }
        });

        // Create a draft invoice first so the template picker has an invoice
        await page.goto("/en");
        await page
            .locator('input[name="receiver.name"]')
            .fill("Acme Retainer Corp");
        await page
            .locator('nav[aria-label="Invoice form steps"] ol li button')
            .nth(1)
            .click();
        await page
            .locator('input[name="details.invoiceNumber"]')
            .fill("BASE-RET-001");
        await page
            .locator('nav[aria-label="Invoice form steps"] ol li button')
            .nth(2)
            .click();
        await page.getByPlaceholder("Item name").fill("Monthly Advisory");
        await page.getByLabel("Quantity:").fill("1");
        await page.getByLabel("Rate:").fill("35000");

        await page.locator('header a[href$="/invoices"]:visible').first().click();
        await expect(
            page.getByRole("heading", { name: "Invoice Tracker" })
        ).toBeVisible();

        const recurringBtn = page.getByRole("button", { name: /^Recurring$/i });
        await expect(recurringBtn).toBeVisible();
        await recurringBtn.click();

        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expect(
            dialog.getByText("Recurring Retainer Invoices")
        ).toBeVisible();

        await dialog.getByLabel("Number Prefix").fill("RET");
        await dialog.getByRole("button", { name: /Create Schedule/i }).click();

        await expect(dialog.getByText("Saved Schedules (1)")).toBeVisible();
        await expect(dialog.getByText("Acme Retainer Corp").first()).toBeVisible();

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow).toBe(false);

        // Trigger Generate Now
        await dialog.getByRole("button", { name: /Generate Now/i }).click();
        await expect(dialog.getByText(/Last: RET-2026-0001/i)).toBeVisible();

        // Pause & Resume
        await dialog
            .getByRole("button", { name: /Pause schedule for Acme Retainer Corp/i })
            .click();
        await expect(dialog.getByText("paused")).toBeVisible();
        await dialog
            .getByRole("button", { name: /Resume schedule for Acme Retainer Corp/i })
            .click();
        await expect(dialog.getByText("active")).toBeVisible();

        // Close modal and verify generated invoice appears in the Tracker
        await dialog.getByRole("button", { name: "Close" }).click();
        await expect(dialog).toBeHidden();
        await expect(
            page.getByText("RET-2026-0001").filter({ visible: true }).first()
        ).toBeVisible();
        await expect(
            page.getByText("Acme Retainer Corp").filter({ visible: true }).first()
        ).toBeVisible();

        // Reopen and delete schedule
        await recurringBtn.click();
        await expect(dialog).toBeVisible();
        await dialog
            .getByRole("button", { name: /Delete schedule for Acme Retainer Corp/i })
            .click();
        await expect(dialog.getByText("Saved Schedules (0)")).toBeVisible();
    });
});
