import {
    type AuthInfo,
    type CallToolResult,
    McpServer,
    type ServerContext,
    TRACEPARENT_META_KEY,
} from "@modelcontextprotocol/server";

import { createToolApi, newToolCallId } from "../api/call";
import { AuthChallenge, ToolError, toolError } from "../api/errors";
import type { AuthExtra } from "../auth/grant";
import { capText } from "../conventions/budget";
import { adminPath, adminUrl } from "../conventions/links";
import { INSTRUCTIONS } from "../instructions";
import type { ApiTransport } from "../lib/api";
import type { Logger } from "../telemetry/log";
import { METRIC, type Metrics } from "../telemetry/metrics";
import { nextTraceparent } from "../telemetry/trace";
import { toolsFor, toolsetsFor } from "../tools/registry";
import { fetchShopContext, type ShopContext } from "../tools/shop_context";
import type { AnyToolDefinition, GrantInfo, ToolContext, ToolErrorPayload } from "../tools/types";

import type { GrantLimits } from "./limits";

/**
 * Builds the `McpServer` for one MCP HTTP request (`docs/mcp.md` §2.2): the factory
 * `createMcpHandler` calls with the request's `AuthInfo`. The tool list is a pure function of the
 * grant (role, access, policy), registered in registry order; every tool call goes through
 * {@link runTool}, which builds the grant-bound API face, applies the in-process limits, and turns
 * results and refusals into MCP results.
 */

export const SERVER_INFO = { name: "raayti", title: "Raayti", version: "1.0.0" } as const;

/** {@link SERVER_INFO} with the logo an AI app shows beside the server, served by this app's own host. */
export function serverInfo(publicUrl: string) {
    return {
        ...SERVER_INFO,
        icons: [{ src: new URL("/icon.svg", publicUrl).href, mimeType: "image/svg+xml", sizes: ["any"] }],
    };
}

/** Per-HTTP-request state shared by the factory and the HTTP layer. */
export interface RequestState {
    extra: AuthExtra;
    grant: GrantInfo;
    /** Set when a tool hit a refusal that must be answered as an HTTP challenge. */
    challenge: AuthChallenge["kind"] | null;
    /** The memoised shop context of this request. */
    shopContext: Promise<ShopContext> | null;
}

export interface ServerDeps {
    transport: ApiTransport;
    adminOrigin: string;
    /** This server's own origin, where its icon lives. */
    publicUrl: string;
    limits: GrantLimits;
    logger: Logger;
    metrics: Metrics;
    /** `createRequestStateCodec(...).verify`, for multi-round-trip tools. */
    verifyRequestState: (state: string, ctx: ServerContext) => Promise<unknown>;
}

/** The MCP result of a refusal: `isError`, the payload as `structuredContent`, one line of text. */
export function errorResult(payload: ToolErrorPayload): CallToolResult {
    const line = `${payload.code}: ${payload.message} ${payload.fix}`.trim();
    return {
        isError: true,
        content: [{ type: "text", text: capText(line) }],
        structuredContent: { error: { ...payload } },
    };
}

function readTraceparent(ctx: ServerContext): unknown {
    const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
    const meta = ctx.mcpReq._meta as Record<string, unknown> | undefined;
    return envelope?.[TRACEPARENT_META_KEY] ?? meta?.[TRACEPARENT_META_KEY] ?? meta?.traceparent;
}

