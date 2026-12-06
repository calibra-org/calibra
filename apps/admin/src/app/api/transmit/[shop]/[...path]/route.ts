import { cookies } from "next/headers";
import type { NextRequest } from "next/server";

import { apiOrigin } from "#/lib/api-origin";
import { CSRF_COOKIE, getImpersonation, getSession } from "#/lib/auth";
import { csrfMatches, MUTATION_METHODS, proxyShop, resolveLocale, safeUpstreamPath } from "#/lib/bff";
import { clearImpersonation, clearOwnSession, tokenForShop } from "#/lib/session-cookies";
import { TENANT_HEADER } from "#/lib/tenant/constants";

interface RouteContext {
    params: Promise<{ shop: string; path: string[] }>;
}

/**
 * Same-origin proxy for `@adonisjs/transmit`'s SSE routes, per shop (`docs/multi-workspace.md`
 * §2.4). The client's base URL is `<origin>/<shop>`, so it calls `/<shop>/__transmit/events` (GET,
 * the EventSource) and `/<shop>/__transmit/{subscribe,unsubscribe}` (POST); `next.config.ts`
 * rewrites those here. The shop goes upstream as `X-Raayti-Tenant`, so the staff guard re-reads the
 * membership and the channel callbacks run in that shop.
 *
 * The events response is `text/event-stream`; returning `upstream.body` streams it without
 * buffering. `cache-control: no-transform` is mirrored so no intermediate proxy compresses the SSE
 * wire. Only a 401 clears cookies: a 403 or 404 is about this shop, not about the sign-in.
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
    if (!upstreamBase) return Response.json({ error: "api_base_url_missing" }, { status: 500 });

    const headers: Record<string, string> = {
        authorization: `Bearer ${bearer.token}`,
        "accept-language": resolveLocale(request.headers.get("accept-language")),
        /** SSE handshake uses `accept: text/event-stream`; subscribe uses JSON. Default safely. */
        accept: "text/event-stream, application/json",
        [TENANT_HEADER]: shop,
    };
    const contentType = request.headers.get("content-type");
    if (MUTATION_METHODS.has(method) && contentType) headers["content-type"] = contentType;

    const init: RequestInit & { duplex?: "half" } = { method, headers };
    if (MUTATION_METHODS.has(method)) {
        const body = await request.arrayBuffer();
        if (body.byteLength > 0) {
            init.body = body;
            init.duplex = "half";
        }
    }

    const upstream = await fetch(`${upstreamBase}/__transmit/${upstreamPath}${request.nextUrl.search}`, init);

    if (upstream.status === 401) {
        const store = await cookies();
        if (bearer.impersonating) clearImpersonation(store);
        else clearOwnSession(store, impersonation !== null);
    }

    const responseHeaders = new Headers();
    for (const key of ["content-type", "cache-control", "connection", "x-accel-buffering"]) {
        const value = upstream.headers.get(key);
        if (value !== null) responseHeaders.set(key, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export { proxy as GET, proxy as POST };
