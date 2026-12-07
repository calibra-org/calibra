import { z } from "zod";

import { dateOut, dateOutput } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyOutput } from "../../conventions/money";
import { conventionsOf, num, ok, optional, READ_ANNOTATIONS, text } from "../common";
import type { ToolDefinition } from "../types";

/**
 * `shop_overview` (`docs/mcp.md` §5.2): the first call of a conversation. One context call (the shop,
 * the member, the connection, the policy, today's budgets, the clock), plus today's numbers from the
 * dashboard report (with `analytics.view`) and the order counts (with `orders.manage`).
 */

const input = z.object({}).strict();

const output = z.object({
    shop: z.object({ slug: z.string(), name: z.string(), storefront_url: z.string().nullable() }),
    member: z.object({ name: z.string().nullable(), role: z.enum(["owner", "admin", "staff"]) }),
    connection: z.object({
        access: z.enum(["read", "read_write"]),
        client: z.string().nullable(),
        kind: z.enum(["oauth", "personal"]),
    }),
    policy: z.object({ enabled: z.boolean(), staff_mode: z.enum(["off", "read", "read_write"]) }),
    now: dateOutput,
    timezone: z.string(),
    today: z.object({ orders: z.number().nullable(), revenue: moneyOutput.nullable() }),
    open_orders: z.object({
        to_fulfil: z
            .number()
            .nullable()
            .describe(
                "Orders right now in «در حال پردازش» (processing) or «در انتظار بررسی» (on_hold): paid or confirmed, not yet shipped.",
            ),
        awaiting_payment: z
            .number()
            .nullable()
            .describe("Orders right now in «در انتظار پرداخت» (status pending): placed, not paid yet."),
    }),
    low_stock_bestsellers: z.number().nullable().describe("Best-selling products at or under their low-stock threshold."),
    budgets_today: z.record(z.string(), z.object({ used: z.number(), limit: z.number().nullable() })),
    capabilities: z.array(z.string()),
    toolsets: z.array(z.string()),
    admin_url: z.string(),
});

interface DashboardBody {
    data?: {
        kpis?: { orders_today?: { value?: unknown }; revenue_today?: { value?: unknown } };
        low_stock_bestsellers?: unknown;
    };
}

interface CountsBody {
    data?: Record<string, unknown>;
}

export const shopOverview: ToolDefinition<typeof input, typeof output> = {
    name: "shop_overview",
    title: "Shop overview",
    description:
        "Shop overview / خلاصه فروشگاه: the connected shop, today's date (Jalali and Gregorian), the member's role, the access level, today's orders and revenue, and which tool groups are available. Call it first in a conversation.",
    toolset: "core",
    access: "read",
    capability: null,
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.mcp.context", "admin.reports.dashboard", "admin.orders.counts"],
    async handler(_args, ctx) {
        const { grant } = ctx;
        const [context, dashboard, counts] = await Promise.all([
            conventionsOf(ctx),
            grant.capabilities.has("analytics.view")
                ? optional(() =>
                      ctx.api.request<DashboardBody>({
                          route: "admin.reports.dashboard",
                          method: "GET",
                          path: "/api/v1/admin/reports/dashboard",
                          query: { days: 7 },
                      }),
                  )
                : Promise.resolve(null),
            grant.capabilities.has("orders.manage")
                ? optional(() =>
                      ctx.api.request<CountsBody>({
                          route: "admin.orders.counts",
                          method: "GET",
                          path: "/api/v1/admin/orders/counts",
                      }),
                  )
                : Promise.resolve(null),
        ]);
        const raw = context.raw;
        const kpis = dashboard?.data?.data?.kpis;
        const statusCounts = counts?.data?.data;
        const toFulfil =
            statusCounts === undefined ? null : (num(statusCounts.processing) ?? 0) + (num(statusCounts.on_hold) ?? 0);
        const awaitingPayment = statusCounts === undefined ? null : (num(statusCounts.pending) ?? 0);

        const budgets: Record<string, { used: number; limit: number | null }> = {};
        for (const [metric, value] of Object.entries(raw.budgets_today ?? {})) {
            budgets[metric] = { used: num(value?.used) ?? 0, limit: num(value?.limit) };
        }

        const structured: z.infer<typeof output> = {
            shop: {
                slug: grant.shop.slug,
                name: text(raw.shop?.name) ?? grant.shop.name,
                storefront_url: text(raw.shop?.storefront_url),
            },
            member: { name: text(raw.member?.name), role: grant.role },
            connection: { access: grant.access, client: grant.client?.name ?? null, kind: grant.kind },
            policy: {
                enabled: raw.policy?.enabled ?? grant.policy.enabled,
                staff_mode: raw.policy?.staff_mode ?? grant.policy.staffMode,
            },
            now: dateOut(context.now, context.timezone),
            timezone: context.timezone,
            today: {
                orders: num(kpis?.orders_today?.value),
                revenue: maybeMoneyOut(num(kpis?.revenue_today?.value), context.money),
            },
            open_orders: { to_fulfil: toFulfil, awaiting_payment: awaitingPayment },
            low_stock_bestsellers: num(dashboard?.data?.data?.low_stock_bestsellers),
            budgets_today: budgets,
            capabilities: Array.isArray(raw.member?.capabilities) ? raw.member.capabilities : [...grant.capabilities].sort(),
            toolsets: [...ctx.toolsets],
            admin_url: ctx.adminUrl(adminPath("dashboard")),
        };

        const parts = [
            `Shop «${structured.shop.name}» (${grant.shop.slug}). You act as ${grant.role} with ${grant.access === "read" ? "read-only" : "read-write"} access${grant.client ? ` via ${grant.client.name}` : ""}.`,
            `Now: ${structured.now.display} (Jalali ${structured.now.jalali}, ISO ${structured.now.iso}, ${context.timezone}).`,
        ];
        const today: string[] = [];
        if (structured.today.orders !== null) today.push(`${structured.today.orders} orders`);
        if (structured.today.revenue !== null) today.push(`revenue ${structured.today.revenue.display}`);
        if (today.length > 0) parts.push(`Today: ${today.join(", ")}.`);
        const open: string[] = [];
        if (toFulfil !== null) open.push(`${toFulfil} orders to fulfil (processing or on hold)`);
        if (awaitingPayment !== null) open.push(`${awaitingPayment} awaiting payment (status pending)`);
        if (structured.low_stock_bestsellers !== null) open.push(`${structured.low_stock_bestsellers} best sellers low on stock`);
        if (open.length > 0) parts.push(`Right now: ${open.join(", ")}.`);
        if (!structured.policy.enabled) parts.push("The owner turned AI access off for this shop.");
        parts.push(`Tool groups: ${structured.toolsets.join(", ") || "none"}.`);
        return ok(structured, parts.join(" "));
    },
};
