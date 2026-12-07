import { createAdminClient } from "@raayti/sdk";

import { MCP_HEADERS } from "../auth/introspection_types";

/**
 * The ONLY `createAdminClient` call site of `apps/mcp` (`docs/mcp.md` §2.2, §4.9.1; the
 * `raayti/no-direct-sdk-imports` exemption covers `apps/*\/src/lib/api.ts`). The client is built once
 * at boot with the service secret and `Accept-Language: fa`; every call adds its grant headers
 * (assertion, tenant, tool, request id, idempotency key, trace, caller IP) per request.
 *
 * Tools never see this module: they get a `ToolApi` from `src/api/call.ts`, which builds the
 * headers from the grant (never from model input) and maps refusals to tool errors.
 */

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type QueryValue = string | number | boolean | readonly (string | number)[] | undefined;

/** One API request as the transport sends it. */
export interface TransportRequest {
    method: HttpMethod;
    /** Absolute path under the API origin, e.g. `/api/v1/admin/products`. */
    path: string;
    query?: Readonly<Record<string, QueryValue>>;
    body?: unknown;
    headers: Readonly<Record<string, string | undefined>>;
    signal?: AbortSignal;
}

export interface TransportResponse {
    status: number;
    data: unknown;
    headers: Headers;
}

/** A non-2xx answer (or a transport failure, `status: 0`), with what the error mapper needs. */
export class ApiCallFailed extends Error {
    readonly status: number;
    readonly body: unknown;
    readonly retryAfter: number | undefined;

    constructor(status: number, body: unknown, retryAfter?: number) {
        super(`API answered HTTP ${status}`);
        this.name = "ApiCallFailed";
        this.status = status;
        this.body = body;
        this.retryAfter = retryAfter;
    }
}

export type ApiTransport = (request: TransportRequest) => Promise<TransportResponse>;

export interface ApiTransportOptions {
    /** `MCP_API_BASE_URL` (`http://api-mcp:3333`). */
    origin: string;
    serviceSecret: string;
    fetch?: typeof fetch;
    /** Per-call timeout; a long apply re-introspects rather than waiting longer. */
    timeoutMs?: number;
}

/**
 * The untyped face of the openapi-fetch client this module uses: the tools name concrete paths
 * (some not yet in the OpenAPI spec, e.g. `/api/v1/admin/mcp/context`), so the call goes through
 * `request(method, path, init)` with the path already filled.
 */
interface RawClient {
    request(
        method: string,
        url: string,
        init: {
            params?: { query?: Record<string, unknown> };
            body?: unknown;
            headers?: Record<string, string | undefined>;
            signal?: AbortSignal;
        },
    ): Promise<{ data?: unknown; response: Response }>;
    use(...middleware: Array<{ onResponse?: (context: { response: Response }) => Promise<Response | undefined> }>): void;
}

function parseBody(text: string): unknown {
    if (text === "") return null;
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

function retryAfterSeconds(response: Response): number | undefined {
    const raw = response.headers.get("retry-after");
    if (raw === null) return undefined;
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
    const at = Date.parse(raw);
    return Number.isNaN(at) ? undefined : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

/** Build the transport (once, at boot). */
export function createApiTransport(options: ApiTransportOptions): ApiTransport {
    const client = createAdminClient({
        origin: options.origin,
        locale: "fa",
        headers: { [MCP_HEADERS.service]: options.serviceSecret },
        fetch: options.fetch,
    }) as unknown as RawClient;

    /**
     * Registered after the SDK's own error middleware, so it runs first (openapi-fetch walks
     * `onResponse` in reverse): it keeps the status, body and `Retry-After` the mapper needs.
     */
    client.use({
        async onResponse({ response }) {
            if (response.ok) return undefined;
            const text = await response.clone().text();
            throw new ApiCallFailed(response.status, parseBody(text), retryAfterSeconds(response));
        },
    });

    const timeoutMs = options.timeoutMs ?? 30_000;

    return async (request) => {
        const timeout = AbortSignal.timeout(timeoutMs);
        const signal = request.signal === undefined ? timeout : AbortSignal.any([request.signal, timeout]);
        try {
            const result = await client.request(request.method, request.path, {
                params: request.query === undefined ? undefined : { query: { ...request.query } },
                body: request.body,
                headers: { ...request.headers },
                signal,
            });
            return { status: result.response.status, data: result.data ?? null, headers: result.response.headers };
        } catch (error) {
            if (error instanceof ApiCallFailed) throw error;
            throw new ApiCallFailed(0, { errors: [{ message: "Raayti could not be reached.", code: "E_UPSTREAM" }] });
        }
    };
}
