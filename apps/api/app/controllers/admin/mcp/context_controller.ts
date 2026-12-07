import type { HttpContext } from "@adonisjs/core/http";

import { CAPABILITIES, can } from "#authz/capabilities";
import { isMcpNever } from "#authz/mcp_policy";
import {
    AI_BUDGET_COUNTERS,
    AI_BUDGET_TIMEZONE,
    type AiBudgetMetric,
    budgetDay,
    budgetLimitsFor,
} from "#services/ai/policy_defaults";
import { resolveCurrencyConfig } from "#services/currency_config_service";
import { storefrontUrlForTenant } from "#services/platform/storefront_url";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";

/** Today's usage of every counter budget of the member, read on the request transaction. */
async function usageToday(tenantId: bigint, userId: number): Promise<Record<string, number>> {
    const rows = (await currentTrx()
        .from("ai_budget_usage")
        .where("tenant_id", String(tenantId))
        .where("user_id", String(userId))
        .where("day", budgetDay())
        .select("metric", "entity_key", "amount")) as Array<{ metric: string; entity_key: string; amount: string | number }>;
    const used: Record<string, number> = {};
    for (const row of rows) {
        /** The distinct-products metric counts one row per product; the others sum their counter row. */
        const delta = row.entity_key === "" ? Number(row.amount) : 1;
        used[row.metric] = (used[row.metric] ?? 0) + delta;
    }
    return used;
}

/**
 * One call for `shop_overview` (`docs/mcp.md` §4.7): the shop, the member and the capabilities a grant
 * may use, the connection, the policy, today's budgets, the currency config and the shop clock. Grant
 * requests only (`mcp: "only"`; a dashboard session gets the 404 of an unknown route).
 */
export default class AdminMcpContextController {
    /** `GET /api/v1/admin/mcp/context`. */
    async show(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "private, no-store");
        const mcp = ctx.mcp!;
        const guard = ctx.auth.use("staff");
        const membership = guard.getUserOrFail();
        const tenantId = currentTenantId();
        const tenant = await resolveTenantByRef(String(tenantId));
        const slug = tenant?.slug ?? "";
        const currency = await resolveCurrencyConfig();
        const used = await usageToday(tenantId, mcp.grant.userId);
        const storefrontUrl = await storefrontUrlForTenant(tenantId, slug);
        const limits = budgetLimitsFor(mcp.grant.role, mcp.policy.budgets);
        const budgets: Partial<Record<AiBudgetMetric, { used: number; limit: number }>> = {};
        for (const metric of AI_BUDGET_COUNTERS) budgets[metric] = { used: used[metric] ?? 0, limit: limits[metric] };

        return {
            data: {
                shop: { slug, name: tenant?.name ?? "", storefront_url: storefrontUrl },
                member: {
                    id: Number(membership.id),
                    name: membership.displayName ?? guard.account?.displayName ?? "",
                    role: membership.role,
                    capabilities: CAPABILITIES.filter(
                        (capability) => can(membership.role, capability) && !isMcpNever(capability),
                    ),
                },
                connection: { id: mcp.grant.id, access: mcp.effectiveAccess, client_name: mcp.clientName },
                policy: { enabled: mcp.policy.enabled, staff_mode: mcp.policy.staffMode },
                budgets_today: budgets,
                currency: {
                    code: currency.displayCode,
                    base_code: currency.baseCode,
                    symbol: currency.symbol,
                    position: currency.position,
                    thousand_sep: currency.thousandSep,
                    decimal_sep: currency.decimalSep,
                    decimals: currency.numDecimals,
                    base_ratio: currency.baseRatio,
                },
                datetime: { timezone: AI_BUDGET_TIMEZONE, now: new Date().toISOString() },
            },
        };
    }
}
