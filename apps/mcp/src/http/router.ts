import {
    type AuthInfo,
    bearerAuthChallengeResponse,
    createMcpHandler,
    createRequestStateCodec,
    OAuthError,
    requireBearerAuth,
} from "@modelcontextprotocol/server";

import { AuthChallenge } from "../api/errors";
import { authExtra, grantInfo } from "../auth/grant";
import type { Introspect } from "../auth/introspect";
import { createVerifier } from "../auth/verifier";
import type { McpEnv } from "../env";
import type { ApiTransport } from "../lib/api";
import { uuidv7 } from "../lib/uuid";
import { buildServer, missingAuth, type RequestState, type ServerDeps } from "../mcp/build_server";
import { createGrantLimits, type GrantLimits } from "../mcp/limits";
import type { Logger } from "../telemetry/log";
import { METRIC, type Metrics } from "../telemetry/metrics";

import { FAVICON_ICO, ICON_SVG } from "./brand_icon";
import { callerIp, corsHeaders, hostGuard, isInternalRequest, originGuard, preflight } from "./guards";
import { isPrmPath, prmResponse, prmUrl } from "./prm";

/**
 * The whole HTTP surface of `apps/mcp` as one web-standard `fetch` (`docs/mcp.md` §2.2), wrapped once
 * for `node:http` by `toNodeHandler` in `server.ts`:
 *
 * - `POST /mcp`: Host and Origin checks, bearer auth through introspection, then the one MCP handler
 *   created at boot. `GET` / `DELETE /mcp` answer 405 (`Allow: POST`).
 * - `/.well-known/oauth-protected-resource[/mcp]`: the PRM document.
 * - `/icon.svg`, `/favicon.ico`: Raayti's icon, which AI apps show beside the server.
 * - `/health/live`, `/health/ready`: probes (no Host check; the container healthcheck dials
 *   `127.0.0.1`).
 * - `/metrics`: Prometheus text, internal only (refused when the edge's headers are present).
 */

/** The largest JSON-RPC body accepted (the edge caps at 2 MB as well). */
export const MAX_BODY_BYTES = 2_000_000;

const READ_SCOPES = ["shop:read"];
const WRITE_SCOPES = ["shop:read", "shop:write"];

export interface AppDeps {
    env: McpEnv;
    introspect: Introspect;
    transport: ApiTransport;
    logger: Logger;
    metrics: Metrics;
    limits?: GrantLimits;
}

export interface App {
    fetch(request: Request): Promise<Response>;
    /** Stop taking MCP requests (readiness goes 503) and close the handler. */
    close(): Promise<void>;
}

function withHeaders(response: Response, headers: Record<string, string>): Response {
    if (Object.keys(headers).length === 0) return response;
    const merged = new Headers(response.headers);
    for (const [key, value] of Object.entries(headers)) merged.set(key, value);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers: merged });
}

function iconResponse(body: string | Uint8Array<ArrayBuffer>, type: string): Response {
    return new Response(body, { headers: { "content-type": type, "cache-control": "public, max-age=86400" } });
}

function isJson(response: Response): boolean {
    return (response.headers.get("content-type") ?? "").includes("application/json");
}

function isEventStream(response: Response): boolean {
    return (response.headers.get("content-type") ?? "").includes("text/event-stream");
}

/**
 * Hold an SSE answer until its first `data:` event has arrived, then hand back a response that
 * replays what was read and streams the rest. Lets the router see a challenge raised by a tool
 * whose result is the first event (every call that sent no progress first) before any status is
 * committed. A tool that streamed progress first keeps its in-band tool error instead.
 */
async function peekEventStream(response: Response): Promise<Response> {
    if (response.body === null) return response;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const chunks: Uint8Array[] = [];
    let text = "";
    let done = false;
    while (!done) {
        const next = await reader.read();
        if (next.done) {
            done = true;
            break;
        }
        chunks.push(next.value);
        text += decoder.decode(next.value, { stream: true });
        if (/(^|\n)data:[^\n]*\n\n/.test(text)) break;
    }
    const replay = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of chunks) controller.enqueue(chunk);
            if (done) controller.close();
        },
        async pull(controller) {
            const next = await reader.read();
            if (next.done) controller.close();
            else controller.enqueue(next.value);
        },
        cancel(reason) {
            return reader.cancel(reason);
        },
    });
    return new Response(replay, { status: response.status, statusText: response.statusText, headers: response.headers });
}

