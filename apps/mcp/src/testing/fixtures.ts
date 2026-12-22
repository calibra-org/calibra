import { expect } from "vitest";

import { capabilitiesFor } from "../auth/grant";
import type { GrantAccess, IntrospectionActive, MemberRole } from "../auth/introspection_types";
import { readShopContext, type McpContextResponse } from "../tools/shop_context";
import type { AnyToolDefinition, ApiRequest, ApiResponse, GrantInfo, ToolApi, ToolContext } from "../tools/types";

/**
 * Test fixtures shared by the vitest suites: a grant, an introspection answer and a tool context
 * whose API is a route-keyed stub. Never imported by the service itself.
 */

export const ACCESS_TOKEN = `mat_${"a".repeat(43)}`;
export const PERSONAL_TOKEN = `raayti_mpt_${"b".repeat(46)}`;

export function makeGrant(role: MemberRole = "owner", access: GrantAccess = "read_write"): GrantInfo {
    return {
        id: 7,
        kind: "oauth",
        access,
        tenantId: 3,
        shop: { slug: "volta", name: "ولتا" },
        accountId: 11,
        userId: 5,
        role,
        capabilities: capabilitiesFor(role),
        client: { id: 2, name: "Claude", verified: true },
        policy: { enabled: true, staffMode: "read_write", mediaImport: false },
    };
}

export function makeIntrospection(
    overrides: Partial<IntrospectionActive> = {},
    grant: Partial<IntrospectionActive["grant"]> = {},
): IntrospectionActive {
    return {
        active: true,
        token_kind: "access",
        expires_at: "2030-01-01T00:00:00.000Z",
        scopes: ["shop:read", "shop:write"],
        resource: "https://mcp.raayti.test/mcp",
        grant: {
            id: 7,
            kind: "oauth",
            access: "read_write",
            tenant_id: 3,
            shop_slug: "volta",
            shop_name: "ولتا",
            account_id: 11,
            user_id: 5,
            role: "owner",
            client: { id: 2, name: "Claude", redirect_host: "claude.ai", verified: true },
            ...grant,
        },
        policy: { enabled: true, staff_mode: "read_write", media_import: false },
        assertion: "mga_test",
        assertion_expires_at: "2030-01-01T00:00:00.000Z",
        ...overrides,
    };
}

/** 2026-12-07 10:00 in Tehran (06:30Z): a Monday; Jalali 1405-09-16. */
export const NOW = new Date("2026-12-07T06:30:00.000Z");

export const CONTEXT: McpContextResponse = {
    shop: { slug: "volta", name: "ولتا", storefront_url: "https://volta.raayti.com" },
    member: { id: 5, name: "Sara", role: "owner", capabilities: [] },
    connection: { id: 7, access: "read_write", client_name: "Claude" },
    policy: { enabled: true, staff_mode: "read_write" },
    budgets_today: { customer_rows: { used: 3, limit: 500 } },
    datetime: { timezone: "Asia/Tehran", now: NOW.toISOString() },
};

export type Route = (request: ApiRequest) => unknown;

export interface StubApi extends ToolApi {
    calls: ApiRequest[];
}

/**
 * A {@link ToolApi} answering from `routes` (keyed by route name). A route value that is a function
 * gets the request; a thrown error propagates as the API client's would. `statuses` names the routes
 * that answer something other than 200.
 */
export function stubApi(routes: Record<string, unknown>, statuses: Record<string, number> = {}): StubApi {
    const calls: ApiRequest[] = [];
    return {
        calls,
        async request<T>(request: ApiRequest): Promise<ApiResponse<T>> {
            calls.push(request);
            if (!(request.route in routes)) throw new Error(`unexpected route ${request.route}`);
            const entry = routes[request.route];
            const data = typeof entry === "function" ? (entry as Route)(request) : entry;
            return { status: statuses[request.route] ?? 200, data: data as T, headers: new Headers() };
        },
    };
}

export function makeCtx(api: ToolApi, grant: GrantInfo = makeGrant(), context: McpContextResponse | null = CONTEXT): ToolContext {
    return {
        grant,
        requestId: "req-1",
        toolCallId: "call-1",
        api,
        shopContext: async () => readShopContext(context),
        toolsets: ["core", "catalog", "orders", "analytics"],
        adminUrl: (path) => `https://dashboard.raayti.test/${grant.shop.slug}${path}`,
        progress: async () => undefined,
        signal: new AbortController().signal,
    };
}

/** Run `tool` and return its structured content, checked against its output schema. */
// oxlint-disable-next-line typescript/no-explicit-any -- test helper reads loosely typed structured content
export async function runOk<T extends AnyToolDefinition>(tool: T, args: unknown, ctx: ToolContext): Promise<Record<string, any>> {
    const parsed = tool.input.parse(args);
    const result = await tool.handler(parsed, ctx);
    if (!result.ok) throw new Error(`tool failed: ${JSON.stringify(result.error)}`);
    tool.output.parse(result.structuredContent);
    expect(result.text.length).toBeLessThanOrEqual(1_500);
    return { ...(result.structuredContent as object), __text: result.text };
}
