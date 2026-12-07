import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyInput, moneyOutput, toRial } from "../../conventions/money";
import { dataOf, fetchProduct, idInput, nameOf, productRefInput, resolveProductId } from "../catalog/shared";
import { conventionsOf, num, ok, requestIdInput, shopOf, shopOutput, text } from "../common";
import { approvalFields, approvalOf, approvalText, type PlanOperation, writeOrPlan } from "../plans";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

import { type Row, windowInput, windowIso } from "./shared";

/**
 * `merchandising_upsert` (`docs/mcp.md` §5.6): create or change a deal (one product or variation at
 * a deal price for a window) or a collection (a hand-picked list, or a rule the storefront
 * evaluates). A deal is a discount: past the owner's coupon or price-drift limits the API answers an
 * approvable `BUDGET_EXCEEDED`, which becomes an `over_budget` plan. `preview: true` on a rule
 * collection only counts and samples the products it would hold; nothing is written.
 */

const DEALS_PATH = "/api/v1/admin/deals";
const COLLECTIONS_PATH = "/api/v1/admin/collections";
const RULE_SORTS = ["featured", "newest", "price_asc", "price_desc", "popularity", "discount", "deal_ending"] as const;

const dealInput = z
    .object({
        product: productRefInput.optional().describe("Required to create: the product (id, {sku} or {slug})."),
        variation_id: idInput.optional().describe("A variation of that product, for a variable product."),
        deal_price: moneyInput.optional().describe("The price during the deal."),
        percent_off: z
            .number()
            .int()
            .min(1)
            .max(90)
            .optional()
            .describe("Instead of deal_price: percent off the regular price (simple products only)."),
        window: windowInput.optional().describe("Required to create: from and to."),
        quantity_cap: z.number().int().min(1).max(1_000_000).nullable().optional(),
        per_order_limit: z.number().int().min(1).max(1_000_000).nullable().optional(),
        active: z.boolean().optional(),
    })
    .strict();

const ruleInput = z
    .object({
        category_ids: z.array(idInput).max(200).optional(),
        brand_ids: z.array(idInput).max(200).optional(),
        tag_ids: z.array(idInput).max(200).optional(),
        attribute_term_ids: z.array(idInput).max(200).optional(),
        min_price: moneyInput.nullable().optional(),
        max_price: moneyInput.nullable().optional(),
        min_discount: z.number().int().min(1).max(99).nullable().optional().describe("Minimum discount percent."),
        featured: z.boolean().optional(),
        in_stock: z.boolean().optional(),
        on_sale: z.boolean().optional(),
        on_deal: z.boolean().optional(),
        sort: z.enum(RULE_SORTS).optional(),
        limit: z.number().int().min(1).max(200).optional(),
    })
    .strict();

const collectionInput = z
    .object({
        title: z.string().trim().min(1).max(160).optional().describe("Required to create (Persian)."),
        description: z.string().trim().max(4000).nullable().optional(),
        slug: z
            .string()
            .trim()
            .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
            .max(120)
            .optional()
            .describe("Required to create: the URL slug (lowercase Latin, digits, hyphens)."),
        rule: ruleInput.optional().describe("A rule collection: the storefront lists matching products."),
        product_ids: z.array(idInput).max(200).optional().describe("A hand-picked collection, in order (replaces the list)."),
        is_public: z.boolean().optional(),
        show_on_home: z.boolean().optional(),
        image_media_id: idInput.nullable().optional(),
        preview: z
            .boolean()
            .optional()
            .describe("Rule collections: only count and sample the matching products; writes nothing."),
    })
    .strict();

const input = z
    .object({
        kind: z.enum(["deal", "collection"]),
        id: idInput.optional().describe("The deal or collection to change; omit to create."),
        deal: dealInput.optional().describe("kind deal: the deal fields."),
        collection: collectionInput.optional().describe("kind collection: the collection fields."),
        request_id: requestIdInput,
    })
    .strict();

const itemOutput = z.object({
    id: z.number(),
    kind: z.string(),
    name: z.string(),
    status: z.string().nullable(),
    deal_price: moneyOutput.nullable().optional(),
    regular_price: moneyOutput.nullable().optional(),
    discount_percent: z.number().nullable().optional(),
    product_count: z.number().nullable().optional(),
});

const output = z.object({
    item: itemOutput.optional(),
    created: z.boolean(),
    preview: z
        .object({ matched: z.number(), count: z.number(), sample: z.array(z.object({ id: z.number(), name: z.string() })) })
        .optional(),
    admin_url: z.string(),
    shop: shopOutput,
    ...approvalFields,
});
type Output = z.infer<typeof output>;
type Args = z.infer<typeof input>;
type Body = Record<string, unknown>;

