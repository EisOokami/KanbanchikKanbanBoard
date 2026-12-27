import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        environment: "node",
        globals: false,
        include: ["tests/integration/**/*.test.ts"],
        setupFiles: ["./tests/setup/testEnv.ts"],
        testTimeout: 30000,
        hookTimeout: 30000,
        pool: "forks",
        maxWorkers: 1,
    },
});
