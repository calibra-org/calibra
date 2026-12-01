import { draftMode } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";

import {
    checkEditorRequest,
    clientIpOf,
    forwardedQuery,
    matchEditorRoute,
    publicOriginOf,
    jsonTooDeep,
    readLimited,
} from "#/composer/runtime/bff";
import { editorCookie, editorTokenFrom, isSecureRequest } from "#/composer/runtime/editor-cookie";
import { EDITOR_SCOPE_COOKIE } from "#/composer/runtime/editor-scope";
import { apiOrigin } from "#/lib/api";
import { SHOPS_ROOT, TENANT_HEADER } from "#/lib/tenant/constants";
import { resolveHost, tenantRefFor } from "#/lib/tenant/resolve-host";

const PRIVATE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

function fail(status: number, code: string): NextResponse {
    return NextResponse.json({ errors: [{ message: code, code }] }, { status, headers: PRIVATE });
}

/**
 * The editor's BFF: `/api/editor/<path>` on the shop's own origin → `/api/v1/composer/<path>`. Only
 * the allowlisted routes pass (`composer/runtime/bff.ts`); the editor cookie becomes
 * `X-Calibra-Editor`, the shop comes from the Host only, and shopper cookies are never forwarded.
 * Writes must be same-origin fetches carrying `x-composer: 1` with the right content type and size
 * (the body is read as a stream and abandoned past the route's limit, chunked or not). The client IP
 * travels only as the edge's `X-Real-IP`.
 * Every response is private + no-store; an upstream 401 (or an exit) clears the cookie, a success
 * rolls its lifetime.
 */
async function handle(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }): Promise<NextResponse> {
    const { path } = await params;
    const matched = matchEditorRoute(request.method, path.join("/"));
    if (!matched) return fail(404, "E_NOT_FOUND");
    const token = editorTokenFrom((name) => request.cookies.get(name)?.value);
    const secure = isSecureRequest(request.headers.get("x-forwarded-proto"));
    if (!token) return fail(401, "E_COMPOSER_SESSION");
    const lengthHeader = request.headers.get("content-length");
    const check = checkEditorRequest(matched.route, {
        method: request.method,
        secFetchSite: request.headers.get("sec-fetch-site"),
        origin: request.headers.get("origin"),
        publicOrigin: publicOriginOf(request.headers, secure),
        marker: request.headers.get("x-composer"),
        contentType: request.headers.get("content-type"),
        contentLength: lengthHeader === null ? null : Number(lengthHeader),
    });
    if (!check.ok) return fail(check.status, `E_EDITOR_${check.reason.toUpperCase().replace(/-/g, "_")}`);

    const tenant = tenantRefFor(resolveHost(request.headers.get("host"), SHOPS_ROOT));
    if (!tenant) return fail(404, "E_NOT_FOUND");
    const headers: Record<string, string> = {
        accept: "application/json",
        "x-calibra-editor": token,
        [TENANT_HEADER]: tenant,
        "accept-language": request.headers.get("x-composer-locale") === "en" ? "en" : "fa",
    };
    const ip = clientIpOf(request.headers);
    if (ip) headers["x-forwarded-for"] = ip;
    const tab = request.headers.get("x-composer-tab");
    if (tab) headers["x-composer-tab"] = tab.slice(0, 36);
    let body: BodyInit | undefined;
    if (matched.route.body !== "none") {
        const buffer = await readLimited(request.body, matched.route.limit);
        if (buffer === null) return fail(413, "E_EDITOR_SIZE");
        if (matched.route.body === "json" && jsonTooDeep(buffer)) return fail(400, "E_EDITOR_TOO_DEEP");
        body = buffer as Uint8Array<ArrayBuffer>;
        headers["content-type"] = request.headers.get("content-type") ?? "application/json";
    }

    let upstream: Response;
    try {
        upstream = await fetch(
            `${apiOrigin()}${matched.upstream}${forwardedQuery(matched.route, request.nextUrl.searchParams)}`,
            {
                method: request.method,
                headers,
                body,
                cache: "no-store",
                signal: AbortSignal.timeout(15_000),
            },
        );
    } catch {
        return fail(502, "E_UPSTREAM");
    }
    const text = await upstream.text();
    const response = new NextResponse(upstream.status === 204 ? null : text, {
        status: upstream.status,
        headers: { ...PRIVATE, "Content-Type": upstream.headers.get("content-type") ?? "application/json" },
    });
    const { name, ...attributes } = editorCookie(secure);
    if (upstream.status === 401 || (matched.route.endsSession && upstream.ok)) {
        response.cookies.set(name, "", { ...attributes, maxAge: 0 });
        /** The session is over: this browser reads the shared cache again. */
        (await draftMode()).disable();
        response.cookies.set(EDITOR_SCOPE_COOKIE, "", { httpOnly: true, secure, sameSite: "strict", path: "/", maxAge: 0 });
    } else if (upstream.ok) {
        response.cookies.set(name, token, attributes);
    }
    return response;
}

export const GET = handle;
export const PUT = handle;
export const POST = handle;
export const DELETE = handle;
