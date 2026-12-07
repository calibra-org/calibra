import { z } from "zod";

import { ToolError } from "../../api/errors";
import { adminPath, type AdminPage } from "../../conventions/links";
import { clip, fold, numericQuery } from "../../conventions/text";
import { num, ok, READ_ANNOTATIONS, readPage, text } from "../common";
import type { Capability, ToolContext, ToolDefinition } from "../types";

/**
 * `search` (`docs/mcp.md` §5.2): one query across the shop when the model does not know the type.
 * Each part runs only when the role holds its capability and the type was asked for: the link
 * picker search (products, categories, brands, pages), an exact order-number lookup when the query
 * is a number, customers (counted against the daily customer-row budget by the API) and coupons.
 * Results are ranked by how well the folded title matches the folded query.
 */

export const SEARCH_TYPES = ["product", "order", "customer", "category", "brand", "page", "coupon"] as const;
type SearchType = (typeof SEARCH_TYPES)[number];

const input = z
    .object({
        query: z.string().trim().min(1).max(200).describe("Words, a number, a phone or an email; Persian or English."),
        types: z
            .array(z.enum(SEARCH_TYPES))
            .min(1)
            .max(SEARCH_TYPES.length)
            .optional()
            .describe("Only these kinds (default: all you can see)."),
        limit: z.number().int().min(1).max(20).optional().describe("Most results to return (default 10, max 20)."),
    })
    .strict();

const result = z.object({
    type: z.enum(SEARCH_TYPES),
    id: z.union([z.number(), z.string()]),
    title: z.string(),
    subtitle: z.string().nullable(),
    admin_url: z.string(),
});
type SearchResult = z.infer<typeof result>;

const output = z.object({
    results: z.array(result),
    truncated: z.boolean(),
    skipped: z.array(z.object({ type: z.enum(SEARCH_TYPES), code: z.string(), fix: z.string() })).optional(),
});

/** Link-picker kinds per search type. */
const LINK_KINDS: Partial<Record<SearchType, string>> = {
    product: "product",
    category: "category",
    brand: "brand",
    page: "shop_page",
};

const LINK_TYPE_OF: Record<string, SearchType> = {
    product: "product",
    category: "category",
    brand: "brand",
    shop_page: "page",
};

const CAPABILITY_OF: Record<SearchType, Capability> = {
    product: "catalog.manage",
    category: "catalog.manage",
    brand: "catalog.manage",
    page: "catalog.manage",
    order: "orders.manage",
    customer: "customers.manage",
    coupon: "marketing.manage",
};

interface LinkTarget {
    kind?: string;
    label?: string;
    secondary?: string | null;
    link?: { id?: number; key?: string };
}

type Part = { type: SearchType; results: SearchResult[] } | { type: SearchType; error: ToolError };

function pathFor(type: SearchType, id: number | string): { page: AdminPage; params?: Record<string, string | number> } {
    switch (type) {
        case "product":
            return { page: "product", params: { id } };
        case "category":
            return { page: "categories" };
        case "brand":
            return { page: "brands" };
        case "page":
            return { page: "page", params: { id } };
        case "order":
            return { page: "order", params: { id } };
        case "customer":
            return { page: "customer", params: { id } };
        case "coupon":
            return { page: "coupon", params: { id } };
    }
}

function make(ctx: ToolContext, type: SearchType, id: number | string, title: string, subtitle: string | null): SearchResult {
    const target = pathFor(type, id);
    return {
        type,
        id,
        title: clip(title, 200),
        subtitle: subtitle === null ? null : clip(subtitle, 200),
        admin_url: ctx.adminUrl(adminPath(target.page, target.params)),
    };
}

async function linkPart(ctx: ToolContext, query: string, types: SearchType[], limit: number): Promise<SearchResult[]> {
    const kinds = types.map((type) => LINK_KINDS[type]).filter((kind): kind is string => kind !== undefined);
    const response = await ctx.api.request<{ data?: { results?: LinkTarget[] } }>({
        route: "admin.links.search",
        method: "GET",
        path: "/api/v1/admin/links/search",
        query: { q: query, kinds: kinds.join(","), limit },
    });
    const out: SearchResult[] = [];
    for (const target of response.data?.data?.results ?? []) {
        const type = LINK_TYPE_OF[target.kind ?? ""];
        const id = target.link?.id;
        if (type === undefined || typeof id !== "number") continue;
        out.push(make(ctx, type, id, target.label ?? String(id), target.secondary ?? null));
    }
    return out;
}

async function orderPart(ctx: ToolContext, orderNumber: string): Promise<SearchResult[]> {
    const response = await ctx.api.request({
        route: "admin.orders.index",
        method: "GET",
        path: "/api/v1/admin/orders",
        query: { "filter[]": [`order_number:eq:${orderNumber}`], limit: 1 },
    });
    return readPage<Record<string, unknown>>(response.data).rows.map((row) => {
        const id = num(row.id) ?? 0;
        const name = text(row.customer_name);
        const status = text(row.status);
        return make(
            ctx,
            "order",
            id,
            `#${String(row.order_number ?? orderNumber)}`,
            [status, name].filter(Boolean).join(" · ") || null,
        );
    });
}

