import { createHash, randomBytes } from "node:crypto";

/**
 * Opaque Composer secrets: a prefix (`cht_` handoff, `ces_` editor session) + 32 random bytes in
 * base64url. Only the sha256 is ever stored, so a database read never yields a usable token.
 */
export function mintToken(prefix: "cht_" | "ces_"): string {
    return `${prefix}${randomBytes(32).toString("base64url")}`;
}

/** sha256 hex of a raw token (what the tables store and look up by). */
export function hashToken(raw: string): string {
    return createHash("sha256").update(raw, "utf8").digest("hex");
}

/** sha256 hex of any string (document hashes, user-agent hashes). */
export function sha256(value: string): string {
    return createHash("sha256").update(value, "utf8").digest("hex");
}

/** A raw token must look like one of ours before it reaches the database. */
export function looksLikeToken(raw: unknown, prefix: "cht_" | "ces_"): raw is string {
    return (
        typeof raw === "string" &&
        raw.length === prefix.length + 43 &&
        raw.startsWith(prefix) &&
        /^[A-Za-z0-9_-]+$/.test(raw.slice(4))
    );
}
