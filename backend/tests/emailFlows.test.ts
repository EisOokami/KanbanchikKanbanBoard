import assert from "node:assert/strict";
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, it } from "vitest";
import type { Pool, PoolConnection } from "mysql2/promise";
import {
    resetEmailEncryptionConfigCache,
    validateEmailEncryptionConfig,
} from "../src/config/emailEncryption.js";
import {
    createEmailLookupHash,
    decryptEmail,
    encryptEmail,
    timingSafeEqualHash,
} from "../src/services/emailCrypto.service.js";
import { runEmailMigration } from "../src/cli/migrateEmails.js";
import { runEmailKeyRotation } from "../src/cli/rotateEmailKeys.js";

const generateKey = () => crypto.randomBytes(32).toString("base64");

let keyVersion1 = "";
let keyVersion2 = "";
let blindKey = "";
let savedEnv: Record<string, string | undefined> = {};

function setEnv(values: Record<string, string | undefined>) {
    for (const [key, value] of Object.entries(values)) {
        if (value === undefined) {
            delete process.env[key];
        }

        if (value !== undefined) {
            process.env[key] = value;
        }
    }

    resetEmailEncryptionConfigCache();
}

beforeEach(() => {
    keyVersion1 = generateKey();
    keyVersion2 = generateKey();
    blindKey = generateKey();
    savedEnv = {
        EMAIL_ENCRYPTION_KEYS: process.env.EMAIL_ENCRYPTION_KEYS,
        EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION:
            process.env.EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION,
        EMAIL_BLIND_INDEX_KEY: process.env.EMAIL_BLIND_INDEX_KEY,
    };

    setEnv({
        EMAIL_ENCRYPTION_KEYS: `1:${keyVersion1}`,
        EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION: "1",
        EMAIL_BLIND_INDEX_KEY: blindKey,
    });

    validateEmailEncryptionConfig();
});

afterEach(() => {
    setEnv(savedEnv);
});

