import { readFileSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import mysql from "mysql2/promise";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { pool } from "../../src/db/pool.js";
import {
    createEmailLookupHash,
    decryptEmail,
    encryptEmail,
} from "../../src/services/emailCrypto.service.js";
import {
    createTaskComment,
    deleteTaskComment,
    moveTask,
    updateTask,
} from "../../src/controllers/tasks.controller.js";
import { runEmailKeyRotation } from "../../src/cli/rotateEmailKeys.js";
import { resetEmailEncryptionConfigCache } from "../../src/config/emailEncryption.js";
import type { Request, Response } from "express";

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

function splitMysqlScriptWithDelimiter(sql: string): string[] {
    const lines = sql.split(/\r?\n/);
    let delimiter = ";";
    const statements: string[] = [];
    let buffer = "";

    for (const line of lines) {
        const trimmed = line.trim();

        if (trimmed.toUpperCase().startsWith("DELIMITER ")) {
            delimiter = trimmed.slice("DELIMITER ".length).trim();

            continue;
        }

        buffer += `${line}\n`;

        if (trimmed.endsWith(delimiter)) {
            const statement = buffer.trim().slice(0, -delimiter.length).trim();

            if (statement) {
                statements.push(statement);
            }

            buffer = "";
        }
    }

    const tail = buffer.trim();

    if (tail) {
        statements.push(tail);
    }

    return statements;
}

beforeAll(async () => {
    const dbHost = process.env.DB_HOST || "127.0.0.1";
    const dbPort = Number(process.env.DB_PORT || 33308);
    const dbName = process.env.DB_NAME || "kanban_test";

    let connection: mysql.Connection | undefined;

    for (let attempt = 0; attempt < 40; attempt++) {
        try {
            connection = await mysql.createConnection({
                host: dbHost,
                port: dbPort,
                user: process.env.DB_USER || "test",
                password: process.env.DB_PASSWORD || "test",
                database: dbName,
                multipleStatements: true,
            });

            break;
        } catch {
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
    }

    if (!connection) {
        throw new Error(
            `MariaDB not reachable at ${dbHost}:${dbPort}/${dbName}`,
        );
    }

    const sqlPath = path.join(process.cwd(), "database/database.sql");
    const schema = readFileSync(sqlPath, "utf8")
        .replace(
            /CREATE DATABASE IF NOT EXISTS `kanbanchik_board`[\s\S]*?;/i,
            "",
        )
        .replace(/USE `kanbanchik_board`;/i, "");

    const statements = splitMysqlScriptWithDelimiter(schema);

    for (const statement of statements) {
        await connection.query(statement);
    }

    await connection.query("SET FOREIGN_KEY_CHECKS = 0");
    await connection.query("TRUNCATE TABLE comments");
    await connection.query("TRUNCATE TABLE tasks");
    await connection.query("TRUNCATE TABLE columns");
    await connection.query("TRUNCATE TABLE project_members");
    await connection.query("TRUNCATE TABLE projects");
    await connection.query("TRUNCATE TABLE users");
    await connection.query("SET FOREIGN_KEY_CHECKS = 1");

    await connection.end();
});

afterAll(async () => {
    await pool.end();
});

describe("KanbanchikKanbanBoard live MariaDB 11.8 integration", () => {
    it("enforces UNIQUE email_lookup_hash, RBAC/WIP rules, comment moderation, and sp_rebalance_column", async () => {
        const ownerEmail = `owner-${crypto.randomUUID()}@kanban.test`;
        const memberEmail = `member-${crypto.randomUUID()}@kanban.test`;
        const encryptedOwner = encryptEmail(ownerEmail, {
            table: "users",
            column: "email",
        });
        const encryptedMember = encryptEmail(memberEmail, {
            table: "users",
            column: "email",
        });

        const [ownerResult] = await pool.execute<mysql.ResultSetHeader>(
            `
                INSERT INTO users (
                    name,
                    surname,
                    email_ciphertext,
                    email_nonce,
                    email_auth_tag,
                    email_key_version,
                    email_lookup_hash,
                    terms_accepted_at,
                    terms_version,
                    privacy_accepted_at,
                    privacy_version
                )
                VALUES ('Owner', 'One', ?, ?, ?, ?, ?, NOW(), '2026-01', NOW(), '2026-01')
            `,
            [
                encryptedOwner.ciphertext,
                encryptedOwner.nonce,
                encryptedOwner.authTag,
                encryptedOwner.keyVersion,
                encryptedOwner.lookupHash,
            ],
        );
        const ownerId = ownerResult.insertId;

        const encryptedDuplicate = encryptEmail(ownerEmail.toUpperCase(), {
            table: "users",
            column: "email",
        });

        await expect(
            pool.execute(
                `
                    INSERT INTO users (
                        name,
                        surname,
                        email_ciphertext,
                        email_nonce,
                        email_auth_tag,
                        email_key_version,
                        email_lookup_hash,
                        terms_accepted_at,
                        terms_version,
                        privacy_accepted_at,
                        privacy_version
                    )
                    VALUES ('Dup', 'One', ?, ?, ?, ?, ?, NOW(), '2026-01', NOW(), '2026-01')
                `,
                [
                    encryptedDuplicate.ciphertext,
                    encryptedDuplicate.nonce,
                    encryptedDuplicate.authTag,
                    encryptedDuplicate.keyVersion,
                    encryptedDuplicate.lookupHash,
                ],
            ),
        ).rejects.toThrow();

        const [memberResult] = await pool.execute<mysql.ResultSetHeader>(
            `
                INSERT INTO users (
                    name,
                    surname,
                    email_ciphertext,
                    email_nonce,
                    email_auth_tag,
                    email_key_version,
                    email_lookup_hash,
                    terms_accepted_at,
                    terms_version,
                    privacy_accepted_at,
                    privacy_version
                )
                VALUES ('Member', 'Two', ?, ?, ?, ?, ?, NOW(), '2026-01', NOW(), '2026-01')
            `,
            [
                encryptedMember.ciphertext,
                encryptedMember.nonce,
                encryptedMember.authTag,
                encryptedMember.keyVersion,
                encryptedMember.lookupHash,
            ],
        );
        const memberId = memberResult.insertId;

        const slug = `proj-${crypto.randomBytes(4).toString("hex")}`;
        const [projectResult] = await pool.execute<mysql.ResultSetHeader>(
            `
                INSERT INTO projects (name, slug, icon, owner_id)
                VALUES ('Board A', ?, '📋', ?)
            `,
            [slug, ownerId],
        );
        const projectId = projectResult.insertId;

        await pool.execute(
            `
                INSERT INTO project_members (project_id, user_id, role)
                VALUES (?, ?, 'owner'), (?, ?, 'member')
            `,
            [projectId, ownerId, projectId, memberId],
        );

        const [firstColumnResult] = await pool.execute<mysql.ResultSetHeader>(
            `
                INSERT INTO columns (project_id, name, position, wip_limit)
                VALUES (?, 'Todo', 1, 1)
            `,
            [projectId],
        );
        const [secondColumnResult] = await pool.execute<mysql.ResultSetHeader>(
            `
                INSERT INTO columns (project_id, name, position, wip_limit)
                VALUES (?, 'Doing', 2, 1)
            `,
            [projectId],
        );
        const firstColumnId = firstColumnResult.insertId;
        const secondColumnId = secondColumnResult.insertId;

        const [otherProject] = await pool.execute<mysql.ResultSetHeader>(
            `
                INSERT INTO projects (name, slug, icon, owner_id)
                VALUES ('Board B', ?, '📁', ?)
            `,
            [`projb-${crypto.randomBytes(4).toString("hex")}`, memberId],
        );
        const [otherColumn] = await pool.execute<mysql.ResultSetHeader>(
            `
                INSERT INTO columns (project_id, name, position)
                VALUES (?, 'Foreign', 1)
            `,
            [otherProject.insertId],
        );

        const [firstTaskResult] = await pool.execute<mysql.ResultSetHeader>(
            `
                INSERT INTO tasks (column_id, title, description, position, creator_id)
                VALUES (?, 'Task 1', 'desc', 1000, ?)
            `,
            [firstColumnId, ownerId],
        );
        const [secondTaskResult] = await pool.execute<mysql.ResultSetHeader>(
            `
                INSERT INTO tasks (column_id, title, description, position, creator_id)
                VALUES (?, 'Task 2', 'desc', 1000, ?)
            `,
            [secondColumnId, ownerId],
        );
        const firstTaskId = firstTaskResult.insertId;
        const secondTaskId = secondTaskResult.insertId;

        const sameColumnResponse = makeResponse();

        await moveTask(
            {
                user: { id: ownerId },
                params: { id: String(firstTaskId) },
                body: {
                    taskId: firstTaskId,
                    columnId: firstColumnId,
                    position: 2000,
                },
                log: silentLog,
            } as unknown as Request,
            sameColumnResponse,
        );

        expect(sameColumnResponse.statusCode).toBe(200);

        const crossColumnResponse = makeResponse();

        await moveTask(
            {
                user: { id: ownerId },
                params: { id: String(firstTaskId) },
                body: {
                    taskId: firstTaskId,
                    columnId: secondColumnId,
                    position: 2000,
                },
                log: silentLog,
            } as unknown as Request,
            crossColumnResponse,
        );

        expect(crossColumnResponse.statusCode).toBe(409);

        const crossProjectResponse = makeResponse();

        await updateTask(
            {
                user: { id: ownerId },
                params: { id: String(firstTaskId) },
                body: {
                    title: "Hijack",
                    priority: "medium",
                    description: "desc",
                    showProgress: false,
                    taskId: firstTaskId,
                    columnId: otherColumn.insertId,
                    categories: [],
                    labels: [],
                    subtasks: [],
                    newSubtasks: [],
                    members: [
                        {
                            id: ownerId,
                            name: "Owner",
                            surname: "One",
                            role: "owner",
                            color: "#cccccc",
                            status: "active",
                        },
                    ],
                },
                log: silentLog,
            } as unknown as Request,
            crossProjectResponse,
        );

        expect(crossProjectResponse.statusCode).toBe(404);

        const commentResponse = makeResponse();

        await createTaskComment(
            {
                user: { id: ownerId },
                params: { id: String(firstTaskId) },
                body: { body: "Live comment" },
                log: silentLog,
            } as unknown as Request,
            commentResponse,
        );

        expect(commentResponse.statusCode).toBe(200);

        const [memberComment] = await pool.execute<mysql.ResultSetHeader>(
            `
                INSERT INTO comments (task_id, user_id, body)
                VALUES (?, ?, 'Member note')
            `,
            [secondTaskId, memberId],
        );
        const deleteCommentResponse = makeResponse();

        await deleteTaskComment(
            {
                user: { id: ownerId },
                params: {
                    id: String(secondTaskId),
                    commentId: String(memberComment.insertId),
                },
                log: silentLog,
            } as unknown as Request,
            deleteCommentResponse,
        );

        expect(deleteCommentResponse.statusCode).toBe(200);

        await pool.query(`CALL sp_rebalance_column(?)`, [firstColumnId]);

        const [ordered] = await pool.execute<mysql.RowDataPacket[]>(
            `
                SELECT id, position
                FROM v_tasks_ordered
                WHERE column_id = ?
                ORDER BY position ASC
            `,
            [firstColumnId],
        );
        const firstOrderedTask = ordered[0];

        expect(ordered.length).toBe(1);
        expect(firstOrderedTask).toBeDefined();

        if (!firstOrderedTask) {
            return;
        }

        expect(Number(firstOrderedTask.position)).toBeGreaterThan(0);

        const originalKeys = process.env.EMAIL_ENCRYPTION_KEYS;
        const originalActiveVersion =
            process.env.EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION;

        expect(originalKeys).toBeDefined();
        expect(originalActiveVersion).toBeDefined();

        if (!originalKeys || !originalActiveVersion) {
            return;
        }

        const keyVersion2 = crypto.randomBytes(32).toString("base64");

        try {
            process.env.EMAIL_ENCRYPTION_KEYS = `${originalKeys},2:${keyVersion2}`;
            process.env.EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION = "2";
            resetEmailEncryptionConfigCache();

            const rotationSummary = await runEmailKeyRotation(pool, {
                dryRun: false,
                batchSize: 50,
            });

            expect(rotationSummary.usersRotated).toBeGreaterThanOrEqual(2);

            const [rows] = await pool.execute<mysql.RowDataPacket[]>(
                `
                    SELECT
                        email_ciphertext,
                        email_nonce,
                        email_auth_tag,
                        email_key_version,
                        email_lookup_hash
                    FROM users
                    WHERE id = ?
                `,
                [ownerId],
            );
            const rotatedOwnerRow = rows[0];

            expect(rotatedOwnerRow).toBeDefined();

            if (!rotatedOwnerRow) {
                return;
            }

            expect(rotatedOwnerRow.email_key_version).toBe(2);
            expect(rotatedOwnerRow.email_lookup_hash).toBe(
                createEmailLookupHash(ownerEmail),
            );
            expect(
                decryptEmail(
                    {
                        ciphertext: rotatedOwnerRow.email_ciphertext,
                        nonce: rotatedOwnerRow.email_nonce,
                        authTag: rotatedOwnerRow.email_auth_tag,
                        keyVersion: rotatedOwnerRow.email_key_version,
                    },
                    { table: "users", column: "email" },
                ),
            ).toBe(ownerEmail);
        } finally {
            process.env.EMAIL_ENCRYPTION_KEYS = originalKeys;
            process.env.EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION =
                originalActiveVersion;
            resetEmailEncryptionConfigCache();
        }
    });
});
