import { describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import type { NextFunction, Request, Response } from "express";
import { generateCsrfToken, verifyCsrfToken } from "../../src/utils/csrf.js";
import { fileUrl, verifyFileRequest } from "../../src/utils/files.js";
import {
    issueCsrfCookie,
    verifyCsrf,
} from "../../src/middlewares/csrf.middleware.js";
import { securityAudit } from "../../src/middlewares/securityAudit.middleware.js";
import {
    checkInviteQuota,
    escapeHtml,
    invitationFooter,
} from "../../src/utils/invitations.js";
import { pool } from "../../src/db/pool.js";

function createMockResponse() {
    const cookies = new Map<string, unknown>();
    const headers = new Map<string, string>();

    const response = Object.assign(new EventEmitter(), {
        statusCode: 200,
        body: undefined as unknown,
        cookie: (key: string, value: unknown) => cookies.set(key, value),
        setHeader: (key: string, value: string) =>
            headers.set(key.toLowerCase(), value),
        status(code: number) {
            this.statusCode = code;

            return this;
        },
        json(payload: unknown) {
            this.body = payload;

            return this;
        },
    });

    return {
        response: response as unknown as Response & {
            statusCode: number;
            body: unknown;
        },
        cookies,
        headers,
    };
}

describe("Kanbanchik security utilities & middleware", () => {
    it("generates and verifies signed CSRF tokens and rejects malformed inputs", () => {
        const token = generateCsrfToken();

        expect(verifyCsrfToken(token)).toBe(true);
        expect(verifyCsrfToken(undefined)).toBe(false);
        expect(verifyCsrfToken("invalid")).toBe(false);
        expect(verifyCsrfToken(".")).toBe(false);
        expect(verifyCsrfToken(".abc")).toBe(false);
        expect(verifyCsrfToken("abc.")).toBe(false);

        const [rawToken, signature] = token.split(".");

        expect(signature).toBeDefined();

        if (!signature) {
            return;
        }

        const tamperedSignature = `${signature.slice(0, -1)}${signature.endsWith("a") ? "b" : "a"}`;

        expect(verifyCsrfToken(`${rawToken}.${tamperedSignature}`)).toBe(false);
        expect(verifyCsrfToken(`${rawToken}.short`)).toBe(false);
    });

    it("signs and verifies time-limited file URLs and blocks traversal/expiry/tampering", () => {
        expect(fileUrl(null)).toBeNull();
        expect(fileUrl("https://cdn.example.com/a.png")).toBe(
            "https://cdn.example.com/a.png",
        );
        expect(fileUrl("/files/../secret.txt")).toBeNull();

        const signedUrl = fileUrl("/files/avatar-123.png");

        expect(signedUrl).not.toBeNull();

        if (!signedUrl) {
            return;
        }

        const parsed = new URL(signedUrl);
        const expires = parsed.searchParams.get("exp");
        const signature = parsed.searchParams.get("sig");

        expect(expires).not.toBeNull();
        expect(signature).not.toBeNull();

        if (!expires || !signature) {
            return;
        }

        expect(verifyFileRequest("avatar-123.png", expires, signature)).toBe(
            true,
        );
        expect(verifyFileRequest("other-file.png", expires, signature)).toBe(
            false,
        );
        expect(verifyFileRequest("../secret.txt", expires, signature)).toBe(
            false,
        );
        expect(verifyFileRequest("avatar-123.png", "1000", signature)).toBe(
            false,
        );
        expect(verifyFileRequest("avatar-123.png", expires, "deadbeef")).toBe(
            false,
        );
        expect(
            verifyFileRequest("avatar-123.png", "not-digits", signature),
        ).toBe(false);
    });

    it("issues CSRF cookies and enforces double-submit on unsafe methods", () => {
        const { response, cookies } = createMockResponse();
        let nextCalled = false;

        issueCsrfCookie({ cookies: {} } as unknown as Request, response, () => {
            nextCalled = true;
        });

        expect(nextCalled).toBe(true);

        const token = cookies.get("csrfToken") as string;

        expect(verifyCsrfToken(token)).toBe(true);

        let safeMethodAllowed = false;

        verifyCsrf(
            { method: "GET", cookies: {}, headers: {} } as unknown as Request,
            createMockResponse().response,
            () => {
                safeMethodAllowed = true;
            },
        );

        expect(safeMethodAllowed).toBe(true);

        const failedResponse = createMockResponse();

        verifyCsrf(
            {
                method: "DELETE",
                cookies: {},
                headers: {},
                log: { warn: () => undefined },
            } as unknown as Request,
            failedResponse.response,
            (() => {
                throw new Error("should not call next");
            }) as NextFunction,
        );

        expect(failedResponse.response.statusCode).toBe(403);

        let validPostAllowed = false;

        verifyCsrf(
            {
                method: "POST",
                cookies: { csrfToken: token },
                headers: { "x-csrf-token": token },
                log: { warn: () => undefined },
            } as unknown as Request,
            createMockResponse().response,
            () => {
                validPostAllowed = true;
            },
        );

        expect(validPostAllowed).toBe(true);
    });

    it("enforces daily invite quota and returns 429 with Retry-After", async () => {
        const spy = vi.spyOn(pool, "execute");

        try {
            const zeroCountResponse = createMockResponse();
            const zeroAllowed = await checkInviteQuota(
                zeroCountResponse.response,
                1,
                0,
            );

            expect(zeroAllowed).toBe(true);

            spy.mockResolvedValueOnce([[{ sent: 10 }], []] as any);

            const underLimitResponse = createMockResponse();
            const underLimitAllowed = await checkInviteQuota(
                underLimitResponse.response,
                1,
                2,
            );

            expect(underLimitAllowed).toBe(true);

            spy.mockResolvedValueOnce([[{ sent: 50 }], []] as any);

            const overLimitResponse = createMockResponse();
            const overLimitAllowed = await checkInviteQuota(
                overLimitResponse.response,
                1,
                1,
            );

            expect(overLimitAllowed).toBe(false);
            expect(overLimitResponse.response.statusCode).toBe(429);
            expect(overLimitResponse.headers.get("retry-after")).toBe("86400");
        } finally {
            spy.mockRestore();
        }
    });

    it("escapes HTML special characters and renders invitationFooter safely", async () => {
        expect(escapeHtml(`<script>alert("x" & 'y')</script>`)).toBe(
            "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;",
        );

        const spy = vi.spyOn(pool, "execute");

        try {
            spy.mockResolvedValueOnce([
                [{ name: "Alice", surname: "<Admin>" }],
                [],
            ] as any);

            const foundHtml = await invitationFooter(1, `Board & "Team"`);

            expect(foundHtml).toContain("Alice &lt;Admin&gt;");
            expect(foundHtml).toContain("Board &amp; &quot;Team&quot;");

            spy.mockResolvedValueOnce([[], []] as any);

            const fallbackHtml = await invitationFooter(999, "Demo");

            expect(fallbackHtml).toContain("A Kanbanchik user");
        } finally {
            spy.mockRestore();
        }
    });

    it("flags suspicious payloads in securityAudit without blocking", () => {
        const loggedEntries: unknown[] = [];
        const mockRequest = {
            query: { q: "1' OR 1=1 --" },
            body: { title: "<script>alert(1)</script>" },
            path: "/projects/../etc/passwd",
            method: "POST",
            ip: "127.0.0.1",
            get: () => "sqlmap/1.8",
            log: { warn: (entry: unknown) => loggedEntries.push(entry) },
        } as unknown as Request & { flaggedSuspicious?: boolean };
        let passed = false;

        securityAudit()(mockRequest, createMockResponse().response, () => {
            passed = true;
        });

        expect(passed).toBe(true);
        expect(mockRequest.flaggedSuspicious).toBe(true);
        expect(loggedEntries.length).toBeGreaterThan(0);
    });
});
