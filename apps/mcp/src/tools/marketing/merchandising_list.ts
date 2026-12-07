import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyOutput } from "../../conventions/money";
import { cursorInput, limitInput } from "../../conventions/pagination";
import { conventionsOf, num, ok, READ_ANNOTATIONS, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

import { localPage, type Row, rowsOf, windowOf, windowOutput } from "./shared";

/**
 * `merchandising_list` (`docs/mcp.md` §5.6): deals (پیشنهاد ویژه), collections (مجموعه) and banners,
 * in display order. Banners are read only: they are sections of the storefront design, changed with
 * `draft_update`. Without `placement`, the banner kind lists the placements and their counts.
 */

const KINDS = ["deal", "collection", "banner"] as const;
const DEAL_STATUSES = ["live", "scheduled", "sold_out", "ended", "inactive"] as const;

const input = z
    .object({
        kind: z.enum(KINDS),
        status: z.enum(DEAL_STATUSES).optional().describe("Deals only: live, scheduled, sold_out, ended or inactive."),
        placement: z
            .string()
            .trim()
            .regex(/^[a-z0-9_]{1,40}$/)
            .optional()
            .describe("Banners only: a placement key; omit to list the placements."),
        limit: limitInput(),
        cursor: cursorInput,
    })
    .strict();

const item = z.object({
    id: z.union([z.number(), z.string()]),
    name: z.string(),
    status: z.string().optional(),
    active: z.boolean().optional(),
    position: z.number().nullable().optional(),
    window: windowOutput.optional(),
    product: z.object({ id: z.number(), name: z.string().nullable(), variation_id: z.number().nullable() }).optional(),
    deal_price: moneyOutput.nullable().optional(),
    regular_price: moneyOutput.nullable().optional(),
    discount_percent: z.number().nullable().optional(),
    sold: z.object({ count: z.number(), cap: z.number().nullable() }).optional(),
    type: z.string().optional(),
    slug: z.string().optional(),
    product_count: z.number().optional(),
    is_public: z.boolean().optional(),
    show_on_home: z.boolean().optional(),
    banner_count: z.number().optional(),
    live_count: z.number().optional(),
});
type Item = z.infer<typeof item>;

const output = z.object({
    kind: z.string(),
    items: z.array(item),
    total: z.number(),
    counts: z.record(z.string(), z.number()).optional(),
    next_cursor: z.string().nullable(),
    admin_url: z.string(),
    note: z.string().optional(),
});
type Output = z.infer<typeof output>;

function dealOf(row: Row, context: ShopContext): Item {
    const product = (row.product ?? {}) as Row;
    const variation = (row.variation ?? null) as Row | null;
    const name = text(product.name) ?? `#${num(product.id) ?? 0}`;
    const label = variation === null ? null : text(variation.label);
    return {
        id: num(row.id) ?? 0,
        name: label === null ? name : `${name} (${label})`,
        status: text(row.status) ?? "unknown",
        active: row.is_active === true,
        position: num(row.position),
        window: windowOf(row.starts_at, row.ends_at, context),
        product: {
            id: num(product.id) ?? 0,
            name: text(product.name),
            variation_id: variation === null ? null : num(variation.id),
        },
        deal_price: maybeMoneyOut(num(row.deal_price), context.money),
        regular_price: maybeMoneyOut(num(row.regular_price), context.money),
        discount_percent: num(row.discount_percent),
        sold: { count: num(row.quantity_sold) ?? 0, cap: num(row.quantity_cap) },
    };
}

function collectionOf(row: Row): Item {
    return {
        id: num(row.id) ?? 0,
        name: text(row.title) ?? text(row.slug) ?? "",
        type: text(row.type) ?? "manual",
        slug: text(row.slug) ?? "",
        position: num(row.position),
        product_count: num(row.product_count) ?? 0,
        is_public: row.is_public === true,
        show_on_home: row.show_on_home === true,
    };
}

/** The Persian title of a banner (its translations), else any title. */
function bannerTitle(row: Row): string | null {
    const translations = Array.isArray(row.translations) ? (row.translations as Row[]) : [];
    const fa = translations.find((entry) => entry.locale === "fa") ?? translations[0];
    return fa === undefined ? null : text(fa.title);
}

function bannerOf(row: Row, context: ShopContext): Item {
    return {
        id: num(row.id) ?? 0,
        name: bannerTitle(row) ?? `#${num(row.id) ?? 0}`,
        status: text(row.status) ?? "unknown",
        active: row.is_active === true,
        position: num(row.position),
        window: windowOf(row.starts_at, row.ends_at, context),
    };
}

function placementOf(row: Row): Item {
    const key = text(row.key) ?? "";
    return {
        id: key,
        name: key,
        banner_count: num(row.banner_count) ?? 0,
        live_count: num(row.live_count) ?? 0,
    };
}

async function load(
    ctx: ToolContext,
    args: z.infer<typeof input>,
    context: ShopContext,
): Promise<{ rows: Item[]; counts?: Record<string, number> }> {
    if (args.kind === "deal") {
        const response = await ctx.api.request<{ data?: Row[]; meta?: { counts?: Record<string, unknown> } }>({
            route: "admin.deals.index",
            method: "GET",
            path: "/api/v1/admin/deals",
            query: { status: args.status },
        });
        const counts = Object.fromEntries(
            Object.entries(response.data?.meta?.counts ?? {})
                .map(([key, value]) => [key, num(value)] as const)
                .filter((entry): entry is readonly [string, number] => entry[1] !== null),
        );
        return { rows: rowsOf(response.data).map((row) => dealOf(row, context)), counts };
    }
    if (args.kind === "collection") {
        const response = await ctx.api.request({
            route: "admin.collections.index",
            method: "GET",
            path: "/api/v1/admin/collections",
        });
        return { rows: rowsOf(response.data).map(collectionOf) };
    }
    if (args.placement === undefined) {
        const response = await ctx.api.request({
            route: "admin.bannerPlacements.index",
            method: "GET",
            path: "/api/v1/admin/banner-placements",
        });
        return { rows: rowsOf(response.data).map(placementOf) };
    }
    const response = await ctx.api.request({
        route: "admin.banners.index",
        method: "GET",
        path: "/api/v1/admin/banners",
        query: { placement: args.placement },
    });
    return { rows: rowsOf(response.data).map((row) => bannerOf(row, context)) };
}

function lineOf(entry: Item): string {
    if (entry.banner_count !== undefined)
        return `- placement ${entry.id} «${entry.name}»: ${entry.live_count} live of ${entry.banner_count}`;
    if (entry.product_count !== undefined)
        return `- ${entry.id} «${entry.name}» (${entry.type}, ${entry.product_count} products)`;
    const price = entry.deal_price?.display === undefined ? "" : ` ${entry.deal_price.display}`;
    return `- ${entry.id} «${entry.name}»${price} ${entry.status ?? ""}`.trimEnd();
}

export const merchandisingList: ToolDefinition<typeof input, typeof output> = {
    name: "merchandising_list",
    title: "List deals, collections or banners",
    description:
        "List deals / پیشنهاد ویژه, collections / مجموعه‌ها or storefront banners / بنر in display order, with status, window and prices. Banners are read-only here: change them in the design draft (draft_update).",
    toolset: "marketing",
    access: "read",
    capability: "catalog.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.deals.index", "admin.collections.index", "admin.banners.index", "admin.bannerPlacements.index"],
    async handler(args, ctx) {
        if (args.status !== undefined && args.kind !== "deal") {
            throw toolError("INVALID_INPUT", "status filters deals only.", { field: "status" });
        }
        const context = await conventionsOf(ctx);
        const { cursor, limit, ...filters } = args;
        const loaded = await load(ctx, args, context);
        const page = localPage(loaded.rows, { cursor, limit }, filters);
        const adminUrl = ctx.adminUrl(
            adminPath(args.kind === "collection" ? "collections" : args.kind === "deal" ? "deals" : "design"),
        );
        const out: Output = {
            kind: args.kind,
            items: page.items,
            total: page.total,
            next_cursor: page.nextCursor,
            admin_url: adminUrl,
        };
        if (loaded.counts !== undefined) out.counts = loaded.counts;
        if (args.kind === "banner")
            out.note = "Banners are sections of the storefront design: change them with draft_get / draft_update.";
        const head =
            page.total === 0 ? `No ${args.kind}s.` : `${page.items.length} of ${page.total} ${args.kind}(s), in display order.`;
        return ok(out, [head, ...page.items.slice(0, 15).map(lineOf), out.note ?? ""].filter((line) => line !== "").join("\n"));
    },
};
