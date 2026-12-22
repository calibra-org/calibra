import { describe, expect, it, vi } from "vitest";

import type { McpEnv } from "../env";
import { ApiCallFailed, type ApiTransport, type TransportRequest } from "../lib/api";
import { silentLogger } from "../telemetry/log";
import { Metrics } from "../telemetry/metrics";
import { ACCESS_TOKEN, makeIntrospection } from "../testing/fixtures";
import { ALL_TOOLS } from "../tools/registry";

import { createApp } from "./router";

const KEY = Buffer.alloc(32, 7).toString("base64url");

const ENV: McpEnv = {
    port: 3004,
    host: "127.0.0.1",
    publicUrl: "https://mcp.raayti.test",
    resourceUrl: "https://mcp.raayti.test/mcp",
    apiBaseUrl: "http://api:3333",
    serviceSecret: KEY,
    requestStateKey: KEY,
    adminOrigin: "https://dashboard.raayti.test",
    allowedHostnames: ["mcp.raayti.test"],
    allowedOriginHostnames: ["claude.ai"],
    grantCallsPerMinute: 60,
    grantConcurrency: 10,
    logLevel: "silent",
};

const CONTEXT = { data: { datetime: { timezone: "Asia/Tehran", now: "2026-12-07T06:30:00.000Z" } } };

function app(
    transport: ApiTransport = async () => ({ status: 200, data: CONTEXT, headers: new Headers() }),
    introspection = makeIntrospection(),
) {
    const introspect = vi.fn(async () => introspection);
    return { app: createApp({ env: ENV, introspect, transport, logger: silentLogger, metrics: new Metrics() }), introspect };
}

