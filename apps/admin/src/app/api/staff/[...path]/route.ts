import { cookies } from "next/headers";
import type { NextRequest } from "next/server";

import { apiOrigin, clientIpHeaders } from "#/lib/api-origin";
import { CSRF_COOKIE, getImpersonation, getSession } from "#/lib/auth";
import { csrfMatches, isAllowedStaffPath, MUTATION_METHODS, resolveLocale, safeUpstreamPath } from "#/lib/bff";
import { clearOwnSession } from "#/lib/session-cookies";

interface RouteContext {
    params: Promise<{ path: string[] }>;
}

/**
 * Same-origin proxy for the signed-in account: `/api/staff/<path>` → `/api/v1/staff/<path>` with
 * the session's account token and no shop header (`docs/multi-workspace.md` §5.1). Only the profile,
 * invitations, shop creation and re-auth paths pass (`isAllowedStaffPath`). An impersonation token
 * is never used here: the API refuses it on account routes anyway, and an operator must not reach
 * the person's other shops, profile or invitations.
 */
async function proxy(request: NextRequest, context: RouteContext): Promise<Response> {
    const { path } = await context.params;
    const upstreamPath = safeUpstreamPath(path);
    if (upstreamPath === null || !isAllowedStaffPath(upstreamPath)) return Response.json({ error: "not_found" }, { status: 404 });

    const session = await getSession();
    if (session === null) return Response.json({ error: "unauthorized" }, { status: 401 });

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
        ...clientIpHeaders(request.headers),
        authorization: `Bearer ${session.token}`,
        "accept-language": resolveLocale(request.headers.get("accept-language")),
        accept: "application/json",
    };
    const contentType = request.headers.get("content-type");
    if (MUTATION_METHODS.has(method) && contentType) headers["content-type"] = contentType;

    const init: RequestInit & { duplex?: "half" } = { method, headers, cache: "no-store" };
    if (MUTATION_METHODS.has(method)) {
        const body = await request.arrayBuffer();
        if (body.byteLength > 0) {
            init.body = body;
            init.duplex = "half";
        }
    }

    const upstream = await fetch(`${upstreamBase}/api/v1/staff/${upstreamPath}${request.nextUrl.search}`, init);
    if (upstream.status === 401) clearOwnSession(await cookies(), (await getImpersonation()) !== null);

    const responseHeaders = new Headers();
    const type = upstream.headers.get("content-type");
    if (type !== null) responseHeaders.set("content-type", type);
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export { proxy as DELETE, proxy as GET, proxy as PATCH, proxy as POST, proxy as PUT };
