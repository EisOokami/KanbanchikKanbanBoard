import { expect, test } from "@playwright/test";

test.describe("KanbanchikKanbanBoard E2E (desktop 1280x800)", () => {
    test("renders desktop landing/signIn page without MobileBlock", async ({
        page,
    }) => {
        const response = await page.goto("/signIn");

        expect(response?.status()).toBeLessThan(400);
        await expect(
            page.locator('input[type="email"], input[name="email"]').first(),
        ).toBeVisible();
        await expect(
            page.locator('input[type="password"]').first(),
        ).toBeVisible();
    });

    test("renders signUp and forgotPassword pages", async ({ page }) => {
        await page.goto("/signUp");

        await expect(
            page.locator('input[type="email"], input[name="email"]').first(),
        ).toBeVisible();

        await page.goto("/forgotPassword");

        await expect(
            page.locator('input[type="email"], input[name="email"]').first(),
        ).toBeVisible();
    });

    test("redirects unauthenticated users from protected workspace routes to /signIn", async ({
        page,
    }) => {
        await page.goto("/overview");

        await expect(page).toHaveURL(/\/signIn/);

        await page.goto("/tasks");

        await expect(page).toHaveURL(/\/signIn/);
    });

    test("renders /privacy and /terms legal pages cleanly", async ({
        page,
    }) => {
        const privacyResponse = await page.goto("/privacy");

        expect(privacyResponse?.status()).toBe(200);
        await expect(page.locator("body")).toContainText(/privacy|prywatno/i);

        const termsResponse = await page.goto("/terms");

        expect(termsResponse?.status()).toBe(200);
        await expect(page.locator("body")).toContainText(/terms|regulamin/i);
    });
});