export function createApp(deps: AppDeps): App {
    const { env, logger, metrics } = deps;
    const limits =
        deps.limits ?? createGrantLimits({ callsPerMinute: env.grantCallsPerMinute, concurrency: env.grantConcurrency });
    const resourceMetadataUrl = prmUrl(env.publicUrl);
    const expectedResource = new URL(env.resourceUrl);
    const states = new WeakMap<AuthInfo, RequestState>();
    let closing = false;

    const codec = createRequestStateCodec({
        key: Buffer.from(env.requestStateKey, "base64url"),
        bind: (ctx) => `${authExtra(ctx.http?.authInfo)?.grant.id ?? "none"}:${ctx.mcpReq.method}`,
    });

    const serverDeps: ServerDeps = {
        transport: deps.transport,
        adminOrigin: env.adminOrigin,
        publicUrl: env.publicUrl,
        limits,
        logger,
        metrics,
        verifyRequestState: (state, ctx) => codec.verify(state, ctx),
    };

    const handler = createMcpHandler(
        ({ authInfo }) => {
            const state = authInfo === undefined ? undefined : states.get(authInfo);
            return state === undefined ? missingAuth(authInfo) : buildServer(state, serverDeps);
        },
        {
            legacy: "stateless",
            maxRequestBodySize: MAX_BODY_BYTES,
            onerror: (error) => logger.warn("mcp handler error", { error }),
        },
    );

    const challenge = (kind: AuthChallenge["kind"]): Response =>
        bearerAuthChallengeResponse(
            new OAuthError(kind === "reauth" ? "invalid_token" : "insufficient_scope", new AuthChallenge(kind).message),
            { requiredScopes: kind === "reauth" ? READ_SCOPES : WRITE_SCOPES, resourceMetadataUrl },
        );

    async function serveMcp(request: Request): Promise<Response> {
        const hostRefused = hostGuard(request, env.allowedHostnames);
        if (hostRefused) return hostRefused;
        const originRefused = originGuard(request, env.allowedOriginHostnames);
        if (originRefused) return originRefused;
        const cors = corsHeaders(request);

        if (request.method === "OPTIONS") return preflight(request);
        if (request.method !== "POST") {
            return new Response(null, { status: 405, headers: { ...cors, allow: "POST" } });
        }
        if (closing) return withHeaders(Response.json({ error: "shutting_down" }, { status: 503 }), cors);

        const requestId = uuidv7();
        const bearer = requireBearerAuth({
            verifier: createVerifier({ introspect: deps.introspect, requestId, clientIp: callerIp(request), logger, metrics }),
            requiredScopes: READ_SCOPES,
            resourceMetadataUrl,
            expectedResource,
        });
        const auth = await bearer(request);
        if (auth instanceof Response) return withHeaders(auth, cors);

        const extra = authExtra(auth);
        if (extra === null) return withHeaders(challenge("reauth"), cors);
        const state: RequestState = { extra, grant: grantInfo(extra), challenge: null, shopContext: null };
        states.set(auth, state);

        let response = await handler.fetch(request, { authInfo: auth });
        if (isEventStream(response)) response = await peekEventStream(response);
        if (state.challenge !== null && (isJson(response) || isEventStream(response))) {
            await response.body?.cancel();
            return withHeaders(challenge(state.challenge), cors);
        }
        return withHeaders(response, cors);
    }

    async function route(request: Request): Promise<Response> {
        const path = new URL(request.url).pathname;
        if (path === "/health/live") return Response.json({ status: "ok" });
        if (path === "/health/ready") {
            return closing ? Response.json({ status: "closing" }, { status: 503 }) : Response.json({ status: "ok" });
        }
        if (path === "/metrics") {
            if (!isInternalRequest(request)) return new Response("Not found", { status: 404 });
            return new Response(metrics.render(), { headers: { "content-type": "text/plain; version=0.0.4" } });
        }
        if (isPrmPath(path)) {
            return hostGuard(request, env.allowedHostnames) ?? prmResponse(request, env.publicUrl);
        }
        if (path === "/mcp") return serveMcp(request);
        if (request.method === "GET" && path === "/icon.svg") return iconResponse(ICON_SVG, "image/svg+xml");
        if (request.method === "GET" && path === "/favicon.ico") {
            return iconResponse(Buffer.from(FAVICON_ICO, "base64"), "image/x-icon");
        }
        return new Response("Not found", { status: 404 });
    }

    return {
        async fetch(request) {
            let response: Response;
            try {
                response = await route(request);
            } catch (error) {
                logger.error("request failed", { error });
                response = Response.json({ error: "server_error" }, { status: 500 });
            }
            metrics.inc(METRIC.httpRequests, "HTTP requests by status", { status: String(response.status) });
            return response;
        },
        async close() {
            closing = true;
            await handler.close();
        },
    };
}
