import { randomUUID } from "node:crypto";

import { MCP_HEADERS } from "../auth/introspection_types";
import { ApiCallFailed, type ApiTransport } from "../lib/api";
import type { Logger } from "../telemetry/log";
import { METRIC, type Metrics } from "../telemetry/metrics";
import type { ApiRequest, ApiResponse, GrantInfo, ToolApi } from "../tools/types";

import { canStepUp, mapApiError } from "./errors";

/**
 * The per-call API face tools use (`docs/mcp.md` §4.9.1): every request carries the grant
 * assertion as the bearer, the service secret, the grant's tenant (never a model value), the tool
 * name, the MCP request id the assertion is bound to, an `Idempotency-Key` on every non-GET,
 * `If-Match` when asked, the plan headers while applying, `traceparent` and the caller IP.
 * Refusals come back as `ToolError` (or an `AuthChallenge` for 401 / read-only grants).
 */

export interface CallContext {
    transport: ApiTransport;
    grant: GrantInfo;
    assertion: string;
    requestId: string;
    tool: string;
    /** The tool's `request_id` argument, else the tool-call UUID. */
    idempotencyBase: string;
    traceparent: string;
    clientIp: string | null;
    /** Where a dashboard-only refusal points. */
    fallbackAdminUrl?: string;
    signal?: AbortSignal;
    metrics: Metrics;
    logger: Logger;
}

/** The headers of one grant request. */
export function grantHeaders(context: CallContext, request: ApiRequest): Record<string, string | undefined> {
    const write = request.method !== "GET";
    return {
        authorization: `Bearer ${context.assertion}`,
        [MCP_HEADERS.tenant]: String(context.grant.tenantId),
        [MCP_HEADERS.tool]: context.tool,
        [MCP_HEADERS.request]: context.requestId,
        [MCP_HEADERS.plan]: request.plan?.publicId,
        [MCP_HEADERS.op]: request.plan === undefined ? undefined : String(request.plan.op),
        [MCP_HEADERS.idempotencyKey]: write
            ? `${context.grant.id}:${context.idempotencyBase}:${request.operationIndex ?? 0}`
            : undefined,
        "if-match": request.ifMatch,
        "content-type": request.body === undefined ? undefined : "application/json",
        traceparent: context.traceparent,
        "x-forwarded-for": context.clientIp ?? undefined,
    };
}

/** The `ToolApi` for one tool call. */
export function createToolApi(context: CallContext): ToolApi {
    return {
        async request<T>(request: ApiRequest): Promise<ApiResponse<T>> {
            const started = Date.now();
            try {
                const response = await context.transport({
                    method: request.method,
                    path: request.path,
                    query: request.query,
                    body: request.body,
                    headers: grantHeaders(context, request),
                    signal: context.signal,
                });
                context.metrics.inc(METRIC.apiCalls, "API calls made by tools", {
                    route: request.route,
                    status: String(response.status),
                });
                return { status: response.status, data: response.data as T, headers: response.headers };
            } catch (error) {
                if (!(error instanceof ApiCallFailed)) throw error;
                context.metrics.inc(METRIC.apiCalls, "API calls made by tools", {
                    route: request.route,
                    status: String(error.status),
                });
                context.logger.info("api call refused", {
                    tool: context.tool,
                    route: request.route,
                    status: error.status,
                    request_id: context.requestId,
                    ms: Date.now() - started,
                    code: readCode(error.body),
                });
                throw mapApiError(
                    { status: error.status, body: error.body, retryAfter: error.retryAfter },
                    { access: context.grant.access, stepUp: canStepUp(context.grant), adminUrl: context.fallbackAdminUrl },
                );
            }
        },
    };
}

function readCode(body: unknown): string | undefined {
    const errors = (body as { errors?: Array<{ code?: unknown }> } | null)?.errors;
    const code = Array.isArray(errors) ? errors[0]?.code : undefined;
    return typeof code === "string" ? code : undefined;
}

/** A fresh tool-call id (the idempotency key base when the tool takes no `request_id`). */
export function newToolCallId(): string {
    return randomUUID();
}
