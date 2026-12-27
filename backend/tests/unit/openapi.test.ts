import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { app } from "../../src/app.js";

const HOST = "127.0.0.1:3003";
const BACKEND_SPEC = path.resolve(process.cwd(), "docs/openapi.yaml");
const ROOT_SPEC = path.resolve(process.cwd(), "../docs/openapi.yaml");

const HTTP_METHODS = [
    "get",
    "post",
    "put",
    "patch",
    "delete",
    "options",
    "head",
] as const;

type SpecObject = Record<string, unknown>;

function resolvePointer(root: SpecObject, pointer: string): unknown {
    const segments = pointer
        .slice(2)
        .split("/")
        .map((segment) => segment.replace(/~1/g, "/").replace(/~0/g, "~"));
    let current: unknown = root;

    for (const segment of segments) {
        if (
            typeof current !== "object" ||
            current === null ||
            !(segment in current)
        ) {
            return undefined;
        }

        current = (current as Record<string, unknown>)[segment];
    }

    return current;
}

function collectRefs(node: unknown, refs: string[] = []): string[] {
    if (Array.isArray(node)) {
        for (const item of node) {
            collectRefs(item, refs);
        }

        return refs;
    }

    if (typeof node === "object" && node !== null) {
        for (const [key, value] of Object.entries(node)) {
            if (key === "$ref" && typeof value === "string") {
                refs.push(value);

                continue;
            }

            collectRefs(value, refs);
        }
    }

    return refs;
}

function restoreEnvVar(name: string, value: string | undefined): void {
    if (value === undefined) {
        delete process.env[name];

        return;
    }

    process.env[name] = value;
}

