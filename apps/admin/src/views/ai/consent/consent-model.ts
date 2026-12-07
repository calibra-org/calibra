import type { AiAccess } from "#/lib/queries/ai";
import type { MemberRole } from "#/lib/shop/capabilities";

/**
 * The consent page's data and pure rules (`docs/mcp.md` §2.4, §4.1.6, §4.2). The API computes what
 * each shop allows (`max_access`, `reauth_for_read_write`); the page only renders it and never
 * offers more.
 */

/** A `mar_` request handle: 24 random bytes, base64url (`docs/mcp.md` §3.2). */
export const CONSENT_REQUEST_RE = /^mar_[A-Za-z0-9_-]{32}$/;

export type ConsentWarning = "unverified_client" | "loopback_only" | "new_client";

export interface ConsentClient {
    name: string;
    verified: boolean;
    kind: "cimd" | "dcr";
    redirect_host: string;
    warnings: string[];
}

export interface ConsentShop {
    slug: string;
    name: string;
    role: MemberRole;
    ai_enabled: boolean;
    max_access: AiAccess | "none";
    reauth_for_read_write: boolean;
    existing_connection: boolean;
}

/** `GET /staff/oauth/requests/:public_id` → `data`. */
export interface ConsentRequest {
    id: string;
    expires_at: string;
    client: ConsentClient;
    requested_access: AiAccess;
    shops: ConsentShop[];
}

/** Error pages the authorize endpoint sends the browser to (`?error=…`) instead of a request. */
export type ConsentErrorKind =
    | "invalid_client"
    | "invalid_redirect_uri"
    | "client_blocked"
    | "impersonation_suspected"
    | "unknown";

const CONSENT_ERRORS: ReadonlySet<string> = new Set([
    "invalid_client",
    "invalid_redirect_uri",
    "client_blocked",
    "impersonation_suspected",
]);

export function consentErrorKind(raw: string): ConsentErrorKind {
    return CONSENT_ERRORS.has(raw) ? (raw as ConsentErrorKind) : "unknown";
}

/** What the page renders. */
export type ConsentState =
    | { kind: "live"; request: ConsentRequest }
    | { kind: "notFound" }
    | { kind: "expired" }
    | { kind: "used" }
    | { kind: "error"; error: ConsentErrorKind };

/** The request's read failure as a page state, or `null` for anything the page must not swallow. */
export function lookupFailure(status: number): ConsentState | null {
    if (status === 404) return { kind: "notFound" };
    if (status === 410) return { kind: "expired" };
    if (status === 409) return { kind: "used" };
    return null;
}

export const KNOWN_WARNINGS: readonly ConsentWarning[] = ["unverified_client", "loopback_only", "new_client"];

/** The warnings the page knows how to word, in a fixed order; an unknown one from a newer API is skipped. */
export function shownWarnings(client: ConsentClient): ConsentWarning[] {
    const given = new Set(client.warnings);
    return KNOWN_WARNINGS.filter((warning) => given.has(warning));
}

/** Whether the person can connect this app to `shop` at all. */
export function canConnect(shop: ConsentShop): boolean {
    return shop.max_access !== "none";
}

/** Why a shop cannot be chosen: the owner turned AI off, or the person's role may not connect this app. */
export function blockedReason(shop: ConsentShop): "aiOff" | "role" | null {
    if (canConnect(shop)) return null;
    return shop.ai_enabled ? "role" : "aiOff";
}

/** The first shop the person can connect, or `null` when none. */
export function initialShop(shops: readonly ConsentShop[]): ConsentShop | null {
    return shops.find(canConnect) ?? null;
}

/** The access levels offered for `shop`: never above its `max_access` (already capped at the request). */
export function accessOptions(shop: ConsentShop | null): AiAccess[] {
    if (shop === null || shop.max_access === "none") return [];
    return shop.max_access === "read_write" ? ["read", "read_write"] : ["read"];
}

/**
 * The preselected access: read for an unverified app (`docs/mcp.md` §4.1.6), else the most the shop
 * offers.
 */
export function defaultAccess(shop: ConsentShop | null, client: ConsentClient): AiAccess | null {
    const options = accessOptions(shop);
    if (options.length === 0) return null;
    if (!client.verified) return "read";
    return options.at(-1) ?? null;
}

/** Read-write needs a fresh re-auth when the API says so for the shop, and always for an unverified app. */
export function needsReauth(shop: ConsentShop | null, access: AiAccess | null, client: ConsentClient): boolean {
    if (shop === null || access !== "read_write") return false;
    return shop.reauth_for_read_write || !client.verified;
}

/** The re-auth purpose bound to this one request (`docs/mcp.md` §7.3). */
export function consentReauthPurpose(requestId: string): string {
    return `ai.consent:${requestId}`;
}
