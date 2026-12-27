import { readFileSync } from "node:fs";
import crypto from "node:crypto";

export interface EmailEncryptionConfig {
    readonly keys: ReadonlyMap<number, Buffer>;
    readonly activeKeyVersion: number;
    readonly activeKey: Buffer;
    readonly blindIndexKey: Buffer;
}

let cachedConfig: EmailEncryptionConfig | null = null;
let cachedEnvRef: NodeJS.ProcessEnv | null = null;

function readSecretValue(
    env: NodeJS.ProcessEnv,
    valueName: string,
    fileName: string,
): string {
    const filePath = env[fileName]?.trim();
    const directValue = env[valueName]?.trim();

    if (filePath && directValue) {
        throw new Error(
            `Email encryption configuration error: set either ${valueName} or ${fileName}, not both`,
        );
    }

    if (filePath) {
        let content: string;

        try {
            content = readFileSync(filePath, "utf8").trim();
        } catch {
            throw new Error(
                `Email encryption configuration error: unable to read ${fileName}`,
            );
        }

        if (!content) {
            throw new Error(
                `Email encryption configuration error: ${fileName} is empty`,
            );
        }

        return content;
    }

    if (!directValue) {
        throw new Error(
            `Email encryption configuration error: ${valueName} (or ${fileName}) is required`,
        );
    }

    return directValue;
}

function parseBase64Key32(rawKey: string, label: string): Buffer {
    if (!/^[A-Za-z0-9+/]{43}=$/.test(rawKey)) {
        throw new Error(
            `Email encryption configuration error: ${label} must be a base64-encoded 32-byte key`,
        );
    }

    const decoded = Buffer.from(rawKey, "base64");

    if (decoded.length !== 32 || decoded.toString("base64") !== rawKey) {
        throw new Error(
            `Email encryption configuration error: ${label} must decode to exactly 32 bytes`,
        );
    }

    return decoded;
}

function parsePositiveInt(raw: string, label: string): number {
    if (!/^[1-9]\d*$/.test(raw)) {
        throw new Error(
            `Email encryption configuration error: ${label} must be a positive integer`,
        );
    }

    const parsed = Number(raw);

    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 65535) {
        throw new Error(
            `Email encryption configuration error: ${label} must be between 1 and 65535`,
        );
    }

    return parsed;
}

export function loadEmailEncryptionConfig(
    env: NodeJS.ProcessEnv = process.env,
): EmailEncryptionConfig {
    const rawKeyring = readSecretValue(
        env,
        "EMAIL_ENCRYPTION_KEYS",
        "EMAIL_ENCRYPTION_KEYS_FILE",
    );
    const rawActiveVersion = env.EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION?.trim();

    if (!rawActiveVersion) {
        throw new Error(
            "Email encryption configuration error: EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION is required",
        );
    }

    const activeKeyVersion = parsePositiveInt(
        rawActiveVersion,
        "EMAIL_ENCRYPTION_ACTIVE_KEY_VERSION",
    );

    const blindIndexKeyRaw = readSecretValue(
        env,
        "EMAIL_BLIND_INDEX_KEY",
        "EMAIL_BLIND_INDEX_KEY_FILE",
    );
    const blindIndexKey = parseBase64Key32(
        blindIndexKeyRaw,
        "EMAIL_BLIND_INDEX_KEY",
    );

    const entries = rawKeyring.split(",").map((part) => part.trim());

    if (entries.length === 0 || entries.some((entry) => entry.length === 0)) {
        throw new Error(
            "Email encryption configuration error: EMAIL_ENCRYPTION_KEYS must contain valid version:key pairs",
        );
    }

    const keys = new Map<number, Buffer>();

    for (const entry of entries) {
        const separatorIndex = entry.indexOf(":");

        if (separatorIndex <= 0 || separatorIndex !== entry.lastIndexOf(":")) {
            throw new Error(
                "Email encryption configuration error: EMAIL_ENCRYPTION_KEYS entries must use version:base64key format",
            );
        }

        const versionRaw = entry.slice(0, separatorIndex).trim();
        const keyRaw = entry.slice(separatorIndex + 1).trim();
        const version = parsePositiveInt(
            versionRaw,
            "EMAIL_ENCRYPTION_KEYS version",
        );

        if (keys.has(version)) {
            throw new Error(
                `Email encryption configuration error: duplicate key version ${version} in EMAIL_ENCRYPTION_KEYS`,
            );
        }

        const keyBuffer = parseBase64Key32(
            keyRaw,
            `EMAIL_ENCRYPTION_KEYS entry v${version}`,
        );

        if (crypto.timingSafeEqual(keyBuffer, blindIndexKey)) {
            throw new Error(
                "Email encryption configuration error: EMAIL_BLIND_INDEX_KEY must be independent from EMAIL_ENCRYPTION_KEYS",
            );
        }

        keys.set(version, keyBuffer);
    }

    const activeKey = keys.get(activeKeyVersion);

    if (!activeKey) {
        throw new Error(
            `Email encryption configuration error: active key version ${activeKeyVersion} is not present in EMAIL_ENCRYPTION_KEYS`,
        );
    }

    return {
        keys,
        activeKeyVersion,
        activeKey,
        blindIndexKey,
    };
}

export function validateEmailEncryptionConfig(
    env: NodeJS.ProcessEnv = process.env,
): EmailEncryptionConfig {
    const config = loadEmailEncryptionConfig(env);

    cachedConfig = config;
    cachedEnvRef = env;

    return config;
}

export function getEmailEncryptionConfig(): EmailEncryptionConfig {
    if (cachedConfig && cachedEnvRef === process.env) {
        return cachedConfig;
    }

    return validateEmailEncryptionConfig(process.env);
}

export function resetEmailEncryptionConfigCache(): void {
    cachedConfig = null;
    cachedEnvRef = null;
}
