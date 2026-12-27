import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

const { mockPoolExecute, mockConnectionExecute, mockConnection } = vi.hoisted(
    () => {
        const mockPoolExecute = vi.fn();
        const mockConnectionExecute = vi.fn();
        const mockConnection = {
            beginTransaction: vi.fn(),
            commit: vi.fn(),
            rollback: vi.fn(),
            execute: mockConnectionExecute,
            release: vi.fn(),
        };

        return { mockPoolExecute, mockConnectionExecute, mockConnection };
    },
);

vi.mock("../../src/db/pool.js", () => ({
    pool: {
        execute: mockPoolExecute,
        getConnection: vi.fn(async () => mockConnection),
    },
}));

import {
    addTaskSubtasks,
    createTaskComment,
    deleteTaskComment,
    moveTask,
    updateTask,
} from "../../src/controllers/tasks.controller.js";

function makeResponse() {
    let statusCode = 200;
    let body: unknown;

    const response = {
        status(code: number) {
            statusCode = code;

            return this;
        },
        json(payload: unknown) {
            body = payload;

            return this;
        },
        get statusCode() {
            return statusCode;
        },
        get body() {
            return body;
        },
    };

    return response as unknown as Response & {
        statusCode: number;
        body: unknown;
    };
}

const silentLog = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
};

