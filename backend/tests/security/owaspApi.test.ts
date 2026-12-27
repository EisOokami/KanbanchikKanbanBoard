import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../../src/app.js";

const HOST = "127.0.0.1:3003";

describe("Kanbanchik API middleware, negative & OWASP security tests", () => {
    it("sets Helmet security headers and hides X-Powered-By", async () => {
        const response = await request(app)
            .get("/nonexistent")
            .set("Host", HOST);

        expect(response.headers["x-powered-by"]).toBeUndefined();
        expect(response.headers["x-content-type-options"]).toBe("nosniff");
        expect(response.headers["x-frame-options"]).toBeDefined();
        expect(response.status).toBe(404);
    });

    it("rejects unauthorized Host headers", async () => {
        const response = await request(app)
            .get("/projects")
            .set("Host", "evil.example.com");

        expect(response.status).toBe(403);
    });

    it("returns 400 on malformed JSON without leaking stack traces", async () => {
        const response = await request(app)
            .post("/auth/login")
            .set("Host", HOST)
            .set("Content-Type", "application/json")
            .send("{bad json");

        expect(response.status).toBe(400);
        expect(JSON.stringify(response.body)).not.toMatch(/at\s+\w+\s+\(/);
    });

    it("rejects oversized JSON payloads (> 100kb) with 413", async () => {
        const oversizedPayload = JSON.stringify({ data: "x".repeat(120_000) });
        const response = await request(app)
            .post("/auth/login")
            .set("Host", HOST)
            .set("Content-Type", "application/json")
            .send(oversizedPayload);

        expect(response.status).toBe(413);
    });

    it("blocks unsigned, expired, or path-traversal requests to /files/:name with 404", async () => {
        const unsignedResponse = await request(app)
            .get("/files/secret.png")
            .set("Host", HOST);

        expect(unsignedResponse.status).toBe(404);

        const traversalResponse = await request(app)
            .get(
                `/files/..%2F..%2Fpackage.json?exp=9999999999&sig=${"a".repeat(64)}`,
            )
            .set("Host", HOST);

        expect(traversalResponse.status).toBe(404);
    });

    it("blocks unauthenticated access to protected endpoints", async () => {
        const projectsResponse = await request(app)
            .get("/projects")
            .set("Host", HOST);
        const profileResponse = await request(app)
            .get("/users/me")
            .set("Host", HOST);

        expect(projectsResponse.status).toBe(401);
        expect(profileResponse.status).toBe(401);
    });

    it("rejects invalid JWT Bearer tokens cleanly with 401", async () => {
        const invalidHeader = Buffer.from(
            JSON.stringify({ alg: "HS256" }),
        ).toString("base64url");
        const invalidToken = `${invalidHeader}.invalid.sig`;

        const response = await request(app)
            .get("/users/me")
            .set("Host", HOST)
            .set("Authorization", `Bearer ${invalidToken}`);

        expect(response.status).toBe(401);
    });
});
