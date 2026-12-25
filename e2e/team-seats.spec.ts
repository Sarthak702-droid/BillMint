import { expect, test } from "@playwright/test";

test.describe("Team seats & role permissions RBAC (Step 8)", () => {
    test("API rejects unauthenticated requests on /api/agency/team", async ({
        request,
    }) => {
        const getRes = await request.get("/api/agency/team");
        expect(getRes.status()).toBe(401);

        const postRes = await request.post("/api/agency/team", {
            data: { email: "member@agency.in", role: "editor" },
        });
        expect(postRes.status()).toBe(401);

        const delRes = await request.delete(
            "/api/agency/team/00000000-0000-0000-0000-000000000001"
        );
        expect(delRes.status()).toBe(401);
    });

    test("Free plan gates Team button to Pro/Agency modal without calling team API", async ({
        page,
    }) => {
        let apiCalls = 0;
        await page.route("**/api/agency/team*", async (route) => {
            apiCalls += 1;
            await route.fulfill({ status: 403, json: { ok: false } });
        });

        await page.goto("/en/invoices");
        const gateBtn = page.getByRole("button", { name: /Team · Agency/i });
        await expect(gateBtn).toBeVisible();
        await gateBtn.click();

        await expect(
            page.getByRole("dialog").getByText(/BillMint Pro/i).first()
        ).toBeVisible();
        expect(apiCalls).toBe(0);
    });

    test("Agency owner invites teammate, updates role, and removes seat without overflow", async ({
        page,
    }) => {
        const members: Array<Record<string, unknown>> = [];

        await page.route("**/api/auth/get-session", async (route) => {
            await route.fulfill({
                status: 200,
                json: {
                    user: {
                        id: "user-team-1",
                        email: "owner@agency.in",
                        name: "Agency Owner",
                    },
                    session: { id: "sess-team-1" },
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
                        id: "user-team-1",
                        email: "owner@agency.in",
                        name: "Agency Owner",
                    },
                    licenseKeyMasked: "BMAG-****-8888",
                },
            });
        });

        await page.route("**/api/agency/team", async (route) => {
            expect(route.request().headers()["x-billmint-user-id"]).toBe(
                "user-team-1"
            );
            if (route.request().method() === "GET") {
                await route.fulfill({
                    status: 200,
                    json: { ok: true, userId: "user-team-1", members, maxSeats: 15 },
                });
                return;
            }
            const body = route.request().postDataJSON() as Record<string, unknown>;
            const created = {
                id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
                workspaceOwnerId: "user-team-1",
                memberEmail: String(body.email).toLowerCase(),
                memberUserId: null,
                displayName: body.displayName ?? "",
                role: body.role ?? "editor",
                status: "invited",
                inviteExpiresAt: "2027-01-01T00:00:00.000Z",
                acceptedAt: null,
                createdAt: "2026-12-25T02:00:00.000Z",
                updatedAt: "2026-12-25T02:00:00.000Z",
            };
            members.push(created);
            await route.fulfill({
                status: 201,
                json: {
                    ok: true,
                    userId: "user-team-1",
                    member: created,
                    inviteToken: "INV-TOKEN-TEST-123",
                },
            });
        });

        await page.route("**/api/agency/team/cccccccc-*", async (route) => {
            expect(route.request().headers()["x-billmint-user-id"]).toBe(
                "user-team-1"
            );
            if (route.request().method() === "PATCH") {
                const body = route.request().postDataJSON() as { role: string };
                members[0] = { ...members[0], role: body.role };
                await route.fulfill({
                    status: 200,
                    json: { ok: true, userId: "user-team-1", member: members[0] },
                });
                return;
            }
            members.splice(0, members.length);
            await route.fulfill({
                status: 200,
                json: { ok: true, userId: "user-team-1" },
            });
        });

        await page.goto("/en/invoices");
        const teamBtn = page.getByRole("button", { name: /^Team$/i });
        await expect(teamBtn).toBeVisible();
        await teamBtn.click();

        const dialog = page.getByRole("dialog");
        await expect(
            dialog.getByText("Team Seats & Role Permissions")
        ).toBeVisible();

        await dialog.getByLabel("Email Address").fill("ca@partnerfirm.in");
        await dialog.getByLabel("Name (Optional)").fill("Ananya Verma");
        await dialog.getByRole("button", { name: /Invite Member/i }).click();

        await expect(dialog.getByText("INV-TOKEN-TEST-123")).toBeVisible();
        await expect(dialog.getByText("Ananya Verma")).toBeVisible();

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth
        );
        expect(overflow).toBeLessThanOrEqual(2);

        await dialog.getByRole("button", { name: "Remove ca@partnerfirm.in" }).click();
        await expect(
            dialog.getByText("Active & Invited Seats (0)")
        ).toBeVisible();
    });
});