describe("KanbanchikKanbanBoard invite matching, migration & rotation", () => {
    it("matches project_invites recipient via blind index without decrypting", () => {
        const userEncrypted = encryptEmail("  Alice@Board.com ", {
            table: "users",
            column: "email",
        });
        const inviteEncrypted = encryptEmail("ALICE@BOARD.COM", {
            table: "project_invites",
            column: "email",
        });

        assert.equal(
            timingSafeEqualHash(
                userEncrypted.lookupHash,
                inviteEncrypted.lookupHash,
            ),
            true,
        );
        assert.notEqual(
            timingSafeEqualHash(
                userEncrypted.lookupHash,
                createEmailLookupHash("bob@board.com"),
            ),
            true,
        );
    });

    it("detects duplicate normalized users emails during migration without leaking plaintext", async () => {
        const connection = {
            execute: async (sql: string) => {
                const normalizedSql = sql.replace(/\s+/g, " ").trim();

                if (normalizedSql.includes("information_schema.COLUMNS")) {
                    return [[{ count: 1 }]];
                }

                if (
                    normalizedSql.includes(
                        "SELECT id, email FROM users ORDER BY id ASC",
                    )
                ) {
                    return [
                        [
                            { id: 10, email: "Owner@Board.com" },
                            { id: 20, email: "  owner@board.com " },
                        ],
                    ];
                }

                return [[]];
            },
            release: () => undefined,
        } as unknown as PoolConnection;
        const dbPool = {
            getConnection: async () => connection,
        } as unknown as Pool;

        await assert.rejects(
            () =>
                runEmailMigration(dbPool, {
                    dryRun: false,
                    finalize: false,
                    batchSize: 10,
                }),
            (error: unknown) => {
                assert.ok(error instanceof Error);
                assert.match(error.message, /duplicate/i);
                assert.equal(
                    error.message.toLowerCase().includes("owner@board.com"),
                    false,
                );

                return true;
            },
        );
    });

    it("migrates users & project_invites (skipping link-only NULL invites), verifies, and rotates keys", async () => {
        const users: Record<number, Record<string, unknown>> = {
            1: {
                id: 1,
                email: "Owner@Board.com",
                pending_email: "  NewOwner@Board.com ",
                email_ciphertext: null,
                email_nonce: null,
                email_auth_tag: null,
                email_key_version: null,
                email_lookup_hash: null,
                pending_email_ciphertext: null,
                pending_email_nonce: null,
                pending_email_auth_tag: null,
                pending_email_key_version: null,
                pending_email_lookup_hash: null,
            },
        };
        const invites: Record<number, Record<string, unknown>> = {
            1: {
                id: 1,
                email: "Invitee@Board.com",
                email_ciphertext: null,
                email_nonce: null,
                email_auth_tag: null,
                email_key_version: null,
                email_lookup_hash: null,
            },
            2: {
                id: 2,
                email: null,
                email_ciphertext: null,
                email_nonce: null,
                email_auth_tag: null,
                email_key_version: null,
                email_lookup_hash: null,
            },
        };

        const connection = {
            beginTransaction: async () => undefined,
            commit: async () => undefined,
            rollback: async () => undefined,
            execute: async (sql: string, params: unknown[] = []) => {
                const normalizedSql = sql.replace(/\s+/g, " ").trim();

                if (normalizedSql.includes("information_schema.COLUMNS")) {
                    return [[{ count: 1 }]];
                }

                if (
                    normalizedSql.includes(
                        "SELECT id, email FROM users ORDER BY id ASC",
                    )
                ) {
                    return [Object.values(users)];
                }

                if (
                    normalizedSql.includes(
                        "FROM users WHERE email_ciphertext IS NULL",
                    )
                ) {
                    return [
                        Object.values(users).filter(
                            (row) => row.email_ciphertext === null,
                        ),
                    ];
                }

                if (
                    normalizedSql.includes("UPDATE users") &&
                    normalizedSql.includes("SET email_ciphertext = ?") &&
                    normalizedSql.includes("email_lookup_hash = ?")
                ) {
                    const row = users[params[5] as number];

                    if (!row) {
                        throw new Error("Missing user row");
                    }

                    row.email_ciphertext = params[0];
                    row.email_nonce = params[1];
                    row.email_auth_tag = params[2];
                    row.email_key_version = params[3];
                    row.email_lookup_hash = params[4];

                    return [{ affectedRows: 1 }];
                }

                if (
                    normalizedSql.includes("FROM users") &&
                    normalizedSql.includes(
                        "pending_email IS NOT NULL AND pending_email_ciphertext IS NULL",
                    )
                ) {
                    return [
                        Object.values(users).filter(
                            (row) =>
                                row.pending_email !== null &&
                                row.pending_email_ciphertext === null,
                        ),
                    ];
                }

                if (
                    normalizedSql.includes("UPDATE users") &&
                    normalizedSql.includes(
                        "SET pending_email_ciphertext = ?",
                    ) &&
                    normalizedSql.includes("pending_email_lookup_hash = ?")
                ) {
                    const row = users[params[5] as number];

                    if (!row) {
                        throw new Error("Missing user row");
                    }

                    row.pending_email_ciphertext = params[0];
                    row.pending_email_nonce = params[1];
                    row.pending_email_auth_tag = params[2];
                    row.pending_email_key_version = params[3];
                    row.pending_email_lookup_hash = params[4];

                    return [{ affectedRows: 1 }];
                }

                if (
                    normalizedSql.includes("FROM project_invites") &&
                    normalizedSql.includes(
                        "email IS NOT NULL AND email_ciphertext IS NULL",
                    )
                ) {
                    return [
                        Object.values(invites).filter(
                            (row) =>
                                row.email !== null &&
                                row.email_ciphertext === null,
                        ),
                    ];
                }

                if (
                    normalizedSql.includes("UPDATE project_invites") &&
                    normalizedSql.includes("SET email_ciphertext = ?") &&
                    normalizedSql.includes("email_lookup_hash = ?")
                ) {
                    const row = invites[params[5] as number];

                    if (!row) {
                        throw new Error("Missing invite row");
                    }

                    row.email_ciphertext = params[0];
                    row.email_nonce = params[1];
                    row.email_auth_tag = params[2];
                    row.email_key_version = params[3];
                    row.email_lookup_hash = params[4];

                    return [{ affectedRows: 1 }];
                }

                if (
                    normalizedSql.includes(
                        "pending_email_lookup_hash FROM users",
                    )
                ) {
                    return [Object.values(users)];
                }

                if (
                    normalizedSql.includes("FROM project_invites") &&
                    normalizedSql.includes("WHERE email IS NOT NULL")
                ) {
                    return [
                        Object.values(invites).filter(
                            (row) => row.email !== null,
                        ),
                    ];
                }

                const table = normalizedSql.includes("project_invites")
                    ? invites
                    : users;
                const isPending = normalizedSql.includes(
                    "pending_email_ciphertext",
                );
                const prefix = isPending ? "pending_email" : "email";

                if (normalizedSql.includes("AS ciphertext")) {
                    return [
                        Object.values(table)
                            .filter(
                                (row) =>
                                    row[`${prefix}_ciphertext`] !== null &&
                                    row[`${prefix}_key_version`] !== params[0],
                            )
                            .map((row) => ({
                                id: row.id,
                                ciphertext: row[`${prefix}_ciphertext`],
                                nonce: row[`${prefix}_nonce`],
                                auth_tag: row[`${prefix}_auth_tag`],
                                key_version: row[`${prefix}_key_version`],
                            })),
                    ];
                }

                if (normalizedSql.includes(`SET ${prefix}_ciphertext = ?`)) {
                    const row = table[params[4] as number];

                    if (!row) {
                        throw new Error("Missing row for key rotation");
                    }

                    row[`${prefix}_ciphertext`] = params[0];
                    row[`${prefix}_nonce`] = params[1];
                    row[`${prefix}_auth_tag`] = params[2];
                    row[`${prefix}_key_version`] = params[3];

                    return [{ affectedRows: 1 }];
                }

                throw new Error(`Unexpected SQL: ${sql}`);
            },
            release: () => undefined,
        } as unknown as PoolConnection;
        const dbPool = {
            getConnection: async () => connection,
        } as unknown as Pool;

        const migrationSummary = await runEmailMigration(dbPool, {
            dryRun: false,
            finalize: false,
            batchSize: 10,
        });
        const linkOnlyInvite = invites[2];

        assert.ok(linkOnlyInvite);
        assert.equal(migrationSummary.usersMigrated, 1);
        assert.equal(migrationSummary.usersPendingMigrated, 1);
        assert.equal(migrationSummary.invitesMigrated, 1);
        assert.equal(migrationSummary.usersVerified, 1);
        assert.equal(migrationSummary.invitesVerified, 1);
        assert.equal(linkOnlyInvite.email_ciphertext, null);

        setEnv({
            EMAIL_ENCRYPTION_KEYS: `1:${keyVersion1},2:${keyVersion2}`,
            EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION: "2",
            EMAIL_BLIND_INDEX_KEY: blindKey,
        });

        const rotationSummary = await runEmailKeyRotation(dbPool, {
            dryRun: false,
            batchSize: 10,
        });
        const rotatedUser = users[1];
        const rotatedInvite = invites[1];

        assert.ok(rotatedUser);
        assert.ok(rotatedInvite);
        assert.equal(rotationSummary.usersRotated, 1);
        assert.equal(rotationSummary.usersPendingRotated, 1);
        assert.equal(rotationSummary.invitesRotated, 1);
        assert.equal(rotatedUser.email_key_version, 2);
        assert.equal(rotatedInvite.email_key_version, 2);
        assert.equal(
            decryptEmail(
                {
                    ciphertext: rotatedInvite.email_ciphertext as Buffer,
                    nonce: rotatedInvite.email_nonce as Buffer,
                    authTag: rotatedInvite.email_auth_tag as Buffer,
                    keyVersion: rotatedInvite.email_key_version as number,
                },
                { table: "project_invites", column: "email" },
            ),
            "invitee@board.com",
        );
    });
});
