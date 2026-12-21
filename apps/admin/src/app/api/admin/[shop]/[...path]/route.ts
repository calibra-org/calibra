import { cookies } from "next/headers";
import type { NextRequest } from "next/server";

import { apiOrigin, clientIpHeaders } from "#/lib/api-origin";
import { CSRF_COOKIE, getImpersonation, getSession } from "#/lib/auth";
import { csrfMatches, MUTATION_METHODS, proxyShop, resolveLocale, safeUpstreamPath } from "#/lib/bff";
import { clearImpersonation, clearOwnSession, tokenForShop } from "#/lib/session-cookies";
import { TENANT_HEADER } from "#/lib/tenant/constants";

interface RouteContext {
    params: Promise<{ shop: string; path: string[] }>;
}

/**
 * Same-origin proxy to the AdonisJS admin API for one shop: `/api/admin/<shop>/<path>` →
 * `/api/v1/admin/<path>` with `X-Raayti-Tenant: <shop>` (`docs/multi-workspace.md` §5.2.3). The shop
 * comes from the URL, never from `Host`, so download anchors carry it too. The bearer is the
 * impersonation token when one is pinned to this shop, else the session's; it never reaches client
 * JavaScript.
 *
 * - The shop must be a slug (non-digit, not reserved) and every path segment safe
 *   (`safeUpstreamPath`), checked **before** the upstream URL is built.
 * - Mutations require the double-submit `X-CSRF-Token` header.
 * - Only an upstream 401 clears cookies (the session's, or the impersonation's when that token was
 *   used). 403 (`E_ROLE_REQUIRED`), 404 (`E_TENANT_NOT_FOUND`) and 503 (`E_TENANT_UNAVAILABLE`) pass
 *   through untouched: they are about this shop, not about the sign-in.
 */
async function proxy(request: NextRequest, context: RouteContext): Promise<Response> {
    const { shop: rawShop, path } = await context.params;
    const shop = proxyShop(rawShop);
    const upstreamPath = safeUpstreamPath(path);
    if (shop === null || upstreamPath === null) return Response.json({ error: "not_found" }, { status: 404 });

    const [session, impersonation] = await Promise.all([getSession(), getImpersonation()]);
    const bearer = tokenForShop(session, impersonation, shop);
    if (bearer === null) return Response.json({ error: "unauthorized" }, { status: 401 });

    const method = request.method;
    if (
        MUTATION_METHODS.has(method) &&
        !csrfMatches(request.cookies.get(CSRF_COOKIE)?.value, request.headers.get("x-csrf-token"))
    ) {
        return Response.json({ error: "csrf_invalid" }, { status: 403 });
    }

    const upstreamBase = apiOrigin();
    if (typeof upstreamBase !== "string" || upstreamBase.length === 0) {
        return Response.json({ error: "api_base_url_missing" }, { status: 500 });
    }

    const headers: Record<string, string> = {
        ...clientIpHeaders(request.headers),
        authorization: `Bearer ${bearer.token}`,
        "accept-language": resolveLocale(request.headers.get("accept-language")),
        accept: "application/json",
        [TENANT_HEADER]: shop,
    };
    const contentType = request.headers.get("content-type");
    if (MUTATION_METHODS.has(method) && contentType) headers["content-type"] = contentType;
    const ifMatch = request.headers.get("if-match");
    if (ifMatch) headers["if-match"] = ifMatch;

    const init: RequestInit & { duplex?: "half" } = { method, headers, cache: "no-store" };
    if (MUTATION_METHODS.has(method)) {
        const body = await request.arrayBuffer();
        if (body.byteLength > 0) {
            init.body = body;
            init.duplex = "half";
        }
    }

    const upstream = await fetch(`${upstreamBase}/api/v1/admin/${upstreamPath}${request.nextUrl.search}`, init);

    if (upstream.status === 401) {
        const store = await cookies();
        if (bearer.impersonating) clearImpersonation(store);
        else clearOwnSession(store, impersonation !== null);
    }

    const responseHeaders = new Headers();
    /**
     * The headers downstream needs to render binary blobs (file downloads): `content-disposition`
     * names the file, `content-length` drives the progress bar, `x-export-total` reports the matched
     * rows. `x-request-id` names the call, so a failure can be reported to Raayti Support. A streamed
     * Support attachment keeps its safety headers too (`nosniff`, the sandbox CSP, `private, no-store`):
     * member-uploaded bytes are served from this origin and must never be sniffed, run or cached.
     */
    for (const key of [
        "content-type",
        "content-disposition",
        "content-length",
        "x-export-total",
        "x-request-id",
        "x-content-type-options",
        "content-security-policy",
        "cache-control",
    ]) {
        const value = upstream.headers.get(key);
        if (value !== null) responseHeaders.set(key, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export { proxy as DELETE, proxy as GET, proxy as PATCH, proxy as POST, proxy as PUT };
