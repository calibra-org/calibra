import type { MoneyFormatConfig } from "@raayti/shared/money";

import type { MemberRole, StaffMode } from "../auth/introspection_types";
import { DEFAULT_TIMEZONE } from "../conventions/dates";
import { readMoneyFormat } from "../conventions/money";

import type { ToolApi } from "./types";

/**
 * `GET /api/v1/admin/mcp/context` (`docs/mcp.md` §4.7): one call for `shop_overview` and for the
 * money and date conventions of every tool (currency config, shop zone, server clock).
 */

/** The wire shape (§4.7); every block optional so a partial answer still serves the conventions. */
export interface McpContextResponse {
    shop?: { slug?: string; name?: string; storefront_url?: string | null };
    member?: { id?: number; name?: string | null; role?: MemberRole; capabilities?: string[] };
    connection?: { id?: number; access?: "read" | "read_write"; client_name?: string | null };
    policy?: { enabled?: boolean; staff_mode?: StaffMode };
    budgets_today?: Record<string, { used?: number; limit?: number | null }>;
    currency?: Record<string, unknown> & { code?: string };
    datetime?: { timezone?: string; now?: string };
}

/** The context tools read, normalised. */
export interface ShopContext {
    raw: McpContextResponse;
    timezone: string;
    /** The API's clock at the time of the call (falls back to this process's clock). */
    now: Date;
    currencyCode: string;
    money: MoneyFormatConfig;
}

/** Normalise the wire answer. */
export function readShopContext(raw: McpContextResponse | null): ShopContext {
    const body = raw ?? {};
    const parsedNow = body.datetime?.now === undefined ? Number.NaN : Date.parse(body.datetime.now);
    return {
        raw: body,
        timezone: body.datetime?.timezone || DEFAULT_TIMEZONE,
        now: Number.isNaN(parsedNow) ? new Date() : new Date(parsedNow),
        currencyCode: typeof body.currency?.code === "string" ? body.currency.code : "IRT",
        money: readMoneyFormat(body.currency),
    };
}

export const MCP_CONTEXT_ROUTE = "admin.mcp.context";
export const MCP_CONTEXT_PATH = "/api/v1/admin/mcp/context";

/** Fetch the context; `{ data: … }` and a bare object are both accepted. */
export async function fetchShopContext(api: ToolApi): Promise<ShopContext> {
    const response = await api.request<unknown>({ route: MCP_CONTEXT_ROUTE, method: "GET", path: MCP_CONTEXT_PATH });
    const body = response.data as { data?: McpContextResponse } | McpContextResponse | null;
    const data =
        body !== null && typeof body === "object" && "data" in body && typeof body.data === "object"
            ? body.data
            : (body as McpContextResponse | null);
    return readShopContext(data ?? null);
}
