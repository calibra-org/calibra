import type { z } from "zod";

import type { GrantAccess, GrantKind, MemberRole, StaffMode } from "../auth/introspection_types";

import type { ShopContext } from "./shop_context";

/**
 * The tool contract (`docs/mcp.md` §5.1). Every tool of the nine sets is a `ToolDefinition`; the
 * registry builds a grant's tool list from these alone (a pure function of the grant). Reviewers
 * check each tool against the rules in §5.1 (all four annotations explicit, `.strict()` input, an
 * output schema, a compact text block, `shop` + `admin_url` on writes, constant descriptions).
 */

/** The nine tool sets, in registry order. */
export const TOOLSETS = [
    "core",
    "catalog",
    "orders",
    "customers",
    "marketing",
    "content",
    "settings",
    "analytics",
    "sales_invoices",
] as const;
export type Toolset = (typeof TOOLSETS)[number];

/**
 * The capabilities a tool may require (`apps/api/app/authz/capabilities.ts`). The never-list
 * (ownership, team, payments, billing, domains, impersonation, `ai.*`) is deliberately absent: no
 * tool ever needs one.
 */
export type Capability =
    | "analytics.view"
    | "catalog.manage"
    | "orders.manage"
    | "sales_invoices.manage"
    | "customers.manage"
    | "marketing.manage"
    | "content.manage"
    | "design.manage"
    | "settings.view"
    | "settings.manage"
    | "profile.self";

/** The four MCP tool annotations, always set explicitly. */
export interface ToolAnnotations {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
}

/** 0 read; 1 single reversible write; 2 preview → `plan_apply`; 3 dashboard approval (§7.1). */
export type ToolTier = 0 | 1 | 2 | 3;

/** The grant a tool call acts as, from introspection (`AuthInfo.extra`). */
export interface GrantInfo {
    id: number;
    kind: GrantKind;
    /** Effective access after the staff-mode cap. */
    access: GrantAccess;
    tenantId: number;
    shop: { slug: string; name: string };
    accountId: number;
    userId: number;
    role: MemberRole;
    /** Capabilities the role holds (filled from `GET /admin/mcp/context` or the role matrix). */
    capabilities: ReadonlySet<Capability>;
    client: { id: number; name: string; verified: boolean } | null;
    policy: { enabled: boolean; staffMode: StaffMode; mediaImport: boolean };
}

/** One API call a tool makes; `route` is the API route name (checked against `MCP_ROUTE_POLICY`). */
export interface ApiRequest {
    route: string;
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    /** Path under the API origin, e.g. `/api/v1/admin/products/12`. */
    path: string;
    query?: Readonly<Record<string, string | number | boolean | readonly (string | number)[] | undefined>>;
    body?: unknown;
    /** `If-Match` (a product's `updated_at`). */
    ifMatch?: string;
    /** Operation index for the `Idempotency-Key` (`<grant>:<key>:<n>`); defaults to 0. */
    operationIndex?: number;
    /** While applying a plan: `X-Raayti-Mcp-Plan` + `X-Raayti-Mcp-Op`. */
    plan?: { publicId: string; op: number };
}

export interface ApiResponse<T> {
    status: number;
    data: T;
    headers: Headers;
}

/** The per-call API client a handler gets (built in `src/lib/api.ts`). Throws `ToolError` on refusals. */
export interface ToolApi {
    request<T = unknown>(request: ApiRequest): Promise<ApiResponse<T>>;
}

/** Everything a handler may use besides its arguments. */
export interface ToolContext {
    grant: GrantInfo;
    /** The MCP request id the assertion is bound to (`X-Raayti-Mcp-Request`). */
    requestId: string;
    /** The tool-call id (UUID): the idempotency key when the tool takes no `request_id`. */
    toolCallId: string;
    api: ToolApi;
    /**
     * The shop context (`GET /admin/mcp/context`: currency, clock, member, budgets), fetched at most
     * once per MCP request and shared by every tool call in it.
     */
    shopContext(): Promise<ShopContext>;
    /** The tool sets this grant sees (registry order), for `shop_overview`. */
    toolsets: readonly Toolset[];
    /** `${MCP_ADMIN_ORIGIN}/${slug}${path}` (§6.8). */
    adminUrl(path: string): string;
    /** Progress notifications (SSE) for long tools; a no-op when the client sent no progress token. */
    progress(done: number, total?: number, message?: string): Promise<void>;
    signal: AbortSignal;
}

/** Stable error codes the model sees (§6.6). */
export type ToolErrorCode =
    | "ROLE_REQUIRED"
    | "READ_ONLY"
    | "NOT_AVAILABLE_OVER_AI"
    | "AI_DISABLED"
    | "SHOP_UNAVAILABLE"
    | "NOT_FOUND"
    | "BUDGET_EXCEEDED"
    | "PLAN_INVALID"
    | "IN_PROGRESS"
    | "STALE"
    | "INVALID_INPUT"
    | "FIELD_NOT_ALLOWED"
    | "LOCKED"
    | "RATE_LIMITED"
    | "UPSTREAM_ERROR"
    | "AMBIGUOUS"
    | "PHASE_2"
    | "INVALID_MONEY"
    | "CURSOR_MISMATCH";

/** `structuredContent.error` of a tool error (`isError: true`). */
export interface ToolErrorPayload {
    code: ToolErrorCode;
    message: string;
    fix: string;
    retryable: boolean;
    required_role?: MemberRole;
    required_access?: GrantAccess;
    candidates?: ReadonlyArray<{ id: number | string; label: string }>;
    field?: string;
    admin_url?: string;
    /** `BUDGET_EXCEEDED` only: a person can approve the change in the dashboard (an `over_budget` plan). */
    approvable?: boolean;
}

/** A handler's answer: the structured content (must satisfy `output`) and the ≤ 1,500-char text block. */
export type ToolResult<O> =
    | { ok: true; structuredContent: O; text: string }
    | { ok: false; error: ToolErrorPayload; text: string };

/** One tool (§5.1). */
export interface ToolDefinition<I extends z.ZodObject = z.ZodObject, O extends z.ZodType = z.ZodType> {
    /** snake_case, ≤ 64 chars, unique, no `raayti_` prefix. */
    name: string;
    /** Short English title. */
    title: string;
    /** English; first line = what + when; bilingual keywords up front. A constant: no shop data. */
    description: string;
    toolset: Toolset;
    /** Write tools are hidden on read connections. */
    access: "read" | "write";
    /** Hidden when the role lacks it (any-of for an array). */
    capability: Capability | readonly Capability[] | null;
    /** Extra visibility rule, e.g. `media_import_url` needs `policy.mediaImport`. */
    visibleWhen?: (grant: GrantInfo) => boolean;
    tier: ToolTier;
    annotations: ToolAnnotations;
    /** zod, `.strict()`. */
    input: I;
    /** zod; becomes `outputSchema`. */
    output: O;
    /** Route names it may call; a test checks them against the API's `MCP_ROUTE_POLICY`. */
    apiRoutes: readonly string[];
    handler(args: z.infer<I>, ctx: ToolContext): Promise<ToolResult<z.infer<O>>>;
}

/** A definition with its generics erased, as the sets and the registry hold them. */
// oxlint-disable-next-line typescript/no-explicit-any -- the registry stores tools of every input and output shape
export type AnyToolDefinition = ToolDefinition<any, any>;
