import { locales } from "@raayti/shared/i18n";

import { type AdminHost, classifyAdminHost, hostPort } from "./resolve-host";

/**
 * What an old per-shop admin host answers (`docs/multi-workspace.md` §6.1). Every page answers a
 * 308 to `dashboard.<domain>/<locale?>/<slug>/<rest>` with the query kept; the account pages and the two
 * token landings map to their root-level homes; stale-tab API and SSE calls get a JSON 404
 * `E_MOVED` (their cookies are bound to the old host, so they would fail anyway).
 */
export type LegacyAnswer = { kind: "redirect"; location: string } | { kind: "moved" } | { kind: "notFound" };

export interface LegacyRequest {
    /** The raw `Host` header. */
    host: string | null;
    /** The request path (already parsed by the URL parser: no scheme, no host). */
    pathname: string;
    /** The raw query, with its leading `?`, or `""`. */
    search: string;
    /** `X-Forwarded-Proto` from the edge (dev hosts only; production always redirects to https). */
    forwardedProto?: string | null;
    /** The admin host; defaults to `NEXT_PUBLIC_ADMIN_ROOT`. */
    root?: string;
}

const LOCALES: ReadonlySet<string> = new Set(locales);

/**
 * The legacy answer for a request, or `null` when the host is not a legacy one (the app serves it).
 *
 * `Location` is built by concatenation from the configured admin root (or the matched spin host),
 * never from the raw `Host` and never with `new URL(rest, base)`, so a `rest` of `//evil.com` cannot
 * escape the origin: everything after the origin starts with exactly one `/`. The redirect is
 * unconditional (no shop lookup), so it reveals nothing about which shops exist.
 */
export function legacyRedirectTarget(request: LegacyRequest): LegacyAnswer | null {
    const host = classifyAdminHost(request.host, request.root);
    if (host.kind === "canonical") return null;
    if (host.kind === "invalid") return { kind: "notFound" };

    const origin = canonicalOrigin(host, request.host ?? "", request.forwardedProto);
    const path = normalizePath(request.pathname);
    const search = request.search.startsWith("?") && request.search.length > 1 ? request.search : "";

    if (path === "/api/signup-handoff" || path === "/api/impersonate") {
        return { kind: "redirect", location: `${origin}${path}${search}` };
    }
    if (path === "/api" || path.startsWith("/api/") || isTransmitPath(path)) return { kind: "moved" };

    const { locale, rest } = splitLocale(path);
    const prefix = locale === null ? "" : `/${locale}`;
    if (rest === "/login") {
        return { kind: "redirect", location: `${origin}${prefix}/login?next=${encodeURIComponent(`/${host.slug}`)}` };
    }
    if (rest === "/forgot-password" || rest === "/reset-password") {
        return { kind: "redirect", location: `${origin}${prefix}${rest}${search}` };
    }
    if (rest === "/unknown-shop") return { kind: "redirect", location: `${origin}/` };
    if (rest === "/profile") return { kind: "redirect", location: `${origin}${prefix}/account` };

    const tail = rest === "/" ? "" : rest;
    return { kind: "redirect", location: `${origin}${prefix}/${host.slug}${tail}${search}` };
}

/**
 * The single admin origin for a legacy host: always `https://<root>` in production; a dev or spin
 * host (`*.localhost`) keeps the request's port and the scheme the edge reports.
 */
function canonicalOrigin(
    host: Extract<AdminHost, { kind: "legacy" }>,
    rawHost: string,
    forwardedProto: string | null | undefined,
): string {
    if (!host.canonicalHost.endsWith("localhost")) return `https://${host.canonicalHost}`;
    const proto = forwardedProto?.split(",")[0]?.trim() === "https" ? "https" : "http";
    return `${proto}://${host.canonicalHost}${hostPort(rawHost)}`;
}

/** Collapses any run of leading `/` or `\` into one `/`, and backslashes into slashes. */
function normalizePath(pathname: string): string {
    const slashed = pathname.replace(/\\/g, "/");
    const rest = slashed.replace(/^\/+/, "");
    return `/${rest}`;
}

function isTransmitPath(path: string): boolean {
    return path === "/__transmit" || path.startsWith("/__transmit/") || /^\/[^/]+\/__transmit(?:\/|$)/.test(path);
}

function splitLocale(path: string): { locale: string | null; rest: string } {
    const first = path.split("/")[1] ?? "";
    if (!LOCALES.has(first)) return { locale: null, rest: path };
    const rest = path.slice(first.length + 1);
    return { locale: first, rest: rest === "" ? "/" : rest };
}
