import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        environment: "node",
        globals: false,
        include: ["tests/**/*.test.ts"],
        exclude: ["tests/integration/**/*.test.ts", "node_modules/**", "dist/**"],
        setupFiles: ["./tests/setup/testEnv.ts"],
        testTimeout: 15000,
        coverage: {
            provider: "v8",
            reporter: ["text", "json-summary", "html"],
            reportsDirectory: "./coverage",
            include: [
                "src/services/emailCrypto.service.ts",
                "src/config/emailEncryption.ts",
                "src/utils/csrf.ts",
                "src/utils/files.ts",
                "src/utils/invitations.ts",
                "src/middlewares/csrf.middleware.ts",
                "src/middlewares/securityAudit.middleware.ts",
            ],
            thresholds: {
                lines: 80,
                statements: 80,
                functions: 80,
                branches: 75,
            },
        },
    },
});