function readRequestId(args: unknown): string | undefined {
    const value = (args as { request_id?: unknown } | null)?.request_id;
    return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** Run one tool call as the request's grant. */
export async function runTool(
    tool: AnyToolDefinition,
    args: unknown,
    ctx: ServerContext,
    state: RequestState,
    deps: ServerDeps,
): Promise<CallToolResult> {
    const started = Date.now();
    const { grant, extra } = state;
    const record = (result: string) => {
        deps.metrics.inc(METRIC.toolCalls, "Tool calls by outcome", { tool: tool.name, result });
        deps.metrics.inc(
            METRIC.toolDurationMs,
            "Total tool call time in milliseconds",
            { tool: tool.name },
            Date.now() - started,
        );
        deps.logger.info("tool call", {
            tool: tool.name,
            result,
            grant_id: grant.id,
            tenant_id: grant.tenantId,
            request_id: extra.requestId,
            ms: Date.now() - started,
        });
    };

    const release = deps.limits.acquire(grant.id);
    if (release === null) {
        record("rate_limited");
        return errorResult(
            toolError("RATE_LIMITED", "Too many tool calls on this connection.", { vars: { retry_after: 10 } }).payload,
        );
    }

    const toolCallId = newToolCallId();
    const shopAdminUrl = (path: string) => adminUrl(deps.adminOrigin, grant.shop.slug, path);
    const api = createToolApi({
        transport: deps.transport,
        grant,
        assertion: extra.assertion,
        requestId: extra.requestId,
        tool: tool.name,
        idempotencyBase: readRequestId(args) ?? toolCallId,
        traceparent: nextTraceparent(readTraceparent(ctx)),
        clientIp: extra.clientIp,
        fallbackAdminUrl: shopAdminUrl(adminPath("dashboard")),
        signal: ctx.mcpReq.signal,
        metrics: deps.metrics,
        logger: deps.logger,
    });
    const progressToken = (ctx.mcpReq._meta as { progressToken?: string | number } | undefined)?.progressToken;
    const toolContext: ToolContext = {
        grant,
        requestId: extra.requestId,
        toolCallId,
        api,
        shopContext: () => {
            state.shopContext ??= fetchShopContext(api);
            return state.shopContext;
        },
        toolsets: toolsetsFor(grant),
        adminUrl: shopAdminUrl,
        progress: async (done, total, message) => {
            if (progressToken === undefined) return;
            await ctx.mcpReq.notify({
                method: "notifications/progress",
                params: { progressToken, progress: done, total, message },
            });
        },
        signal: ctx.mcpReq.signal,
    };

    try {
        const result = await tool.handler(args, toolContext);
        if (!result.ok) {
            record(result.error.code);
            return errorResult(result.error);
        }
        record("ok");
        return {
            content: [{ type: "text", text: capText(result.text) }],
            structuredContent: result.structuredContent as Record<string, unknown>,
        };
    } catch (error) {
        if (error instanceof ToolError) {
            record(error.payload.code);
            return errorResult(error.payload);
        }
        if (error instanceof AuthChallenge) {
            state.challenge = error.kind;
            record(error.kind);
            const code = error.kind === "reauth" ? "SHOP_UNAVAILABLE" : "READ_ONLY";
            return errorResult(toolError(code, error.message).payload);
        }
        record("exception");
        deps.logger.error("tool failed", { tool: tool.name, request_id: extra.requestId, error });
        return errorResult(toolError("UPSTREAM_ERROR", "The tool failed unexpectedly.").payload);
    } finally {
        release();
    }
}

/** The `McpServer` for one request: instructions, and the grant's tools in registry order. */
export function buildServer(state: RequestState, deps: ServerDeps): McpServer {
    const server = new McpServer(serverInfo(deps.publicUrl), {
        instructions: INSTRUCTIONS,
        capabilities: { tools: {} },
        cacheHints: { "tools/list": { ttlMs: 0, cacheScope: "private" } },
        requestState: { verify: deps.verifyRequestState },
    });
    for (const tool of toolsFor(state.grant)) {
        server.registerTool(
            tool.name,
            {
                title: tool.title,
                description: tool.description,
                inputSchema: tool.input,
                outputSchema: tool.output,
                annotations: { title: tool.title, ...tool.annotations },
            },
            (args: unknown, ctx: ServerContext) => runTool(tool, args, ctx, state, deps),
        );
    }
    return server;
}

/** Placeholder for an unauthenticated factory call (never served: the HTTP layer authenticates first). */
export function missingAuth(authInfo: AuthInfo | undefined): never {
    throw new Error(`MCP request reached the factory without verified auth (${authInfo === undefined ? "none" : "foreign"})`);
}
