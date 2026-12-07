import { validateHostHeader, validateOriginHeader } from "@modelcontextprotocol/server";

/**
 * Host and Origin validation for the MCP endpoint (`docs/mcp.md` §2.2 step 2). Both allowlists hold
 * hostnames, not origins. A wrong `Host` is a misdirected request (421); a browser `Origin` that is
 * not listed is refused (403). A missing `Origin` passes: CLI and server-side clients send none.
 */

function jsonRpcError(status: number, message: string, headers: Record<string, string> = {}): Response {
    return Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, { status, headers });
}

/** 421 when the `Host` header is not an allowed hostname, else `undefined`. */
export function hostGuard(request: Request, allowedHostnames: string[]): Response | undefined {
    const result = validateHostHeader(request.headers.get("host"), allowedHostnames);
    return result.ok ? undefined : jsonRpcError(421, "Misdirected request");
}

/** 403 when a present `Origin` is not an allowed hostname, else `undefined`. */
export function originGuard(request: Request, allowedOriginHostnames: string[]): Response | undefined {
    const result = validateOriginHeader(request.headers.get("origin"), allowedOriginHostnames);
    return result.ok ? undefined : jsonRpcError(403, "Origin not allowed");
}

/** Headers a browser client needs for an allowed origin (none for non-browser clients). */
export function corsHeaders(request: Request): Record<string, string> {
    const origin = request.headers.get("origin");
    if (origin === null || origin === "") return {};
    return {
        "access-control-allow-origin": origin,
        vary: "Origin",
        "access-control-expose-headers": "www-authenticate, mcp-protocol-version, mcp-session-id",
    };
}

/** The CORS preflight answer for an allowed origin. */
export function preflight(request: Request): Response {
    return new Response(null, {
        status: 204,
        headers: {
            ...corsHeaders(request),
            "access-control-allow-methods": "POST, OPTIONS",
            "access-control-allow-headers":
                "authorization, content-type, accept, mcp-protocol-version, mcp-session-id, last-event-id, traceparent, tracestate",
            "access-control-max-age": "600",
        },
    });
}

const IP = /^[0-9a-fA-F:.]{2,45}$/;

/**
 * The caller's IP from Caddy's `X-Real-IP` (overwritten by the edge on every request), validated with
 * the dashboard's rule; `null` without an edge. A client-sent `X-Forwarded-For` is never read.
 */
export function callerIp(request: Request): string | null {
    const ip = request.headers.get("x-real-ip")?.trim();
    return ip !== undefined && IP.test(ip) ? ip : null;
}

/** Whether the request came from inside (no edge headers): for `/metrics`. */
export function isInternalRequest(request: Request): boolean {
    return !request.headers.has("x-real-ip") && !request.headers.has("x-forwarded-for");
}
