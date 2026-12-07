import { z } from "zod";

import { toolError } from "../../api/errors";
import { dateOutput } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { moneyInput, moneyOut, moneyOutput, RIAL_PER_TOMAN, toRial } from "../../conventions/money";
import { conventionsOf, num, ok, readPage, shopOf, shopOutput, text } from "../common";
import {
    approvalOf,
    createPlan,
    type McpPlanWire,
    type PlanOperation,
    planSampleOutput,
    sampleOf,
    skippedOf,
    skippedOutput,
} from "../plans";
import type { ToolContext, ToolDefinition } from "../types";

import { filterQuery, productsFilterInput } from "./products_search";
import { idInput, idsOf, PRODUCTS_PATH } from "./shared";

/**
 * `products_bulk_preview` (`docs/mcp.md` §5.3, §4.6): one change over many products, as a
 * `products_bulk` plan. It reads the selected products, computes each item of the change, and
 * proposes `POST /products/batch` operations of at most 100 items; the API renders the diff from the
 * database and decides the tier. Nothing changes until `plan_apply` (after a person's approval when
 * the plan is over budget).
 */

/** Ids a selector may name, and products a filter may match (§5.3). */
const MAX_PRODUCTS = 1_000;
const PAGE = 100;
const PER_OPERATION = 100;

const signedMoneyInput = z
    .object({
        amount: z.number().finite().describe("Signed amount: positive raises, negative lowers."),
        unit: z.enum(["rial", "toman"]).describe('Required: "rial" or "toman".'),
    })
    .strict();

const priceChangeInput = z
    .object({
        set: moneyInput.optional().describe("Set this exact price."),
        adjust_percent: z.number().min(-90).max(500).optional().describe("Percent change, e.g. 10 or -15."),
        adjust_amount: signedMoneyInput.optional().describe("Add (or subtract) a fixed amount."),
        round_to: moneyInput.optional().describe("Round the result to a multiple of this, e.g. 1,000 toman."),
    })
    .strict();

const saleChangeInput = z.union([
    priceChangeInput.describe("Sale price; percent and amount are applied to the regular price (e.g. -20 = 20% off)."),
    z
        .object({ clear: z.literal(true) })
        .strict()
        .describe("End the sale."),
]);

const selectorInput = z.union([
    z.object({ ids: z.array(idInput).min(1).max(MAX_PRODUCTS) }).strict(),
    z.object({ filter: productsFilterInput }).strict(),
]);

const input = z
    .object({
        selector: selectorInput.describe("Which products: { ids } or { filter } with the products_search filters."),
        changes: z
            .object({
                price: priceChangeInput.optional(),
                sale_price: saleChangeInput.optional(),
                status: z.enum(["publish", "draft", "private", "pending"]).optional(),
                category_ids_add: z.array(idInput).max(20).optional(),
                category_ids_remove: z.array(idInput).max(20).optional(),
                tag_ids_add: z.array(idInput).max(20).optional(),
                tag_ids_remove: z.array(idInput).max(20).optional(),
                trash: z.boolean().optional().describe("Move the products to the trash (on its own, no other change)."),
            })
            .strict(),
    })
    .strict();

const output = z.object({
    plan_id: z.string(),
    expires_at: dateOutput,
    tier: z.number(),
    rendered: z.object({
        count: z.number(),
        sample: z.array(planSampleOutput),
        totals: z.object({
            rial_delta: z.number(),
            delta: moneyOutput,
            max_increase_pct: z.number(),
            max_decrease_pct: z.number(),
        }),
        skipped: skippedOutput,
    }),
    requires_approval: z.boolean(),
    approval_url: z.string().nullable().optional(),
    admin_url: z.string(),
    shop: shopOutput,
});

type Args = z.infer<typeof input>;
type Changes = Args["changes"];
type Row = Record<string, unknown>;
type PriceChange = z.infer<typeof priceChangeInput>;

