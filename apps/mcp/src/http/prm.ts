/**
 * Protected Resource Metadata (RFC 9728, `docs/mcp.md` §2.6): served at
 * `/.well-known/oauth-protected-resource/mcp` (path-aware, the form the 401 challenge names) and at
 * the bare `/.well-known/oauth-protected-resource` for clients that probe the root. The
 * authorization server is the same public host (`https://mcp.<d>`), served by the API behind the edge.
 */

export const PRM_PATH = "/.well-known/oauth-protected-resource";

export const SCOPES_SUPPORTED = ["shop:read", "shop:write"] as const;

export interface ProtectedResourceMetadata {
    resource: string;
    authorization_servers: string[];
    scopes_supported: string[];
    bearer_methods_supported: string[];
    resource_name: string;
}

/** The PRM document for `publicUrl` (`https://mcp.<d>`). */
export function protectedResourceMetadata(publicUrl: string): ProtectedResourceMetadata {
    return {
        resource: `${publicUrl}/mcp`,
        authorization_servers: [publicUrl],
        scopes_supported: [...SCOPES_SUPPORTED],
        bearer_methods_supported: ["header"],
        resource_name: "Raayti",
    };
}

/** The URL the `WWW-Authenticate` challenge advertises. */
export function prmUrl(publicUrl: string): string {
    return `${publicUrl}${PRM_PATH}/mcp`;
}

/** Whether `path` is one of the PRM routes. */
export function isPrmPath(path: string): boolean {
    return path === PRM_PATH || path === `${PRM_PATH}/mcp`;
}

/** The HTTP answer for a PRM route (GET / HEAD → the document; OPTIONS → CORS preflight; else 405). */
export function prmResponse(request: Request, publicUrl: string): Response {
    const cors = {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, OPTIONS",
        "access-control-allow-headers": "mcp-protocol-version",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response(null, { status: 405, headers: { ...cors, allow: "GET, OPTIONS" } });
    }
    return Response.json(protectedResourceMetadata(publicUrl), {
        headers: { ...cors, "cache-control": "public, max-age=3600" },
    });
}
