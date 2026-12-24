import { expect, test } from "@playwright/test";

test("Google sign-in can start during a slow session check and retry after an error", async ({
    page,
}) => {
    let attempts = 0;
    let releaseSession!: () => void;
    const pending = new Promise<void>((resolve) => {
        releaseSession = resolve;
    });
    await page.route("**/api/auth/get-session*", async (route) => {
        await pending;
        const session =
            attempts === 2
                ? {
                      user: { email: "buyer@example.com" },
                      session: { id: "test" },
                  }
                : null;
        await route.fulfill({ json: session });
    });
    await page.route("**/api/auth/sign-in/social", async (route) => {
        const body = route.request().postDataJSON();
        expect(body.provider).toBe("google");
        expect(new URL(body.callbackURL).searchParams.get("billmintPro")).toBe(
            "agency"
        );
        if (++attempts === 1) {
            await route.fulfill({
                status: 400,
                json: { message: "Unavailable" },
            });
        } else {
            await route.fulfill({
                json: { redirect: true, url: body.callbackURL },
            });
        }
    });
    const started = page.waitForRequest("**/api/auth/get-session*");
    await page.goto("/en/pricing");
    await started;
    await page.getByRole("button", { name: "Join Agency Waitlist" }).click();
    const google = page.getByRole("button", { name: "Continue with Google" });
    await google.click();
    await expect.poll(() => attempts).toBe(1);
    releaseSession();
    await google.click();
    await expect.poll(() => attempts).toBe(2);
    await expect(page).toHaveURL(/\/pricing$/);
    await expect(page.getByLabel("Work email")).toHaveValue(
        "buyer@example.com"
    );
});
