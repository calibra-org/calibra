import crypto from "node:crypto";

/**
 * 20-char URL-safe random password (120 bits). Re-rolled until it carries a letter and a digit so it
 * also satisfies the password-reset rule if the owner pastes it there. Only ever returned once and
 * hashed at rest.
 */
export function generateTemporaryPassword(): string {
    for (;;) {
        const candidate = crypto.randomBytes(15).toString("base64url");
        if (/[A-Za-z]/.test(candidate) && /\d/.test(candidate)) return candidate;
    }
}
