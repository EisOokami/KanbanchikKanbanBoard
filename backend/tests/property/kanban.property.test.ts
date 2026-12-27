import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
    decryptEmail,
    encryptEmail,
    normalizeEmail,
} from "../../src/services/emailCrypto.service.js";
import { fileUrl, verifyFileRequest } from "../../src/utils/files.js";

describe("Kanbanchik property-based invariants (fast-check)", () => {
    it("strictly separates valid vs traversal filenames in signed file URL verification", () => {
        fc.assert(
            fc.property(
                fc.stringMatching(/^[A-Za-z0-9_-]{1,40}\.(png|jpg|pdf)$/),
                (name) => {
                    const url = fileUrl(`/files/${name}`);

                    expect(url).not.toBeNull();

                    if (!url) {
                        return;
                    }

                    const parsed = new URL(url);
                    const expires = parsed.searchParams.get("exp");
                    const signature = parsed.searchParams.get("sig");

                    expect(expires).not.toBeNull();
                    expect(signature).not.toBeNull();

                    if (!expires || !signature) {
                        return;
                    }

                    expect(verifyFileRequest(name, expires, signature)).toBe(
                        true,
                    );
                    expect(
                        verifyFileRequest(`../${name}`, expires, signature),
                    ).toBe(false);
                },
            ),
            { numRuns: 100 },
        );
    });

    it("round-trips binary AES-256-GCM email encryption for arbitrary normalized emails", () => {
        const context = { table: "users", column: "email" } as const;

        fc.assert(
            fc.property(
                fc
                    .tuple(
                        fc.stringMatching(/^[a-zA-Z0-9._+-]{1,25}$/),
                        fc.stringMatching(/^[a-zA-Z0-9-]{1,20}$/),
                        fc.constantFrom("com", "org", "pl", "ua", "dev"),
                    )
                    .map(
                        ([local, domain, tld]) =>
                            `  ${local}@${domain}.${tld}  `,
                    ),
                (rawEmail) => {
                    const encrypted = encryptEmail(rawEmail, context);

                    expect(decryptEmail(encrypted, context)).toBe(
                        normalizeEmail(rawEmail),
                    );
                    expect(encrypted.nonce.length).toBe(12);
                    expect(encrypted.authTag.length).toBe(16);
                },
            ),
            { numRuns: 100 },
        );
    });
});
