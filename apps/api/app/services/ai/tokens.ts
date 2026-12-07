import { randomBytes, randomInt } from "node:crypto";
import { crc32 } from "node:zlib";

import { hashToken, looksLikeToken, mintToken, type OpaqueTokenPrefix } from "#services/composer/tokens";

/**
 * The token formats of the MCP surface (`docs/mcp.md` §3.2). Every credential is stored only as the
 * sha256 hex of the full raw token (`hashToken`); handles (`mar_`, `mpl_`, `mcl_`) are not credentials
 * and are stored plain.
 *
 * | Prefix        | What                         | Body                                   |
 * | ------------- | ---------------------------- | -------------------------------------- |
 * | `mar_`        | authorization request handle | 24 bytes base64url                     |
 * | `mac_`        | authorization code           | 32 bytes base64url                     |
 * | `mat_`        | access token                 | 32 bytes base64url                     |
 * | `mrt_`        | refresh token                | 32 bytes base64url                     |
 * | `raayti_mpt_` | personal access token        | 40 base62 + 6 base62 CRC32 checksum    |
 * | `mcl_`        | DCR `client_id`              | 16 bytes base64url                     |
 * | `mpl_`        | plan / approval handle       | 16 bytes base64url                     |
 * | `mga_`        | internal grant assertion     | `#services/ai/assertion`               |
 */
export const MCP_TOKEN_PREFIX = {
    authorizationRequest: "mar_",
    authorizationCode: "mac_",
    accessToken: "mat_",
    refreshToken: "mrt_",
    personalToken: "raayti_mpt_",
    dcrClient: "mcl_",
    plan: "mpl_",
    assertion: "mga_",
} as const;

/** The secrets minted as `prefix` + 32 random bytes base64url. */
export type McpSecretPrefix = Extract<OpaqueTokenPrefix, "mac_" | "mat_" | "mrt_">;

/** The plain handles and their body size in random bytes. */
export const MCP_HANDLE_BYTES = { mar_: 24, mpl_: 16, mcl_: 16 } as const;
export type McpHandlePrefix = keyof typeof MCP_HANDLE_BYTES;

/** Lifetimes in seconds (`docs/mcp.md` §3.2): request handle, code, access token. */
export const MCP_TOKEN_TTL_SECONDS = {
    authorizationRequest: 600,
    authorizationCode: 60,
    accessToken: 3600,
} as const;

/** Days without a tool call after which a grant lapses (`idle_expired`). */
export const MCP_GRANT_IDLE_DAYS = 90;

/** A fresh `mac_` / `mat_` / `mrt_` secret. */
export function mintMcpSecret(prefix: McpSecretPrefix): string {
    return mintToken(prefix);
}

/** Whether `raw` has the shape of a `mac_` / `mat_` / `mrt_` secret (checked before any lookup). */
export function looksLikeMcpSecret(raw: unknown, prefix: McpSecretPrefix): raw is string {
    return looksLikeToken(raw, prefix);
}

/** A fresh `mar_` / `mpl_` / `mcl_` handle. */
export function mintHandle(prefix: McpHandlePrefix): string {
    return `${prefix}${randomBytes(MCP_HANDLE_BYTES[prefix]).toString("base64url")}`;
}

/** Whether `raw` has the exact shape of a `mar_` / `mpl_` / `mcl_` handle. */
export function looksLikeHandle(raw: unknown, prefix: McpHandlePrefix): raw is string {
    if (typeof raw !== "string" || !raw.startsWith(prefix)) return false;
    const body = raw.slice(prefix.length);
    return body.length === Math.ceil((MCP_HANDLE_BYTES[prefix] * 4) / 3) && /^[A-Za-z0-9_-]+$/.test(body);
}

export { hashToken };

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const PERSONAL_BODY_LENGTH = 40;
const PERSONAL_CHECKSUM_LENGTH = 6;

/** Full length of a personal access token: prefix (11) + body (40) + checksum (6). */
export const PERSONAL_TOKEN_LENGTH = MCP_TOKEN_PREFIX.personalToken.length + PERSONAL_BODY_LENGTH + PERSONAL_CHECKSUM_LENGTH;

/** The pattern secret scanners match (`docs/mcp.md` §3.2). */
export const PERSONAL_TOKEN_PATTERN = /^raayti_mpt_[A-Za-z0-9]{46}$/;

/** CRC32 of `body` as six base62 digits, zero-padded (62^6 > 2^32). */
function checksum(body: string): string {
    let value = crc32(body);
    let out = "";
    for (let i = 0; i < PERSONAL_CHECKSUM_LENGTH; i += 1) {
        out = BASE62[value % 62] + out;
        value = Math.floor(value / 62);
    }
    return out;
}

/** A fresh personal access token: 40 uniformly random base62 characters and their checksum. */
export function mintPersonalToken(): string {
    let body = "";
    for (let i = 0; i < PERSONAL_BODY_LENGTH; i += 1) body += BASE62[randomInt(62)];
    return personalTokenFromBody(body);
}

/**
 * The personal access token for a given 40-character base62 body (prefix + body + checksum). Used by
 * {@link mintPersonalToken} and by the eval fixtures, whose tokens are derived deterministically.
 */
export function personalTokenFromBody(body: string): string {
    if (body.length !== PERSONAL_BODY_LENGTH || !/^[A-Za-z0-9]+$/.test(body)) {
        throw new Error("personalTokenFromBody: the body must be 40 base62 characters");
    }
    return `${MCP_TOKEN_PREFIX.personalToken}${body}${checksum(body)}`;
}

/** The base62 alphabet of personal token bodies. */
export const PERSONAL_TOKEN_ALPHABET = BASE62;

/**
 * Whether `raw` is a well-formed personal access token whose checksum matches, checked before any
 * database lookup so a typo or a guess never costs a query.
 */
export function looksLikePersonalToken(raw: unknown): raw is string {
    if (typeof raw !== "string" || raw.length !== PERSONAL_TOKEN_LENGTH || !PERSONAL_TOKEN_PATTERN.test(raw)) {
        return false;
    }
    const rest = raw.slice(MCP_TOKEN_PREFIX.personalToken.length);
    return checksum(rest.slice(0, PERSONAL_BODY_LENGTH)) === rest.slice(PERSONAL_BODY_LENGTH);
}

/** The last four characters shown in the dashboard (`mcp_personal_tokens.last_four`). */
export function personalTokenLastFour(raw: string): string {
    return raw.slice(-4);
}
