import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Express, NextFunction, Request, Response } from "express";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { parse } from "yaml";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SPEC_PATH = path.resolve(__dirname, "../../docs/openapi.yaml");

export interface OpenApiServer {
    url: string;
    description?: string;
}

export interface OpenApiDocument {
    openapi: string;
    info: Record<string, unknown>;
    servers?: OpenApiServer[];
    tags?: Array<{ name: string; description?: string }>;
    paths?: Record<string, Record<string, unknown>>;
    components?: Record<string, unknown>;
    [key: string]: unknown;
}

let cachedBaseSpec: OpenApiDocument | null = null;

function loadBaseSpec(): OpenApiDocument {
    if (cachedBaseSpec !== null) {
        return cachedBaseSpec;
    }

    const raw = fs.readFileSync(SPEC_PATH, "utf8");
    const parsed: unknown = parse(raw);

    if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed)
    ) {
        throw new Error("OpenAPI specification must be a YAML mapping object");
    }

    cachedBaseSpec = parsed as OpenApiDocument;

    return cachedBaseSpec;
}

export function isSwaggerEnabled(): boolean {
    const raw = process.env.ENABLE_SWAGGER?.trim().toLowerCase();

    if (raw === "true") {
        return true;
    }

    if (raw === "false") {
        return false;
    }

    return process.env.NODE_ENV !== "production";
}

function parseConfiguredServerUrl(): string | null {
    const raw = (
        process.env.SWAGGER_SERVER_URL ?? process.env.BACKEND_URL
    )?.trim();

    if (!raw) {
        return null;
    }

    try {
        const parsed = new URL(raw);

        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            return null;
        }

        return raw.replace(/\/+$/, "");
    } catch {
        return null;
    }
}

export function buildRuntimeOpenApiDocument(): OpenApiDocument {
    const document = structuredClone(loadBaseSpec());
    const configuredUrl = parseConfiguredServerUrl();

    if (configuredUrl) {
        const existingServers = Array.isArray(document.servers)
            ? document.servers
            : [];
        const deduplicated = existingServers.filter(
            (server) => server.url.replace(/\/+$/, "") !== configuredUrl,
        );

        document.servers = [
            { url: configuredUrl, description: "Configured server" },
            ...deduplicated,
        ];
    }

    return document;
}

function swaggerGateMiddleware(
    _req: Request,
    _res: Response,
    next: NextFunction,
): void {
    if (!isSwaggerEnabled()) {
        next("route");

        return;
    }

    next();
}

function swaggerCspMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
): void {
    const configuredUrl = parseConfiguredServerUrl();
    const connectSrc: string[] = ["'self'"];

    if (configuredUrl) {
        connectSrc.push(new URL(configuredUrl).origin);
    }

    const csp = helmet.contentSecurityPolicy({
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", "data:"],
            connectSrc,
            upgradeInsecureRequests:
                process.env.NODE_ENV === "production" ? [] : null,
        },
    });

    csp(req, res, next);
}

export function registerSwaggerDocs(app: Express): void {
    app.get("/api-docs.json", swaggerGateMiddleware, (_req, res) => {
        res.setHeader("Cache-Control", "no-store");
        res.json(buildRuntimeOpenApiDocument());
    });

    app.get("/api-docs", swaggerGateMiddleware, (req, res, next) => {
        const [pathname = "", query] = req.originalUrl.split("?");

        if (pathname === "/api-docs") {
            res.redirect(301, query ? `/api-docs/?${query}` : "/api-docs/");

            return;
        }

        next();
    });

    const setupHandler = swaggerUi.setup(null, {
        customCss: "",
        swaggerOptions: {
            url: "/api-docs.json",
            persistAuthorization: true,
        },
        customSiteTitle: "KanbanchikKanbanBoard API Docs",
    });

    app.use(
        "/api-docs",
        (req: Request, res: Response, next: NextFunction) => {
            if (!isSwaggerEnabled()) {
                next();

                return;
            }

            swaggerCspMiddleware(req, res, next);
        },
        ...swaggerUi.serve.map((handler) => {
            return (req: Request, res: Response, next: NextFunction) => {
                if (!isSwaggerEnabled()) {
                    next();

                    return;
                }

                handler(req, res, next);
            };
        }),
        (req: Request, res: Response, next: NextFunction) => {
            if (!isSwaggerEnabled()) {
                next();

                return;
            }

            setupHandler(req, res, next);
        },
    );
}