/** The deal body (only the given fields). */
async function dealBody(ctx: ToolContext, args: Args, context: ShopContext): Promise<Body> {
    const deal = args.deal ?? {};
    const creating = args.id === undefined;
    const body: Body = {};
    if (creating) {
        if (deal.product === undefined)
            throw toolError("INVALID_INPUT", "A new deal needs a product.", { field: "deal.product" });
        if (deal.window?.from === undefined || deal.window.to === undefined) {
            throw toolError("INVALID_INPUT", "A new deal needs a window with from and to.", { field: "deal.window" });
        }
        body.product_id = await resolveProductId(ctx, deal.product);
        if (deal.variation_id !== undefined) body.variation_id = deal.variation_id;
    } else if (deal.product !== undefined || deal.variation_id !== undefined) {
        throw toolError("INVALID_INPUT", "A deal's product cannot change; create a new deal instead.", { field: "deal.product" });
    }
    if (deal.deal_price !== undefined && deal.percent_off !== undefined) {
        throw toolError("INVALID_INPUT", "Give deal_price or percent_off, not both.", { field: "deal.percent_off" });
    }
    if (deal.deal_price !== undefined) body.deal_price = toRial(deal.deal_price, "deal.deal_price");
    if (deal.percent_off !== undefined) body.deal_price = await percentPrice(ctx, body, deal.percent_off);
    if (creating && body.deal_price === undefined) {
        throw toolError("INVALID_INPUT", "A new deal needs deal_price or percent_off.", { field: "deal.deal_price" });
    }
    const window = windowIso(deal.window, context.timezone);
    if (window.from !== undefined) body.starts_at = window.from;
    if (window.to !== undefined) body.ends_at = window.to;
    if (deal.quantity_cap !== undefined) body.quantity_cap = deal.quantity_cap;
    if (deal.per_order_limit !== undefined) body.per_order_limit = deal.per_order_limit;
    if (deal.active !== undefined) body.is_active = deal.active;
    return body;
}

/** `percent_off` of a simple product's regular price, in whole Rial (new deals only). */
async function percentPrice(ctx: ToolContext, body: Body, percent: number): Promise<number> {
    const productId = num(body.product_id);
    if (productId === null || body.variation_id !== undefined) {
        throw toolError("INVALID_INPUT", "percent_off works when creating a deal on a simple product.", {
            field: "deal.percent_off",
            fix: "Give deal_price instead.",
        });
    }
    const row = await fetchProduct(ctx, productId);
    const regular = num(row.regular_price);
    if (regular === null || regular <= 0) {
        throw toolError("INVALID_INPUT", "The product has no regular price.", {
            field: "deal.percent_off",
            fix: "Give deal_price instead.",
        });
    }
    return Math.round((regular * (100 - percent)) / 100);
}

function ruleBody(rule: z.infer<typeof ruleInput>): Body {
    const { min_price: minPrice, max_price: maxPrice, ...rest } = rule;
    const body: Body = { ...rest };
    if (minPrice !== undefined) body.min_price = minPrice === null ? null : toRial(minPrice, "collection.rule.min_price");
    if (maxPrice !== undefined) body.max_price = maxPrice === null ? null : toRial(maxPrice, "collection.rule.max_price");
    return body;
}

function collectionBody(args: Args): Body {
    const collection = args.collection ?? {};
    const creating = args.id === undefined;
    if (collection.rule !== undefined && collection.product_ids !== undefined) {
        throw toolError("INVALID_INPUT", "A collection is a rule or a list of products, not both.", { field: "collection.rule" });
    }
    if (creating && (collection.title === undefined || collection.slug === undefined)) {
        throw toolError("INVALID_INPUT", "A new collection needs a title and a slug.", { field: "collection.title" });
    }
    const body: Body = {};
    if (collection.slug !== undefined) body.slug = collection.slug;
    if (collection.rule !== undefined) {
        body.type = "rule";
        body.rules = ruleBody(collection.rule);
    }
    if (collection.product_ids !== undefined) {
        body.type = "manual";
        body.product_ids = collection.product_ids;
    }
    if (creating && body.type === undefined) body.type = "manual";
    if (collection.title !== undefined) {
        body.translations = [{ locale: "fa", title: collection.title, description: collection.description ?? null }];
    } else if (collection.description !== undefined) {
        throw toolError("INVALID_INPUT", "Changing the description needs the title too.", { field: "collection.title" });
    }
    if (collection.is_public !== undefined) body.is_public = collection.is_public;
    if (collection.show_on_home !== undefined) body.show_on_home = collection.show_on_home;
    if (collection.image_media_id !== undefined) body.image_media_id = collection.image_media_id;
    return body;
}

