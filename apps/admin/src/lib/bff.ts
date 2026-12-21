import { hasLocale } from "next-intl";

import { routing } from "#/lib/i18n/routing";
import { isShopSlug } from "#/lib/tenant/constants";

/**
 * Shared rules of the same-origin proxies (`/api/admin/<shop>/…`, `/api/staff/…`,
 * `/api/transmit/<shop>/…`), kept free of server-only modules so they are unit tested.
 */

export const MUTATION_METHODS: ReadonlySet<string> = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** The shop param of a proxy route: a shop slug (non-digit, not reserved), else `null`. */
export function proxyShop(raw: string | undefined): string | null {
    return isShopSlug(raw) ? raw : null;
}

/**
 * The upstream path of a catch-all param, every segment percent-encoded again, or `null` when any
 * segment is empty, `.`, `..`, or holds `/` or `\` once decoded. Joining raw segments would let
 * `..%2F` climb out of `/api/v1/admin/` with the forwarded bearer attached
 * (`docs/multi-workspace.md` §2.2).
 */
export function safeUpstreamPath(segments: readonly string[] | undefined): string | null {
    if (!segments || segments.length === 0) return null;
    const out: string[] = [];
    for (const raw of segments) {
        let decoded = raw;
        try {
            decoded = decodeURIComponent(raw);
        } catch {
            /** A literal `%` that is not an escape: keep the segment as given. */
        }
        if (decoded === "" || decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\")) return null;
        out.push(encodeURIComponent(decoded));
    }
    return out.join("/");
}

/** The double-submit check of a mutation: the `X-CSRF-Token` header equals the CSRF cookie. */
export function csrfMatches(cookieToken: string | undefined, headerToken: string | null): boolean {
    return (
        typeof cookieToken === "string" &&
        cookieToken.length > 0 &&
        typeof headerToken === "string" &&
        headerToken === cookieToken
    );
}

/**
 * Picks the first tag from a comma-separated `Accept-Language` value (drops `q=` weights) and
 * validates it against the configured locale list. Falls back to the admin's default locale when
 * the header is missing, malformed, or carries a locale we don't ship.
 */
export function resolveLocale(header: string | null): string {
    if (header === null) return routing.defaultLocale;
    const primary = header.split(",")[0]?.split(";")[0]?.trim() ?? "";
    return hasLocale(routing.locales, primary) ? primary : routing.defaultLocale;
}

/**
 * The account-level paths the `/api/staff` proxy forwards: the profile, invitations, shop creation,
 * the shop list's per-shop summary, re-auth and denying an AI app's connection request (`docs/mcp.md` §2.4; reading the request is a
 * server render, approving it a shop call). Sign-in, sign-out, the handoff and impersonation stop never pass (they have their own
 * server actions and routes), so a stolen CSRF value cannot reach them through the proxy.
 */
export function isAllowedStaffPath(path: string): boolean {
    return (
        path === "me" ||
        /^me\/(password|avatar|email|email\/confirm|phone|phone\/confirm)$/.test(path) ||
        path === "invitations" ||
        /^invitations\/\d+\/(accept|decline)$/.test(path) ||
        path === "shops" ||
        path === "shops/summary" ||
        path === "auth/reauth" ||
        path === "auth/reauth/code" ||
        /^oauth\/requests\/mar_[A-Za-z0-9_-]+\/deny$/.test(path)
    );
}
