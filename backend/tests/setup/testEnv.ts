import crypto from "node:crypto";

const setDefault = (key: string, value: string) => {
    if (!process.env[key]) {
        process.env[key] = value;
    }
};

process.env.VITEST = "true";
process.env.NODE_ENV = process.env.NODE_ENV || "test";
setDefault("PORT", "3003");
setDefault("HOSTS", "localhost,127.0.0.1,localhost:3003,127.0.0.1:3003");
setDefault("CORS_URLS", "http://127.0.0.1:3300,http://localhost:3300");
setDefault("FRONTEND_URL", "http://127.0.0.1:3300");
setDefault("BACKEND_URL", "http://127.0.0.1:3003");
setDefault("CSRF_SECRET", crypto.randomBytes(32).toString("hex"));
setDefault("FILE_URL_SECRET", crypto.randomBytes(32).toString("hex"));
setDefault("JWT_ACCESS_SECRET", crypto.randomBytes(32).toString("hex"));
setDefault("JWT_REFRESH_SECRET", crypto.randomBytes(32).toString("hex"));
setDefault("LOGIN_CODE_SECRET", crypto.randomBytes(32).toString("hex"));
setDefault("DELETION_CODE_SECRET", crypto.randomBytes(32).toString("hex"));
setDefault("TRANSFER_CODE_SECRET", crypto.randomBytes(32).toString("hex"));
setDefault("MFA_ENCRYPTION_KEY", crypto.randomBytes(32).toString("base64"));
setDefault(
    "GOOGLE_CLIENT_ID",
    "test-google-client-id.apps.googleusercontent.com",
);
setDefault("GOOGLE_CLIENT_SECRET", crypto.randomBytes(32).toString("hex"));
setDefault("GOOGLE_REDIRECT_URI", "http://127.0.0.1:3003/auth/google/callback");
setDefault(
    "EMAIL_ENCRYPTION_KEYS",
    `1:${crypto.randomBytes(32).toString("base64")}`,
);
setDefault("EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION", "1");
setDefault("EMAIL_BLIND_INDEX_KEY", crypto.randomBytes(32).toString("base64"));
setDefault("EMAIL_USER", "noreply@example.test");
setDefault("EMAIL_PASSWORD", crypto.randomBytes(16).toString("hex"));
setDefault("DB_HOST", "127.0.0.1");
setDefault("DB_PORT", "33308");
setDefault("DB_USER", "test");
setDefault("DB_PASSWORD", "test");
setDefault("DB_NAME", "kanban_test");
setDefault("LOG_LEVEL", "silent");
setDefault("TERMS_VERSION", "2026-01");
setDefault("PRIVACY_VERSION", "2026-01");
setDefault("RETENTION_CLEANUP", "false");