function itemOf(kind: "deal" | "collection", row: Row, context: ShopContext): z.infer<typeof itemOutput> {
    if (kind === "collection") {
        return {
            id: num(row.id) ?? 0,
            kind,
            name: text(row.title) ?? text(row.slug) ?? "",
            status: row.is_public === false ? "hidden" : "public",
            product_count: num(row.product_count),
        };
    }
    const product = (row.product ?? {}) as Row;
    return {
        id: num(row.id) ?? 0,
        kind,
        name: text(product.name) ?? nameOf(product) ?? `#${num(product.id) ?? 0}`,
        status: text(row.status),
        deal_price: maybeMoneyOut(num(row.deal_price), context.money),
        regular_price: maybeMoneyOut(num(row.regular_price), context.money),
        discount_percent: num(row.discount_percent),
    };
}

async function previewCollection(ctx: ToolContext, args: Args): Promise<Output> {
    const rule = args.collection?.rule;
    if (rule === undefined) throw toolError("INVALID_INPUT", "preview needs a rule.", { field: "collection.rule" });
    const response = await ctx.api.request<{ data?: Row }>({
        route: "admin.collections.preview",
        method: "POST",
        path: `${COLLECTIONS_PATH}/preview`,
        body: { rules: ruleBody(rule) },
    });
    const data = response.data?.data ?? {};
    const products = Array.isArray(data.products) ? (data.products as Row[]) : [];
    return {
        created: false,
        preview: {
            matched: num(data.matched) ?? 0,
            count: num(data.count) ?? 0,
            sample: products
                .slice(0, 12)
                .map((row) => ({ id: num(row.id) ?? 0, name: nameOf(row) ?? text(row.name) ?? `#${num(row.id) ?? 0}` })),
        },
        admin_url: ctx.adminUrl(adminPath("collections")),
        shop: shopOf(ctx.grant),
    };
}

export const merchandisingUpsert: ToolDefinition<typeof input, typeof output> = {
    name: "merchandising_upsert",
    title: "Create or change a deal or collection",
    description:
        "Create or change a deal / پیشنهاد ویژه (one product at a deal price for a window) or a collection / مجموعه (hand-picked products or a rule). preview: true samples a rule collection without saving. A deal over the shop's AI discount limits returns an approval plan instead.",
    toolset: "marketing",
    access: "write",
    capability: "catalog.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input,
    output,
    apiRoutes: [
        "admin.products.index",
        "admin.products.show",
        "admin.deals.store",
        "admin.deals.update",
        "admin.collections.store",
        "admin.collections.update",
        "admin.collections.preview",
        "admin.mcp.plans.store",
    ],
    async handler(args, ctx) {
        const context = await conventionsOf(ctx);
        if (args.kind === "deal" && args.collection !== undefined) {
            throw toolError("INVALID_INPUT", "kind deal takes deal fields.", { field: "collection" });
        }
        if (args.kind === "collection" && args.deal !== undefined) {
            throw toolError("INVALID_INPUT", "kind collection takes collection fields.", { field: "deal" });
        }
        if (args.kind === "collection" && args.collection?.preview === true) {
            const out = await previewCollection(ctx, args);
            const sample = out.preview!.sample.slice(0, 8).map((entry) => `- ${entry.id} «${entry.name}»`);
            return ok(
                out,
                [
                    `The rule matches ${out.preview!.matched} product(s); the collection would show ${out.preview!.count}.`,
                    ...sample,
                ].join("\n"),
            );
        }

        const creating = args.id === undefined;
        const body = args.kind === "deal" ? await dealBody(ctx, args, context) : collectionBody(args);
        if (!creating && Object.keys(body).length === 0) throw toolError("INVALID_INPUT", "Nothing to change.");
        const base = args.kind === "deal" ? DEALS_PATH : COLLECTIONS_PATH;
        const path = creating ? base : `${base}/${args.id}`;
        const route = `admin.${args.kind}s.${creating ? "store" : "update"}`;
        const method = creating ? "POST" : "PATCH";
        const operation: PlanOperation | null = args.kind === "deal" ? { route, method, path, body } : null;
        const shop = shopOf(ctx.grant);
        const listUrl = ctx.adminUrl(adminPath(args.kind === "deal" ? "deals" : "collections"));
        const result = await writeOrPlan(
            ctx,
            "merchandising_upsert",
            () => ctx.api.request({ route, method, path, body }),
            operation,
        );
        if ("plan" in result) {
            return ok(
                { created: false, admin_url: result.plan.approval_url ?? listUrl, shop, ...approvalOf(result.plan, context) },
                approvalText(result.plan),
            );
        }
        const item = itemOf(args.kind, dataOf(result.done.data), context);
        const adminUrl =
            args.kind === "collection" && item.id > 0 ? ctx.adminUrl(adminPath("collection", { id: item.id })) : listUrl;
        const price = item.deal_price === undefined || item.deal_price === null ? "" : ` at ${item.deal_price.display}`;
        return ok(
            { item, created: creating, admin_url: adminUrl, shop },
            `${creating ? "Created" : "Updated"} ${args.kind} ${item.id} «${item.name}»${price}${item.status === null ? "" : ` (${item.status})`}.\n${adminUrl}`,
        );
    },
};
