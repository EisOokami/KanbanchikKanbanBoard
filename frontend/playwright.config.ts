import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
    testDir: "./tests/e2e",
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI
        ? [["html", { open: "never" }], ["list"]]
        : [["list"]],
    use: {
        baseURL: process.env.E2E_BASE_URL || "http://127.0.0.1:3300",
        viewport: { width: 1280, height: 800 },
        trace: "on-first-retry",
        screenshot: "only-on-failure",
    },
    projects: [
        {
            name: "chromium",
            use: {
                ...devices["Desktop Chrome"],
                viewport: { width: 1280, height: 800 },
            },
        },
    ],
});