/** Fetch the selected products (≤ 1,000), in id order for `ids`, list order for a filter. */
async function selectedRows(ctx: ToolContext, selector: Args["selector"]): Promise<Row[]> {
    const rows: Row[] = [];
    if ("ids" in selector) {
        const ids = [...new Set(selector.ids)];
        for (let start = 0; start < ids.length; start += PAGE) {
            const slice = ids.slice(start, start + PAGE);
            const response = await ctx.api.request({
                route: "admin.products.index",
                method: "GET",
                path: PRODUCTS_PATH,
                query: { ids: slice.join(","), page: 1, limit: slice.length },
            });
            rows.push(...readPage<Row>(response.data).rows);
        }
        return rows;
    }
    const filter = selector.filter;
    const base = { ...filterQuery(filter), q: filter.query };
    for (let page = 1; ; page += 1) {
        const response = await ctx.api.request({
            route: "admin.products.index",
            method: "GET",
            path: PRODUCTS_PATH,
            query: { ...base, "sort[]": ["created_at:asc"], page, limit: PAGE },
        });
        const list = readPage<Row>(response.data);
        if (list.meta.total > MAX_PRODUCTS) {
            throw toolError(
                "INVALID_INPUT",
                `The filter matches ${list.meta.total} products; at most ${MAX_PRODUCTS} per preview.`,
                {
                    field: "selector.filter",
                    fix: "Narrow the filter (status, category, brand, price) or split the change.",
                },
            );
        }
        rows.push(...list.rows);
        if (page >= list.meta.lastPage || list.rows.length === 0) break;
    }
    return rows;
}

/** A price after `change`, from `base` (Rial), or `null` when it cannot be computed. */
function applyPrice(change: PriceChange, base: number | null, field: string): number | null {
    let value: number | null;
    if (change.set !== undefined) value = toRial(change.set, `${field}.set`);
    else if (base === null) value = null;
    else if (change.adjust_percent !== undefined) value = Math.round(base * (1 + change.adjust_percent / 100));
    else if (change.adjust_amount !== undefined) {
        const unit = change.adjust_amount.unit === "toman" ? RIAL_PER_TOMAN : 1;
        value = Math.round(base + change.adjust_amount.amount * unit);
    } else value = base;
    if (value !== null && change.round_to !== undefined) {
        const step = toRial(change.round_to, `${field}.round_to`);
        if (step > 0) value = Math.round(value / step) * step;
    }
    return value;
}

function sorted(ids: Iterable<number>): number[] {
    return [...new Set(ids)].sort((a, b) => a - b);
}

/** Apply the add / remove lists to `current`; `null` when nothing changes. */
function relink(current: number[], add: number[] | undefined, remove: number[] | undefined): number[] | null {
    if (add === undefined && remove === undefined) return null;
    const removed = new Set(remove ?? []);
    const next = sorted([...current, ...(add ?? [])].filter((id) => !removed.has(id)));
    return JSON.stringify(next) === JSON.stringify(sorted(current)) ? null : next;
}

/** One product's batch `update` item, or the reason it is skipped. */
function updateItem(row: Row, changes: Changes): { item: Row } | { reason: string } {
    const id = num(row.id) ?? 0;
    const item: Row = { id };
    const regular = num(row.regular_price);
    const sale = num(row.sale_price);
    let nextRegular = regular;
    if (changes.price !== undefined) {
        nextRegular = applyPrice(changes.price, regular, "changes.price");
        if (nextRegular === null) return { reason: "no_price" };
        if (nextRegular < 0) return { reason: "negative_price" };
        if (nextRegular !== regular) item.regular_price = nextRegular;
    }
    if (changes.sale_price !== undefined) {
        if ("clear" in changes.sale_price) {
            if (sale !== null) item.sale_price = null;
        } else {
            const nextSale = applyPrice(changes.sale_price, nextRegular, "changes.sale_price");
            if (nextSale === null) return { reason: "no_price" };
            if (nextSale < 0) return { reason: "negative_price" };
            if (nextRegular !== null && nextSale >= nextRegular) return { reason: "sale_not_below_price" };
            if (nextSale !== sale) item.sale_price = nextSale;
        }
    }
    if (changes.status !== undefined && changes.status !== text(row.status)) item.status = changes.status;
    const categories = relink(idsOf(row.categories), changes.category_ids_add, changes.category_ids_remove);
    if (categories !== null) item.category_ids = categories;
    const tags = relink(idsOf(row.tags), changes.tag_ids_add, changes.tag_ids_remove);
    if (tags !== null) item.tag_ids = tags;
    return Object.keys(item).length > 1 ? { item } : { reason: "no_change" };
}

function hasEditChange(changes: Changes): boolean {
    return (
        changes.price !== undefined ||
        changes.sale_price !== undefined ||
        changes.status !== undefined ||
        changes.category_ids_add !== undefined ||
        changes.category_ids_remove !== undefined ||
        changes.tag_ids_add !== undefined ||
        changes.tag_ids_remove !== undefined
    );
}

/** The largest increase and decrease of an effective price, in percent, over the rendered items. */
function extremes(plan: McpPlanWire): { up: number; down: number } {
    let up = 0;
    let down = 0;
    for (const item of plan.rendered.items ?? []) {
        const before = num((item.before as Row | undefined)?.effective_price);
        const after = num((item.after as Row | undefined)?.effective_price);
        if (before === null || after === null || before <= 0) continue;
        const pct = ((after - before) / before) * 100;
        up = Math.max(up, pct);
        down = Math.max(down, -pct);
    }
    return { up: Math.round(up * 10) / 10, down: Math.round(down * 10) / 10 };
}

