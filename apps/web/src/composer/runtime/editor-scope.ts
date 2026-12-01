/**
 * The editor's Draft Mode scope (security review finding 4). Next's Draft Mode cookie
 * (`__prerender_bypass`) has ONE value per build, so any merchant who opens their own editor learns
 * it; with any `ces_`-shaped editor cookie it would switch the cache off on every shop. So
 * `/__editor/start` also sets {@link EDITOR_SCOPE_COOKIE}: an HMAC over the shop host, an expiry and a
 * hash of THIS editor session's token, under a key only the web servers hold. The proxy honours Draft
 * Mode only when that scope verifies for the request's host and editor cookie (no network call), and
 * at most {@link DRAFT_RENDERS_PER_MINUTE} times a minute per editor session; otherwise it strips
 * Draft Mode and the request is served from the shoppers' cache.
 *
 * The key is derived from `STOREFRONT_REVALIDATE_SECRET` (every replica shares it, and production
 * needs it for the webhook anyway); without it, a random per-process key (one replica: dev, tests).
 * Web Crypto only, so the proxy and route handlers share it.
 */

/** The scope cookie (httpOnly, SameSite=Strict, host-only, the editor cookie's lifetime). */
export const EDITOR_SCOPE_COOKIE = "calibra_editor_scope";

/** How long a scope is valid (the API's absolute editor-session limit). */
export const EDITOR_SCOPE_TTL_SECONDS = 8 * 60 * 60;

/** Draft (uncached) renders one editor session may cause per minute before the proxy serves cached pages. */
export const DRAFT_RENDERS_PER_MINUTE = 120;

const VERSION = "v1";
const encoder = new TextEncoder();
const G = globalThis as { __calibraEditorScopeKey?: Promise<CryptoKey> };

function base64url(bytes: ArrayBuffer | Uint8Array): string {
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let binary = "";
    for (const byte of view) binary += String.fromCharCode(byte);
    return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** The HMAC key: derived from `secret` (or a per-process random secret when there is none). */
export function scopeKey(secret: string | undefined = process.env.STOREFRONT_REVALIDATE_SECRET): Promise<CryptoKey> {
    if (secret && secret.length >= 32) {
        return crypto.subtle.importKey(
            "raw",
            encoder.encode(`calibra-editor-scope|${secret}`),
            { name: "HMAC", hash: "SHA-256" },
            false,
            ["sign", "verify"],
        );
    }
    G.__calibraEditorScopeKey ??= crypto.subtle.importKey(
        "raw",
        crypto.getRandomValues(new Uint8Array(32)),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign", "verify"],
    );
    return G.__calibraEditorScopeKey;
}

async function tokenHash(token: string): Promise<string> {
    return base64url(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
}

function normalizeHost(host: string): string {
    return host.trim().toLowerCase();
}

async function signature(key: CryptoKey, host: string, expires: number, token: string): Promise<string> {
    const message = `${VERSION}|${normalizeHost(host)}|${expires}|${await tokenHash(token)}`;
    return base64url(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/** The scope cookie value for an editor session on `host`: `v1.<expires unix s>.<signature>`. */
export async function signEditorScope(input: {
    host: string;
    token: string;
    nowSeconds: number;
    key: CryptoKey;
}): Promise<string> {
    const expires = input.nowSeconds + EDITOR_SCOPE_TTL_SECONDS;
    return `${VERSION}.${expires}.${await signature(input.key, input.host, expires, input.token)}`;
}

/** Whether a scope value was signed for this host and this editor token, and has not expired. */
export async function verifyEditorScope(
    value: string | null | undefined,
    input: { host: string | null; token: string | null; nowSeconds: number; key: CryptoKey },
): Promise<boolean> {
    if (!value || !input.host || !input.token) return false;
    const match = /^v1\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(value);
    if (!match) return false;
    const expires = Number(match[1]);
    if (expires <= input.nowSeconds || expires > input.nowSeconds + EDITOR_SCOPE_TTL_SECONDS) return false;
    const expected = await signature(input.key, input.host, expires, input.token);
    if (expected.length !== match[2]!.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ match[2]!.charCodeAt(i);
    return diff === 0;
}

/**
 * A fixed-window counter of Draft Mode renders per editor session (per process). Bounded: the oldest
 * sessions are dropped first past `max` entries.
 */
export class DraftRenderLimiter {
    private readonly windows = new Map<string, { start: number; count: number }>();

    private readonly perMinute: number;
    private readonly max: number;

    constructor(perMinute = DRAFT_RENDERS_PER_MINUTE, max = 5_000) {
        this.perMinute = perMinute;
        this.max = max;
    }

    /** Count one draft render for `session`; `false` when it is over the minute's budget. */
    allow(session: string, nowMs: number): boolean {
        const current = this.windows.get(session);
        if (!current || nowMs - current.start >= 60_000) {
            this.windows.delete(session);
            this.windows.set(session, { start: nowMs, count: 1 });
            while (this.windows.size > this.max) this.windows.delete(this.windows.keys().next().value!);
            return true;
        }
        current.count += 1;
        return current.count <= this.perMinute;
    }
}