function rpc(method: string, params: unknown = {}, headers: Record<string, string> = {}): Request {
    return new Request("https://mcp.raayti.test/mcp", {
        method: "POST",
        headers: {
            host: "mcp.raayti.test",
            authorization: `Bearer ${ACCESS_TOKEN}`,
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "mcp-protocol-version": "2025-06-18",
            ...headers,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
}

/** The JSON-RPC message of a JSON or single-event SSE answer. */
async function message(response: Response): Promise<{ result?: Record<string, any>; error?: unknown }> {
    const body = await response.text();
    if ((response.headers.get("content-type") ?? "").includes("text/event-stream")) {
        const data = body
            .split("\n")
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trim())
            .filter(Boolean)
            .pop();
        return JSON.parse(data ?? "{}");
    }
    return JSON.parse(body);
}

describe("HTTP surface", () => {
    it("answers the health probes and keeps metrics internal", async () => {
        const { app: server } = app();
        expect((await server.fetch(new Request("http://127.0.0.1/health/live"))).status).toBe(200);
        expect((await server.fetch(new Request("http://127.0.0.1/health/ready"))).status).toBe(200);
        expect((await server.fetch(new Request("http://127.0.0.1/metrics"))).status).toBe(200);
        expect(
            (await server.fetch(new Request("http://127.0.0.1/metrics", { headers: { "x-real-ip": "1.2.3.4" } }))).status,
        ).toBe(404);
        await server.close();
        expect((await server.fetch(new Request("http://127.0.0.1/health/ready"))).status).toBe(503);
    });

    it("serves Raayti's icon, which AI apps show beside the server", async () => {
        const { app: server } = app();
        const svg = await server.fetch(new Request("https://mcp.raayti.test/icon.svg"));
        expect(svg.headers.get("content-type")).toBe("image/svg+xml");
        expect(await svg.text()).toContain("<title>Raayti</title>");
        const ico = await server.fetch(new Request("https://mcp.raayti.test/favicon.ico"));
        expect([...new Uint8Array(await ico.arrayBuffer()).slice(0, 4)]).toEqual([0, 0, 1, 0]);
    });

    it("serves the protected resource metadata", async () => {
        const { app: server } = app();
        const response = await server.fetch(
            new Request("https://mcp.raayti.test/.well-known/oauth-protected-resource/mcp", {
                headers: { host: "mcp.raayti.test" },
            }),
        );
        expect(await response.json()).toEqual({
            resource: "https://mcp.raayti.test/mcp",
            authorization_servers: ["https://mcp.raayti.test"],
            scopes_supported: ["shop:read", "shop:write"],
            bearer_methods_supported: ["header"],
            resource_name: "Raayti",
        });
    });

    it("refuses a wrong Host with 421 and a foreign browser Origin with 403", async () => {
        const { app: server, introspect } = app();
        expect((await server.fetch(rpc("tools/list", {}, { host: "evil.test" }))).status).toBe(421);
        expect((await server.fetch(rpc("tools/list", {}, { origin: "https://evil.test" }))).status).toBe(403);
        expect(introspect).not.toHaveBeenCalled();
    });

    it("answers GET and DELETE with 405 and Allow: POST", async () => {
        const { app: server } = app();
        for (const method of ["GET", "DELETE"]) {
            const response = await server.fetch(
                new Request("https://mcp.raayti.test/mcp", { method, headers: { host: "mcp.raayti.test" } }),
            );
            expect(response.status).toBe(405);
            expect(response.headers.get("allow")).toBe("POST");
        }
    });

    it("challenges a missing or foreign token with 401 pointing at the PRM", async () => {
        const { app: server, introspect } = app();
        for (const authorization of ["", "Bearer not-ours"]) {
            const response = await server.fetch(rpc("tools/list", {}, { authorization }));
            expect(response.status).toBe(401);
            expect(response.headers.get("www-authenticate")).toContain(
                'resource_metadata="https://mcp.raayti.test/.well-known/oauth-protected-resource/mcp"',
            );
        }
        expect(introspect).not.toHaveBeenCalled();
    });

    it("refuses a token bound to another resource", async () => {
        const { app: server } = app(undefined, makeIntrospection({ resource: "https://other.test/mcp" }));
        expect((await server.fetch(rpc("tools/list"))).status).toBe(401);
    });
});

describe("MCP over HTTP", () => {
    it("lists the tools with schemas, annotations and the instructions", async () => {
        const { app: server } = app();
        const init = await message(
            await server.fetch(
                rpc("initialize", {
                    protocolVersion: "2025-06-18",
                    capabilities: {},
                    clientInfo: { name: "test", version: "1" },
                }),
            ),
        );
        expect(init.result?.serverInfo).toMatchObject({ name: "raayti" });
        expect(init.result?.instructions).toContain("Raayti");
        const list = await message(await server.fetch(rpc("tools/list")));
        const tools = list.result?.tools as Array<{
            name: string;
            inputSchema: unknown;
            outputSchema: unknown;
            annotations: { readOnlyHint?: boolean };
        }>;
        /** `media_import_url` stays hidden: the grant's policy allows no image imports. */
        expect(tools.map((tool) => tool.name)).toEqual(
            ALL_TOOLS.filter((tool) => tool.name !== "media_import_url").map((tool) => tool.name),
        );
        expect(tools.every((tool) => tool.inputSchema !== undefined && tool.outputSchema !== undefined)).toBe(true);
        for (const tool of tools) expect((tool.outputSchema as { type?: string }).type, tool.name).toBe("object");
        expect(tools.find((tool) => tool.name === "orders_search")?.annotations.readOnlyHint).toBe(true);
    });

    it("calls a tool with the grant headers and the assertion", async () => {
        const seen: TransportRequest[] = [];
        const transport: ApiTransport = async (request) => {
            seen.push(request);
            if (request.path.endsWith("/mcp/context")) return { status: 200, data: CONTEXT, headers: new Headers() };
            return { status: 200, data: { data: [], meta: { total: 0, lastPage: 1 } }, headers: new Headers() };
        };
        const { app: server } = app(transport);
        const result = await message(
            await server.fetch(rpc("tools/call", { name: "orders_search", arguments: { status: ["processing"] } })),
        );
        expect(result.result?.isError).toBeFalsy();
        expect(result.result?.structuredContent).toMatchObject({ items: [], total: 0 });
        const call = seen.find((request) => request.path === "/api/v1/admin/orders")!;
        expect(call.headers).toMatchObject({
            authorization: "Bearer mga_test",
            "X-Raayti-Tenant": "3",
            "X-Raayti-Mcp-Tool": "orders_search",
        });
    });

    it("answers a refused call as a tool error the model can act on", async () => {
        const transport: ApiTransport = async (request) => {
            if (request.path.endsWith("/mcp/context")) return { status: 200, data: CONTEXT, headers: new Headers() };
            throw new ApiCallFailed(429, { errors: [{ code: "E_TOO_MANY_REQUESTS", message: "Slow down" }] }, 30);
        };
        const { app: server } = app(transport);
        const result = await message(await server.fetch(rpc("tools/call", { name: "products_search", arguments: {} })));
        expect(result.result?.isError).toBe(true);
        expect(result.result?.structuredContent).toMatchObject({ error: { code: "RATE_LIMITED", retryable: true } });
    });

    it("turns an API 401 mid-call into an HTTP re-auth challenge", async () => {
        const transport: ApiTransport = async () => {
            throw new ApiCallFailed(401, { errors: [{ code: "E_UNAUTHORIZED", message: "expired" }] });
        };
        const { app: server } = app(transport);
        const response = await server.fetch(
            rpc("tools/call", { name: "send_feedback", arguments: { sentiment: "neutral", text: "hi" } }),
        );
        expect(response.status).toBe(401);
        expect(response.headers.get("www-authenticate")).toContain("invalid_token");
    });

    it("refuses invalid arguments without calling the API", async () => {
        const transport = vi.fn<ApiTransport>(async () => ({ status: 200, data: CONTEXT, headers: new Headers() }));
        const { app: server } = app(transport);
        const result = await message(
            await server.fetch(rpc("tools/call", { name: "products_search", arguments: { price_min: { amount: 5 } } })),
        );
        expect(result.result?.isError ?? result.error !== undefined).toBe(true);
        expect(transport.mock.calls.filter(([request]) => !request.path.endsWith("/mcp/context"))).toEqual([]);
    });
});