async function preview(args: Args, ctx: ToolContext) {
    const changes = args.changes;
    const editing = hasEditChange(changes);
    if (changes.trash === true && editing) {
        throw toolError("INVALID_INPUT", "Trash is a change on its own.", {
            field: "changes.trash",
            fix: "Preview the trash and the edit separately.",
        });
    }
    if (changes.trash !== true && !editing) throw toolError("INVALID_INPUT", "No change given.", { field: "changes" });

    const context = await conventionsOf(ctx);
    const rows = await selectedRows(ctx, args.selector);
    const local: Array<z.infer<typeof skippedOutput>[number]> = [];
    if ("ids" in args.selector) {
        const found = new Set(rows.map((row) => num(row.id)));
        for (const id of new Set(args.selector.ids)) if (!found.has(id)) local.push({ id, kind: "product", reason: "not_found" });
    }

    const bodies: Row[] = [];
    if (changes.trash === true) {
        const ids = rows.map((row) => num(row.id)).filter((id): id is number => id !== null);
        for (let start = 0; start < ids.length; start += PER_OPERATION)
            bodies.push({ delete: ids.slice(start, start + PER_OPERATION) });
    } else {
        const items: Row[] = [];
        for (const row of rows) {
            const result = updateItem(row, changes);
            if ("item" in result) items.push(result.item);
            else local.push({ id: num(row.id) ?? 0, kind: "product", reason: result.reason });
        }
        for (let start = 0; start < items.length; start += PER_OPERATION)
            bodies.push({ update: items.slice(start, start + PER_OPERATION) });
    }
    if (bodies.length === 0) {
        throw toolError("INVALID_INPUT", "None of the selected products would change.", {
            field: "selector",
            fix: local.length > 0 ? `Skipped: ${[...new Set(local.map((entry) => entry.reason))].join(", ")}.` : undefined,
        });
    }

    const operations: PlanOperation[] = bodies.map((body) => ({
        route: "admin.products.batch",
        method: "POST",
        path: `${PRODUCTS_PATH}/batch`,
        body,
    }));
    const plan = await createPlan(ctx, { kind: "products_bulk", tool: "products_bulk_preview", operations });
    const approval = approvalOf(plan, context);
    const rialDelta = num(plan.rendered.rial_delta) ?? 0;
    const { up, down } = extremes(plan);
    const out = {
        plan_id: plan.id,
        expires_at: approval.expires_at,
        tier: plan.tier,
        rendered: {
            count: plan.rendered.count ?? 0,
            sample: sampleOf(plan, context),
            totals: {
                rial_delta: rialDelta,
                delta: moneyOut(rialDelta, context.money),
                max_increase_pct: up,
                max_decrease_pct: down,
            },
            skipped: [...local, ...skippedOf(plan)],
        },
        requires_approval: approval.requires_approval,
        approval_url: plan.approval_url,
        admin_url: ctx.adminUrl(adminPath("products")),
        shop: shopOf(ctx.grant),
    };
    const sample = out.rendered.sample
        .slice(0, 8)
        .map((item) => `- ${item.id} «${item.name ?? "?"}»: ${JSON.stringify(item.before)} → ${JSON.stringify(item.after)}`);
    const next = approval.requires_approval
        ? `Needs approval by a shop manager: ${plan.approval_url ?? "in the dashboard"}; then plan_apply ${plan.id}.`
        : `Show the merchant this summary; after they agree call plan_apply with plan_id ${plan.id} (expires ${approval.expires_at.display}).`;
    const head = `Plan ${plan.id}: ${out.rendered.count} product(s), price change total ${out.rendered.totals.delta.display}, skipped ${out.rendered.skipped.length}.`;
    return ok(out, [head, ...sample, next].join("\n"));
}

export const productsBulkPreview: ToolDefinition<typeof input, typeof output> = {
    name: "products_bulk_preview",
    title: "Preview a bulk product change",
    description:
        "Preview one change over many products / تغییر گروهی محصولات (prices by set, percent or amount with rounding, sale prices, status, add or remove categories and tags, or trash). Changes nothing: returns a plan_id with the diff to show the merchant, then plan_apply.",
    toolset: "catalog",
    access: "write",
    capability: "catalog.manage",
    tier: 2,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.products.index", "admin.mcp.plans.store", "admin.products.batch"],
    handler: preview,
};
