import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "vitest";
import {
    loadEmailEncryptionConfig,
    resetEmailEncryptionConfigCache,
    validateEmailEncryptionConfig,
} from "../src/config/emailEncryption.js";
import {
    EmailCryptoError,
    createEmailLookupHash,
    decryptEmail,
    decryptOptionalEmail,
    encryptEmail,
    normalizeEmail,
    timingSafeEqualHash,
} from "../src/services/emailCrypto.service.js";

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
        EMAIL_ENCRYPTION_KEYS_FILE: process.env.EMAIL_ENCRYPTION_KEYS_FILE,
        EMAIL_BLIND_INDEX_KEY_FILE: process.env.EMAIL_BLIND_INDEX_KEY_FILE,
    };

    setEnv({
        EMAIL_ENCRYPTION_KEYS: `1:${keyVersion1}`,
        EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION: "1",
        EMAIL_BLIND_INDEX_KEY: blindKey,
        EMAIL_ENCRYPTION_KEYS_FILE: undefined,
        EMAIL_BLIND_INDEX_KEY_FILE: undefined,
    });

    validateEmailEncryptionConfig();
});

afterEach(() => {
    setEnv(savedEnv);
});

describe("KanbanchikKanbanBoard email cryptography", () => {
    it("round-trips binary Buffer AES-256-GCM encryption for users and project_invites", () => {
        const userContext = { table: "users", column: "email" } as const;
        const inviteContext = {
            table: "project_invites",
            column: "email",
        } as const;

        const encryptedUser = encryptEmail(
            "  Board.Owner+Team@Example.COM ",
            userContext,
        );
        const encryptedInvite = encryptEmail(
            "  Board.Owner+Team@Example.COM ",
            inviteContext,
        );

        assert.equal(encryptedUser.nonce.length, 12);
        assert.equal(encryptedUser.authTag.length, 16);
        assert.equal(encryptedUser.lookupHash, encryptedInvite.lookupHash);
        assert.equal(
            decryptEmail(encryptedUser, userContext),
            "board.owner+team@example.com",
        );
        assert.equal(
            decryptEmail(encryptedInvite, inviteContext),
            "board.owner+team@example.com",
        );

        assert.throws(
            () => decryptEmail(encryptedInvite, userContext),
            EmailCryptoError,
        );
    });

    it("randomizes nonce and ciphertext on every call", () => {
        const context = { table: "users", column: "email" } as const;
        const firstEncrypted = encryptEmail("member@example.com", context);
        const secondEncrypted = encryptEmail("member@example.com", context);

        assert.equal(firstEncrypted.nonce.equals(secondEncrypted.nonce), false);
        assert.equal(
            firstEncrypted.ciphertext.equals(secondEncrypted.ciphertext),
            false,
        );
        assert.equal(firstEncrypted.lookupHash, secondEncrypted.lookupHash);
    });

    it("detects tampered ciphertext, authTag, nonce, wrong key, and malformed records", () => {
        const context = { table: "users", column: "email" } as const;
        const encrypted = encryptEmail("member@example.com", context);

        const tamperedCiphertext = Buffer.from(encrypted.ciphertext);

        tamperedCiphertext[0] = (tamperedCiphertext[0] ?? 0) ^ 0x01;

        assert.throws(
            () =>
                decryptEmail(
                    { ...encrypted, ciphertext: tamperedCiphertext },
                    context,
                ),
            EmailCryptoError,
        );

        const tamperedTag = Buffer.from(encrypted.authTag);

        tamperedTag[0] = (tamperedTag[0] ?? 0) ^ 0x01;

        assert.throws(
            () => decryptEmail({ ...encrypted, authTag: tamperedTag }, context),
            EmailCryptoError,
        );

        const tamperedNonce = Buffer.from(encrypted.nonce);

        tamperedNonce[0] = (tamperedNonce[0] ?? 0) ^ 0x01;

        assert.throws(
            () => decryptEmail({ ...encrypted, nonce: tamperedNonce }, context),
            EmailCryptoError,
        );

        setEnv({
            EMAIL_ENCRYPTION_KEYS: `1:${generateKey()}`,
            EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION: "1",
            EMAIL_BLIND_INDEX_KEY: blindKey,
        });

        assert.throws(() => decryptEmail(encrypted, context), EmailCryptoError);

        assert.equal(
            decryptOptionalEmail(
                {
                    ciphertext: null,
                    nonce: null,
                    authTag: null,
                    keyVersion: null,
                },
                context,
            ),
            null,
        );

        assert.throws(
            () =>
                decryptOptionalEmail(
                    {
                        ciphertext: Buffer.from("x"),
                        nonce: null,
                        authTag: null,
                        keyVersion: 1,
                    },
                    context,
                ),
            EmailCryptoError,
        );
    });

    it("enforces fail-closed startup validation and key separation", () => {
        assert.throws(() =>
            loadEmailEncryptionConfig({
                EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION: "1",
                EMAIL_BLIND_INDEX_KEY: blindKey,
            }),
        );

        assert.throws(() =>
            loadEmailEncryptionConfig({
                EMAIL_ENCRYPTION_KEYS: `1:${blindKey}`,
                EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION: "1",
                EMAIL_BLIND_INDEX_KEY: blindKey,
            }),
        );

        assert.throws(() =>
            loadEmailEncryptionConfig({
                EMAIL_ENCRYPTION_KEYS: `1:${keyVersion1}`,
                EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION: "99",
                EMAIL_BLIND_INDEX_KEY: blindKey,
            }),
        );
    });

    it("supports key rotation and Docker secrets files", () => {
        const context = {
            table: "project_invites",
            column: "email",
        } as const;
        const encryptedVersion1 = encryptEmail("invitee@example.com", context);

        setEnv({
            EMAIL_ENCRYPTION_KEYS: `1:${keyVersion1},2:${keyVersion2}`,
            EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION: "2",
            EMAIL_BLIND_INDEX_KEY: blindKey,
        });

        assert.equal(
            decryptEmail(encryptedVersion1, context),
            "invitee@example.com",
        );

        const encryptedVersion2 = encryptEmail("invitee@example.com", context);

        assert.equal(encryptedVersion2.keyVersion, 2);
        assert.equal(
            encryptedVersion2.lookupHash,
            encryptedVersion1.lookupHash,
        );

        const secretDirectory = mkdtempSync(
            path.join(tmpdir(), "kanban-secret-"),
        );

        try {
            const keyringPath = path.join(secretDirectory, "keys");
            const blindPath = path.join(secretDirectory, "blind");

            writeFileSync(keyringPath, `1:${keyVersion1},2:${keyVersion2}\n`, {
                mode: 0o600,
            });
            writeFileSync(blindPath, `${blindKey}\n`, { mode: 0o600 });

            const config = loadEmailEncryptionConfig({
                EMAIL_ENCRYPTION_KEYS_FILE: keyringPath,
                EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION: "2",
                EMAIL_BLIND_INDEX_KEY_FILE: blindPath,
            });

            assert.equal(config.keys.size, 2);
        } finally {
            rmSync(secretDirectory, { recursive: true, force: true });
        }
    });

    it("computes deterministic HMAC blind indexes distinct from plain SHA-256 and benchmarks performance", () => {
        const email = "kanban.user+work@example.com";
        const upperHash = createEmailLookupHash(`  ${email.toUpperCase()} `);
        const lowerHash = createEmailLookupHash(email);
        const otherHash = createEmailLookupHash("kanbanuser@example.com");
        const plainSha256 = crypto
            .createHash("sha256")
            .update(email)
            .digest("hex");

        assert.equal(timingSafeEqualHash(upperHash, lowerHash), true);
        assert.notEqual(upperHash, otherHash);
        assert.notEqual(upperHash, plainSha256);
        assert.equal(normalizeEmail("  X.Y+z@W.com "), "x.y+z@w.com");

        const context = { table: "users", column: "email" } as const;
        const iterations = 10_000;

        const encryptStart = performance.now();
        const batch = Array.from({ length: iterations }, () =>
            encryptEmail(email, context),
        );
        const encryptMs = performance.now() - encryptStart;

        const decryptStart = performance.now();

        for (const item of batch) {
            decryptEmail(item, context);
        }

        const decryptMs = performance.now() - decryptStart;

        const hmacStart = performance.now();

        for (let index = 0; index < iterations; index++) {
            createEmailLookupHash(email);
        }

        const hmacMs = performance.now() - hmacStart;

        console.log(
            `[KanbanchikKanbanBoard perf] ${iterations} ops — encrypt: ${encryptMs.toFixed(1)}ms (${((encryptMs * 1000) / iterations).toFixed(2)}µs/op), decrypt: ${decryptMs.toFixed(1)}ms (${((decryptMs * 1000) / iterations).toFixed(2)}µs/op), hmac: ${hmacMs.toFixed(1)}ms (${((hmacMs * 1000) / iterations).toFixed(2)}µs/op)`,
        );

        assert.ok(encryptMs < 5000);
        assert.ok(decryptMs < 5000);
        assert.ok(hmacMs < 5000);
    });
});
