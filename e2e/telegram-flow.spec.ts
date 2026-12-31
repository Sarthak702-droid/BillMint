import { expect, test } from "@playwright/test";

test.describe("Telegram bot & opt-in webhook flow", () => {
    test("POST /api/telegram/webhook fails closed when secret is missing or invalid", async ({
        request,
    }) => {
        const noHeader = await request.post("/api/telegram/webhook", {
            data: { message: { chat: { id: 123456789 }, text: "/start" } },
        });
        expect([401, 503]).toContain(noHeader.status());

        const badHeader = await request.post("/api/telegram/webhook", {
            headers: { "x-telegram-bot-api-secret-token": "wrong-secret-token-value" },
            data: { message: { chat: { id: 123456789 }, text: "/start" } },
        });
        expect([401, 503]).toContain(badHeader.status());
    });

    test("POST /api/telegram/webhook handles valid webhook secret safely", async ({
        request,
    }) => {
        const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
        test.skip(!secret || secret.length < 16, "TELEGRAM_WEBHOOK_SECRET not set in test env");

        // Ignored non-message update
        const ignored = await request.post("/api/telegram/webhook", {
            headers: { "x-telegram-bot-api-secret-token": secret! },
            data: { update_id: 1 },
        });
        expect(ignored.status()).toBe(200);
        const ignoredBody = await ignored.json();
        expect(ignoredBody).toMatchObject({ ok: true, action: "ignored" });

        // Bot-originated messages are ignored (anti-loop)
        const botMsg = await request.post("/api/telegram/webhook", {
            headers: { "x-telegram-bot-api-secret-token": secret! },
            data: {
                update_id: 2,
                message: {
                    chat: { id: 123456789 },
                    from: { is_bot: true },
                    text: "/start",
                },
            },
        });
        expect(botMsg.status()).toBe(200);
        expect(await botMsg.json()).toMatchObject({ ok: true, action: "ignored_bot" });

        // Invalid slug is gracefully handled without 500
        const badSlug = await request.post("/api/telegram/webhook", {
            headers: { "x-telegram-bot-api-secret-token": secret! },
            data: {
                update_id: 3,
                message: {
                    chat: { id: 123456789 },
                    from: { is_bot: false },
                    text: "/start inv_bad!",
                },
            },
        });
        expect(badSlug.status()).toBe(200);
        expect(await badSlug.json()).toMatchObject({ ok: true, action: "invalid_slug" });

        // Unknown / non-existent valid slug returns link_not_found cleanly
        const missingSlug = await request.post("/api/telegram/webhook", {
            headers: { "x-telegram-bot-api-secret-token": secret! },
            data: {
                update_id: 4,
                message: {
                    chat: { id: 123456789 },
                    from: { is_bot: false },
                    text: "/start inv_NonExist99",
                },
            },
        });
        expect(missingSlug.status()).toBe(200);
        const missingBody = await missingSlug.json();
        expect(["link_not_found", "db_unconfigured"]).toContain(missingBody.action);

        // /stop with unknown slug does NOT unsubscribe all invoices
        const stopMissing = await request.post("/api/telegram/webhook", {
            headers: { "x-telegram-bot-api-secret-token": secret! },
            data: {
                update_id: 5,
                message: {
                    chat: { id: 123456789 },
                    from: { is_bot: false },
                    text: "/stop inv_NonExist99",
                },
            },
        });
        expect(stopMissing.status()).toBe(200);
        const stopBody = await stopMissing.json();
        expect(["link_not_found", "db_unconfigured"]).toContain(stopBody.action);
    });
});