describe("KanbanchikKanbanBoard OpenAPI 3.1 & Swagger UI", () => {
    const originalEnv = {
        NODE_ENV: process.env.NODE_ENV,
        ENABLE_SWAGGER: process.env.ENABLE_SWAGGER,
        SWAGGER_SERVER_URL: process.env.SWAGGER_SERVER_URL,
        BACKEND_URL: process.env.BACKEND_URL,
    };

    afterEach(() => {
        restoreEnvVar("NODE_ENV", originalEnv.NODE_ENV);
        restoreEnvVar("ENABLE_SWAGGER", originalEnv.ENABLE_SWAGGER);
        restoreEnvVar("SWAGGER_SERVER_URL", originalEnv.SWAGGER_SERVER_URL);
        restoreEnvVar("BACKEND_URL", originalEnv.BACKEND_URL);
    });

    it("keeps backend/docs/openapi.yaml and root docs/openapi.yaml identical", () => {
        expect(fs.readFileSync(ROOT_SPEC, "utf8")).toBe(
            fs.readFileSync(BACKEND_SPEC, "utf8"),
        );
    });

    it("is a valid OpenAPI 3.1.0 document covering all 66 endpoints with intact refs and schemes", () => {
        const rawSpec = fs.readFileSync(BACKEND_SPEC, "utf8");
        const document = parse(rawSpec) as SpecObject;

        const leakedSecretPattern = new RegExp(
            [
                ["sk", "live", ""].join("_"),
                `${["sk", "test", ""].join("_")}[A-Za-z0-9]{16,}`,
                `${["AI", "za"].join("")}[A-Za-z0-9_-]{20,}`,
                `${["gh", "p_"].join("")}[A-Za-z0-9]{20,}`,
            ].join("|"),
        );

        expect(document.openapi).toBe("3.1.0");
        expect(rawSpec).not.toMatch(leakedSecretPattern);

        for (const ref of collectRefs(document)) {
            expect(ref.startsWith("#/"), `Unexpected ref ${ref}`).toBe(true);
            expect(
                resolvePointer(document, ref),
                `Unresolved $ref: ${ref}`,
            ).toBeDefined();
        }

        const components = (document.components ?? {}) as Record<
            string,
            unknown
        >;
        const securitySchemes = Object.keys(
            (components.securitySchemes ?? {}) as Record<string, unknown>,
        );
        const declaredTags = new Set(
            ((document.tags ?? []) as Array<{ name: string }>).map(
                (tag) => tag.name,
            ),
        );
        const usedTags = new Set<string>();
        const operationIds = new Set<string>();
        const specRoutes = new Set<string>();

        const paths = (document.paths ?? {}) as Record<
            string,
            Record<string, unknown>
        >;

        for (const [routePath, pathItem] of Object.entries(paths)) {
            for (const method of HTTP_METHODS) {
                const operation = pathItem[method] as SpecObject | undefined;

                if (!operation) {
                    continue;
                }

                specRoutes.add(`${method.toUpperCase()} ${routePath}`);

                const operationId = operation.operationId;

                expect(
                    typeof operationId === "string" && operationId.length > 0,
                    `Missing operationId on ${method.toUpperCase()} ${routePath}`,
                ).toBe(true);
                expect(
                    operationIds.has(operationId as string),
                    `Duplicate operationId: ${String(operationId)}`,
                ).toBe(false);

                operationIds.add(operationId as string);

                for (const tag of (operation.tags ?? []) as string[]) {
                    expect(
                        declaredTags.has(tag),
                        `Undeclared tag: ${tag}`,
                    ).toBe(true);

                    usedTags.add(tag);
                }

                for (const requirement of (operation.security ?? []) as Array<
                    Record<string, unknown>
                >) {
                    for (const scheme of Object.keys(requirement)) {
                        expect(
                            securitySchemes.includes(scheme),
                            `Unknown security scheme: ${scheme}`,
                        ).toBe(true);
                    }
                }
            }
        }

        for (const tag of declaredTags) {
            expect(usedTags.has(tag), `Unused tag: ${tag}`).toBe(true);
        }

        expect(specRoutes.size).toBe(66);
    });

    it("redirects /api-docs to /api-docs/ and serves swagger-ui-init.js pointing to /api-docs.json", async () => {
        const redirectResponse = await request(app)
            .get("/api-docs")
            .set("Host", HOST);

        expect(redirectResponse.status).toBe(301);
        expect(redirectResponse.headers.location).toBe("/api-docs/");

        const initResponse = await request(app)
            .get("/api-docs/swagger-ui-init.js")
            .set("Host", HOST);

        expect(initResponse.status).toBe(200);
        expect(initResponse.headers["content-type"]).toContain(
            "application/javascript",
        );
        expect(initResponse.text).toContain('"/api-docs.json"');

        process.env.ENABLE_SWAGGER = "false";

        const disabledResponse = await request(app)
            .get("/api-docs")
            .set("Host", HOST);

        expect(disabledResponse.status).toBe(404);
    });

    it("serves Swagger UI HTML at /api-docs/ with route-scoped CSP", async () => {
        const response = await request(app).get("/api-docs/").set("Host", HOST);

        expect(response.status).toBe(200);
        expect(response.headers["content-type"]).toContain("text/html");
        expect(response.text).toContain("swagger-ui");
        expect(response.headers["content-security-policy"]).toContain(
            "'unsafe-inline'",
        );
    });

    it("serves OpenAPI 3.1.0 JSON at /api-docs.json with SWAGGER_SERVER_URL and BACKEND_URL fallback", async () => {
        delete process.env.SWAGGER_SERVER_URL;
        process.env.BACKEND_URL = "https://backend-kanban.example.com/";

        const fallbackResponse = await request(app)
            .get("/api-docs.json")
            .set("Host", HOST);

        expect(fallbackResponse.status).toBe(200);
        expect(fallbackResponse.body.servers[0].url).toBe(
            "https://backend-kanban.example.com",
        );

        process.env.SWAGGER_SERVER_URL = "https://custom-kanban.example.com/";

        const customResponse = await request(app)
            .get("/api-docs.json")
            .set("Host", HOST);

        expect(customResponse.status).toBe(200);
        expect(customResponse.body.openapi).toBe("3.1.0");
        expect(customResponse.body.servers[0].url).toBe(
            "https://custom-kanban.example.com",
        );
    });

    it("returns 404 when ENABLE_SWAGGER=false or in production by default, and allows explicit opt-in", async () => {
        process.env.ENABLE_SWAGGER = "false";

        const disabledDocsResponse = await request(app)
            .get("/api-docs/")
            .set("Host", HOST);
        const disabledSpecResponse = await request(app)
            .get("/api-docs.json")
            .set("Host", HOST);

        expect(disabledDocsResponse.status).toBe(404);
        expect(disabledSpecResponse.status).toBe(404);

        delete process.env.ENABLE_SWAGGER;
        process.env.NODE_ENV = "production";

        const productionDocsResponse = await request(app)
            .get("/api-docs/")
            .set("Host", HOST);
        const productionSpecResponse = await request(app)
            .get("/api-docs.json")
            .set("Host", HOST);

        expect(productionDocsResponse.status).toBe(404);
        expect(productionSpecResponse.status).toBe(404);

        process.env.ENABLE_SWAGGER = "true";

        const enabledSpecResponse = await request(app)
            .get("/api-docs.json")
            .set("Host", HOST);

        expect(enabledSpecResponse.status).toBe(200);
    });

    it("preserves strict default Helmet CSP on non-docs routes", async () => {
        const response = await request(app)
            .get("/nonexistent-csp-check")
            .set("Host", HOST);

        expect(response.status).toBe(404);

        const csp = response.headers["content-security-policy"] ?? "";
        const scriptSrc = csp
            .split(";")
            .map((part) => part.trim())
            .find((part) => part.startsWith("script-src "));

        expect(scriptSrc).toBe("script-src 'self'");
        expect(scriptSrc).not.toContain("'unsafe-inline'");
    });
});
