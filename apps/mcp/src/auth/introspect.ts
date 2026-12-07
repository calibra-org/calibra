import { type IntrospectionResponse, MCP_HEADERS } from "./introspection_types";

/**
 * The introspection client (`docs/mcp.md` §4.8): `POST <MCP_API_BASE_URL>/internal/mcp/introspect`
 * with the service secret, once per MCP HTTP request, never cached. It sends no `X-Forwarded-For`
 * (the API's `internalNetwork` gate refuses one).
 */

export type Introspect = (token: string, requestId: string) => Promise<IntrospectionResponse>;

/** Introspection could not answer (network, 5xx, a misconfigured secret): not the client's fault. */
export class IntrospectionUnavailable extends Error {
    readonly status: number | null;

    constructor(message: string, status: number | null) {
        super(message);
        this.name = "IntrospectionUnavailable";
        this.status = status;
    }
}

export interface IntrospectOptions {
    apiBaseUrl: string;
    serviceSecret: string;
    timeoutMs?: number;
    fetch?: typeof fetch;
}

function isResponse(body: unknown): body is IntrospectionResponse {
    if (typeof body !== "object" || body === null) return false;
    const active = (body as { active?: unknown }).active;
    if (active === false) return true;
    if (active !== true) return false;
    const record = body as Record<string, unknown>;
    return typeof record.assertion === "string" && typeof record.grant === "object" && record.grant !== null;
}

/** Build the introspection call. */
export function createIntrospect(options: IntrospectOptions): Introspect {
    const doFetch = options.fetch ?? fetch;
    const url = `${options.apiBaseUrl}/internal/mcp/introspect`;
    const timeoutMs = options.timeoutMs ?? 5_000;
    return async (token, requestId) => {
        let response: Response;
        try {
            response = await doFetch(url, {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    accept: "application/json",
                    [MCP_HEADERS.service]: options.serviceSecret,
                },
                body: JSON.stringify({ token, request_id: requestId }),
                signal: AbortSignal.timeout(timeoutMs),
            });
        } catch (error) {
            throw new IntrospectionUnavailable(`introspection request failed: ${(error as Error).name}`, null);
        }
        if (response.status !== 200) {
            throw new IntrospectionUnavailable(`introspection answered HTTP ${response.status}`, response.status);
        }
        const body: unknown = await response.json().catch(() => null);
        if (!isResponse(body)) throw new IntrospectionUnavailable("introspection answered an unexpected body", 200);
        return body;
    };
}
