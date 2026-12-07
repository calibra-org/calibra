import { createHash, randomBytes } from "node:crypto";

/**
 * Every four-character prefix of an opaque 32-byte secret: the Composer's `cht_` handoff and `ces_`
 * editor session, and the MCP authorization server's `mac_` code, `mat_` access token and `mrt_`
 * refresh token (`docs/mcp.md` §3.2).
 */
export type OpaqueTokenPrefix = "cht_" | "ces_" | "mac_" | "mat_" | "mrt_";

/**
 * Opaque secrets: a prefix + 32 random bytes in base64url. Only the sha256 is ever stored, so a
 * database read never yields a usable token.
 */
export function mintToken(prefix: OpaqueTokenPrefix): string {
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
export function looksLikeToken(raw: unknown, prefix: OpaqueTokenPrefix): raw is string {
    return (
        typeof raw === "string" &&
        raw.length === prefix.length + 43 &&
        raw.startsWith(prefix) &&
        /^[A-Za-z0-9_-]+$/.test(raw.slice(4))
    );
}