describe("Kanbanchik audit bug regressions (tasks & invite HTML escaping)", () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });

    it("Bug 1: moveTask allows same-column reorder even when column is at WIP limit", async () => {
        mockPoolExecute.mockImplementation(async (sql: string) => {
            if (
                String(sql).includes("FROM columns c") &&
                String(sql).includes("wip_limit")
            ) {
                return [
                    [
                        {
                            id: 10,
                            name: "Doing",
                            wip_limit: 2,
                            task_count: 2,
                            project_id: 1,
                            current_column_id: 10,
                        },
                    ],
                    [],
                ];
            }

            if (String(sql).includes("UPDATE tasks t")) {
                return [{ affectedRows: 1 }, []];
            }

            if (
                String(sql).includes("FROM tasks") &&
                String(sql).includes("current_column_id")
            ) {
                return [[{ column_id: 10 }], []];
            }

            return [[{ column_id: 10, id: 5, project_id: 1 }], []];
        });

        const response = makeResponse();

        await moveTask(
            {
                user: { id: 1 },
                params: { id: "5" },
                body: { columnId: 10, position: 150 },
                log: silentLog,
            } as unknown as Request,
            response,
        );

        expect(response.statusCode).not.toBe(409);
    });

    it("Bug 2: updateTask rejects moving task to a columnId outside task.project_id", async () => {
        mockPoolExecute.mockImplementation(async (sql: string) => {
            if (
                String(sql).includes("FROM tasks t") &&
                String(sql).includes("SELECT t.id")
            ) {
                return [[{ id: 5, project_id: 1, column_id: 10 }], []];
            }

            if (
                String(sql).includes("FROM columns c") &&
                String(sql).includes("wip_limit")
            ) {
                return [[], []];
            }

            return [{ affectedRows: 1 }, []];
        });

        const response = makeResponse();

        await updateTask(
            {
                user: { id: 1 },
                params: { id: "5" },
                body: {
                    title: "Moved",
                    priority: "medium",
                    description: "desc",
                    showProgress: false,
                    taskId: 5,
                    columnId: 99,
                    categories: [],
                    labels: [],
                    subtasks: [],
                    newSubtasks: [],
                    members: [
                        {
                            id: 1,
                            name: "Alice",
                            surname: "Admin",
                            role: "owner",
                            color: "#cccccc",
                            status: "active",
                        },
                    ],
                },
                log: silentLog,
            } as unknown as Request,
            response,
        );

        expect([400, 403, 404, 409]).toContain(response.statusCode);

        const updateCalled = mockPoolExecute.mock.calls.some((call) =>
            String(call[0]).trim().startsWith("UPDATE tasks"),
        );

        expect(updateCalled).toBe(false);
    });

    it("Bug 3: createTaskComment binds all 4 SQL placeholders", async () => {
        mockPoolExecute
            .mockResolvedValueOnce([[{ id: 5, project_id: 1 }], []])
            .mockResolvedValueOnce([{ insertId: 42, affectedRows: 1 }, []]);

        const response = makeResponse();

        await createTaskComment(
            {
                user: { id: 7 },
                params: { id: "5" },
                body: { content: "Hello" },
                log: silentLog,
            } as unknown as Request,
            response,
        );

        const firstCall = mockPoolExecute.mock.calls[0];

        expect(firstCall).toBeDefined();

        if (!firstCall) {
            return;
        }

        const [sql, params] = firstCall;
        const placeholders = (String(sql).match(/\?/g) ?? []).length;

        expect(params.length).toBe(placeholders);
        expect(placeholders).toBe(4);
    });

    it("Bug 4: deleteTaskComment SQL has comma after c.project_id, 6 bound params, and allows admin moderator", async () => {
        mockPoolExecute
            .mockResolvedValueOnce([
                [{ id: 5, project_id: 1, can_moderate: 1 }],
                [],
            ])
            .mockResolvedValueOnce([[{ id: 88, user_id: 999 }], []])
            .mockResolvedValueOnce([{ affectedRows: 1 }, []]);

        const response = makeResponse();

        await deleteTaskComment(
            {
                user: { id: 7 },
                params: { id: "5", commentId: "88" },
                log: silentLog,
            } as unknown as Request,
            response,
        );

        const firstCall = mockPoolExecute.mock.calls[0];

        expect(firstCall).toBeDefined();

        if (!firstCall) {
            return;
        }

        const [sql, params] = firstCall;
        const placeholders = (String(sql).match(/\?/g) ?? []).length;

        expect(String(sql)).toMatch(/c\.project_id\s*,/);
        expect(params.length).toBe(placeholders);
        expect(placeholders).toBe(6);
        expect(response.statusCode).toBe(200);
    });

    it("Bug 5: addTaskSubtasks runs SELECT ... FOR UPDATE on transaction connection, not pool", async () => {
        mockConnectionExecute.mockResolvedValueOnce([[], []]);

        const response = makeResponse();

        await addTaskSubtasks(
            {
                user: { id: 7 },
                params: { id: "5" },
                body: { subtasks: [{ title: "Step 1" }] },
                log: silentLog,
            } as unknown as Request,
            response,
        );

        const poolForUpdate = mockPoolExecute.mock.calls.some((call) =>
            String(call[0]).includes("FOR UPDATE"),
        );
        const connectionForUpdate = mockConnectionExecute.mock.calls.some(
            (call) => String(call[0]).includes("FOR UPDATE"),
        );

        expect(poolForUpdate).toBe(false);
        expect(connectionForUpdate).toBe(true);
    });

    it("Bug 6: invite email HTML escapes username and project name in invites/projects controllers", () => {
        const invitationsUtils = readFileSync(
            path.resolve(process.cwd(), "src/utils/invitations.ts"),
            "utf8",
        );
        const invitesController = readFileSync(
            path.resolve(
                process.cwd(),
                "src/controllers/invites.controller.ts",
            ),
            "utf8",
        );
        const projectsController = readFileSync(
            path.resolve(
                process.cwd(),
                "src/controllers/projects.controller.ts",
            ),
            "utf8",
        );

        expect(invitationsUtils).toMatch(/export\s+const\s+escapeHtml/);
        expect(invitesController).toContain("escapeHtml(");
        expect(projectsController).toContain("escapeHtml(");
        expect(invitesController).not.toMatch(
            /Hello <strong>\$\{username\}<\/strong>/,
        );
        expect(projectsController).not.toMatch(
            /Hello <strong>\$\{username\}<\/strong>/,
        );
    });
});
