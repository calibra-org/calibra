import { createHmac, timingSafeEqual } from "node:crypto";

import type { GrantTokenKind } from "#services/ai/grant_types";

/**
 * The internal grant assertion and the headers of a grant request (`docs/mcp.md` §4.8, §4.9.1).
 *
 * Format: `mga_` + base64url(payload JSON) + `.` + base64url(HMAC-SHA256(MCP_ASSERTION_KEY, payload)).
 * The key never leaves the API; introspection mints an assertion bound to one MCP request id (`rid`)
 * and one live token row (`tk` + `tok`), valid 60 seconds. The staff guard's `mga_` branch verifies it
 * with {@link verifyAssertion} and then re-reads the token row and the grant.
 */

/** Headers `apps/mcp` sends on every admin call (§4.9.1). Caddy strips `X-Raayti-Mcp-*` on public sites. */
export const MCP_HEADERS = {
    service: "X-Raayti-Mcp-Service",
    tool: "X-Raayti-Mcp-Tool",
    request: "X-Raayti-Mcp-Request",
    plan: "X-Raayti-Mcp-Plan",
    op: "X-Raayti-Mcp-Op",
    idempotencyKey: "Idempotency-Key",
    idempotencyReplay: "Idempotency-Replay",
} as const;

export const ASSERTION_PREFIX = "mga_";
export const ASSERTION_VERSION = 1;
/** Lifetime of an assertion in seconds; `exp − iat` above this is refused. */
export const ASSERTION_TTL_SECONDS = 60;
/** Clock skew tolerated on `iat`. */
export const ASSERTION_IAT_SKEW_SECONDS = 5;

/** The signed claims. */
export interface AssertionPayload {
    v: 1;
    /** Grant id. */
    gid: number;
    /** Tenant id; must equal the request's tenant. */
    tid: number;
    /** Account id. */
    aid: number;
    /** Membership (user) id. */
    uid: number;
    /** OAuth client row id, or `null` for a personal token. */
    cid: number | null;
    tk: GrantTokenKind;
    /** `oauth_access_tokens.id` or `mcp_personal_tokens.id`. */
    tok: number;
    /** The MCP request id; must equal `X-Raayti-Mcp-Request`. */
    rid: string;
    iat: number;
    exp: number;
}

/** Why {@link verifyAssertion} refused (the `reason` label of `raayti_mcp_assertion_failures_total`). */
export type AssertionFailure = "malformed" | "bad_mac" | "version" | "expired" | "not_yet_valid" | "lifetime";

function mac(key: string, encodedPayload: string): Buffer {
    return createHmac("sha256", key).update(encodedPayload, "utf8").digest();
}

/** Signs `payload` with `key` (`MCP_ASSERTION_KEY`). */
export function signAssertion(key: string, payload: AssertionPayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    return `${ASSERTION_PREFIX}${encoded}.${mac(key, encoded).toString("base64url")}`;
}

/** A fresh payload valid from `nowSeconds` for {@link ASSERTION_TTL_SECONDS}. */
export function assertionPayload(
    claims: Omit<AssertionPayload, "v" | "iat" | "exp">,
    nowSeconds: number = Math.floor(Date.now() / 1000),
): AssertionPayload {
    return { v: ASSERTION_VERSION, ...claims, iat: nowSeconds, exp: nowSeconds + ASSERTION_TTL_SECONDS };
}

/**
 * Verifies the MAC (constant time), the version and the time window of `raw`. It does not check
 * `tid`, `rid` or the token row: the guard compares those with the request and the database.
 */
export function verifyAssertion(
    key: string,
    raw: unknown,
    nowSeconds: number = Math.floor(Date.now() / 1000),
): { ok: true; payload: AssertionPayload } | { ok: false; reason: AssertionFailure } {
    if (typeof raw !== "string" || !raw.startsWith(ASSERTION_PREFIX) || raw.length > 2048) {
        return { ok: false, reason: "malformed" };
    }
    const [encoded, signature, extra] = raw.slice(ASSERTION_PREFIX.length).split(".");
    if (!encoded || !signature || extra !== undefined) return { ok: false, reason: "malformed" };
    const expected = mac(key, encoded);
    const given = Buffer.from(signature, "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: "bad_mac" };
    let payload: AssertionPayload;
    try {
        payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as AssertionPayload;
    } catch {
        return { ok: false, reason: "malformed" };
    }
    if (payload === null || typeof payload !== "object") return { ok: false, reason: "malformed" };
    if (payload.v !== ASSERTION_VERSION) return { ok: false, reason: "version" };
    if (!Number.isInteger(payload.iat) || !Number.isInteger(payload.exp)) return { ok: false, reason: "malformed" };
    if (payload.exp - payload.iat > ASSERTION_TTL_SECONDS) return { ok: false, reason: "lifetime" };
    if (payload.iat > nowSeconds + ASSERTION_IAT_SKEW_SECONDS) return { ok: false, reason: "not_yet_valid" };
    if (payload.exp <= nowSeconds) return { ok: false, reason: "expired" };
    return { ok: true, payload };
}