async function customerPart(ctx: ToolContext, query: string, limit: number): Promise<SearchResult[]> {
    const response = await ctx.api.request({
        route: "admin.customers.index",
        method: "GET",
        path: "/api/v1/admin/customers",
        query: { q: query, limit },
    });
    return readPage<Record<string, unknown>>(response.data).rows.map((row) => {
        const id = num(row.id) ?? 0;
        const name = [text(row.first_name), text(row.last_name)].filter(Boolean).join(" ") || text(row.display_name) || `#${id}`;
        return make(ctx, "customer", id, name, [text(row.phone), text(row.email)].filter(Boolean).join(" · ") || null);
    });
}

async function couponPart(ctx: ToolContext, query: string, limit: number): Promise<SearchResult[]> {
    const response = await ctx.api.request({
        route: "admin.coupons.index",
        method: "GET",
        path: "/api/v1/admin/coupons",
        query: { q: query, limit },
    });
    return readPage<Record<string, unknown>>(response.data).rows.map((row) => {
        const id = num(row.id) ?? 0;
        return make(
            ctx,
            "coupon",
            id,
            text(row.code) ?? `#${id}`,
            [text(row.discount_type), text(row.status)].filter(Boolean).join(" · ") || null,
        );
    });
}

/** 0 exact, 1 starts with, 2 contains, 3 every word contained, 4 other (API relevance kept). */
export function matchRank(query: string, title: string): number {
    const q = fold(query);
    const t = fold(title);
    if (q.length === 0) return 4;
    if (t === q) return 0;
    if (t.startsWith(q)) return 1;
    if (t.includes(q)) return 2;
    const words = q.split(" ").filter(Boolean);
    return words.length > 1 && words.every((word) => t.includes(word)) ? 3 : 4;
}

async function settle(type: SearchType, call: () => Promise<SearchResult[]>): Promise<Part> {
    try {
        return { type, results: await call() };
    } catch (error) {
        if (error instanceof ToolError) return { type, error };
        throw error;
    }
}

export const search: ToolDefinition<typeof input, typeof output> = {
    name: "search",
    title: "Search the shop",
    description:
        "Search / جستجو across the shop when you do not know the type: products, orders (by order number), customers (name, phone, email), categories, brands, pages and coupons. Returns typed hits with dashboard links; use the *_search tools for filtered lists.",
    toolset: "core",
    access: "read",
    capability: ["catalog.manage", "orders.manage", "customers.manage", "marketing.manage"],
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.links.search", "admin.orders.index", "admin.customers.index", "admin.coupons.index"],
    async handler(args, ctx) {
        const limit = args.limit ?? 10;
        const wanted = (args.types ?? [...SEARCH_TYPES]).filter((type) => ctx.grant.capabilities.has(CAPABILITY_OF[type]));
        const has = (type: SearchType) => wanted.includes(type);
        const orderNumber = numericQuery(args.query);

        const parts: Array<Promise<Part>> = [];
        const linkTypes = wanted.filter((type) => LINK_KINDS[type] !== undefined);
        if (linkTypes.length > 0) parts.push(settle("product", () => linkPart(ctx, args.query, linkTypes, limit)));
        if (has("order") && orderNumber !== null) parts.push(settle("order", () => orderPart(ctx, orderNumber)));
        if (has("customer")) parts.push(settle("customer", () => customerPart(ctx, args.query, Math.min(limit, 5))));
        if (has("coupon")) parts.push(settle("coupon", () => couponPart(ctx, args.query, Math.min(limit, 5))));

        const settled = await Promise.all(parts);
        const skipped: Array<{ type: SearchType; code: string; fix: string }> = [];
        const hits: Array<{ hit: SearchResult; rank: number; order: number }> = [];
        for (const part of settled) {
            if ("error" in part) {
                skipped.push({ type: part.type, code: part.error.payload.code, fix: part.error.payload.fix });
                continue;
            }
            for (const hit of part.results) {
                const rank = hit.type === "order" ? 0 : matchRank(args.query, hit.title);
                hits.push({ hit, rank, order: hits.length });
            }
        }
        if (hits.length === 0 && skipped.length > 0 && skipped.length === settled.length) {
            const first = settled.find((part): part is Extract<Part, { error: ToolError }> => "error" in part);
            if (first !== undefined) throw first.error;
        }
        hits.sort((a, b) => a.rank - b.rank || a.order - b.order);
        const results = hits.slice(0, limit).map((entry) => entry.hit);
        const structured: z.infer<typeof output> = {
            results,
            truncated: hits.length > limit,
            ...(skipped.length > 0 ? { skipped } : {}),
        };
        const lines = results.map((hit) => `- ${hit.type} ${hit.id}: ${hit.title}${hit.subtitle ? ` (${hit.subtitle})` : ""}`);
        const head =
            results.length === 0 ? `No results for «${args.query}».` : `${results.length} result(s) for «${args.query}»:`;
        const tail =
            skipped.length > 0 ? `\nSkipped: ${skipped.map((entry) => `${entry.type} (${entry.code})`).join(", ")}.` : "";
        return ok(structured, `${head}\n${lines.join("\n")}${tail}`.trim());
    },
};
