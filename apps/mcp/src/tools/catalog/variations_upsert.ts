import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { moneyInput, toRial } from "../../conventions/money";
import { conventionsOf, ok, requestIdInput, shopOf, shopOutput } from "../common";
import {
    approvalFields,
    approvalOf,
    approvalText,
    createPlan,
    type PlanOperation,
    planSampleOutput,
    sampleOf,
    writeOrPlan,
} from "../plans";
import type { ToolContext, ToolDefinition } from "../types";

import { idInput, PRODUCTS_PATH, productRefInput, resolveProductId } from "./shared";

/**
 * `variations_upsert` (`docs/mcp.md` §5.3): create and update a variable product's variations in one
 * batch (`POST /products/:id/variations/batch`). Up to 20 items apply directly; more become a
 * `variations_bulk` plan (§4.6) to show and apply with `plan_apply`. Each variation's price change is
 * held to the price-drift budget. Stock is not set here: use `inventory_adjust` with `variation_id`.
 */

/** Above this many items the API requires a plan (`planAbove` on `admin.variations.batch`). */
const DIRECT_MAX = 20;
/** Items per plan operation (`PLAN_LIMITS.itemsPerOperation`). */
const PER_OPERATION = 100;

const STATUSES = ["draft", "active", "inactive", "archived"] as const;

const createInput = z
    .object({
        attributes: z
            .record(z.string().regex(/^\d+$/), idInput)
            .describe('Attribute id → term id, e.g. {"3": 17} for color = red (ویژگی → مقدار).'),
        price: moneyInput.describe("Regular price; unit required."),
        sale_price: moneyInput.optional(),
        sku: z.string().trim().min(1).max(100).optional(),
        status: z.enum(STATUSES).optional(),
    })
    .strict();

const updateInput = z
    .object({
        variation_id: idInput,
        price: moneyInput.optional(),
        sale_price: moneyInput.nullable().optional().describe("null ends the sale."),
        sku: z.string().trim().min(1).max(100).nullable().optional(),
        status: z.enum(STATUSES).optional(),
    })
    .strict();

const input = z
    .object({
        product: productRefInput,
        create: z.array(createInput).max(50).optional(),
        update: z.array(updateInput).max(100).optional(),
        request_id: requestIdInput.describe(
            "Retry key (8–64 chars A-Z a-z 0-9 _ -); pass the same value when retrying after an error so created variations are not created twice.",
        ),
    })
    .strict();

const output = z.object({
    created: z.array(z.number()),
    updated: z.array(z.number()),
    errors: z.array(z.object({ variation_id: z.number(), error: z.string() })),
    plan: z
        .object({ count: z.number(), sample: z.array(planSampleOutput), skipped: z.number() })
        .optional()
        .describe("Present when the change became a plan: call plan_apply with plan_id after the merchant agrees."),
    admin_url: z.string(),
    shop: shopOutput,
    ...approvalFields,
});

type Args = z.infer<typeof input>;
type Row = Record<string, unknown>;

function createBody(item: z.infer<typeof createInput>, index: number): Row {
    const body: Row = {
        attribute_pins: Object.entries(item.attributes).map(([attribute, term]) => ({
            attribute_id: Number(attribute),
            term_id: term,
        })),
        regular_price: toRial(item.price, `create.${index}.price`),
    };
    if (item.sale_price !== undefined) body.sale_price = toRial(item.sale_price, `create.${index}.sale_price`);
    if (item.sku !== undefined) body.sku = item.sku;
    if (item.status !== undefined) body.status = item.status;
    return body;
}

function updateBody(item: z.infer<typeof updateInput>, index: number): Row {
    const body: Row = { id: item.variation_id };
    if (item.price !== undefined) body.regular_price = toRial(item.price, `update.${index}.price`);
    if (item.sale_price !== undefined) {
        body.sale_price = item.sale_price === null ? null : toRial(item.sale_price, `update.${index}.sale_price`);
    }
    if (item.sku !== undefined) body.sku = item.sku;
    if (item.status !== undefined) body.status = item.status;
    if (Object.keys(body).length === 1) {
        throw toolError("INVALID_INPUT", `Update ${index} changes nothing.`, { field: `update.${index}` });
    }
    return body;
}

/** The batch bodies split into plan operations of at most {@link PER_OPERATION} items. */
function chunks(creates: Row[], updates: Row[]): Array<{ create?: Row[]; update?: Row[] }> {
    const items: Array<{ kind: "create" | "update"; body: Row }> = [
        ...creates.map((body) => ({ kind: "create" as const, body })),
        ...updates.map((body) => ({ kind: "update" as const, body })),
    ];
    const out: Array<{ create?: Row[]; update?: Row[] }> = [];
    for (let start = 0; start < items.length; start += PER_OPERATION) {
        const slice = items.slice(start, start + PER_OPERATION);
        const create = slice.filter((entry) => entry.kind === "create").map((entry) => entry.body);
        const update = slice.filter((entry) => entry.kind === "update").map((entry) => entry.body);
        out.push({ ...(create.length > 0 ? { create } : {}), ...(update.length > 0 ? { update } : {}) });
    }
    return out;
}

function numbers(value: unknown): number[] {
    return Array.isArray(value) ? value.filter((entry): entry is number => typeof entry === "number") : [];
}

async function upsert(args: Args, ctx: ToolContext) {
    const creates = (args.create ?? []).map(createBody);
    const updates = (args.update ?? []).map(updateBody);
    const total = creates.length + updates.length;
    if (total === 0) throw toolError("INVALID_INPUT", "Give create or update items.", { field: "create" });

    const id = await resolveProductId(ctx, args.product);
    const path = `${PRODUCTS_PATH}/${id}/variations/batch`;
    const adminUrl = ctx.adminUrl(adminPath("product", { id }));
    const shop = shopOf(ctx.grant);
    const empty = { created: [], updated: [], errors: [] };

    if (total > DIRECT_MAX) {
        const context = await conventionsOf(ctx);
        const operations: PlanOperation[] = chunks(creates, updates).map((body) => ({
            route: "admin.variations.batch",
            method: "POST",
            path,
            body,
        }));
        const plan = await createPlan(ctx, { kind: "variations_bulk", tool: "variations_upsert", operations });
        const out = {
            ...empty,
            plan: {
                count: plan.rendered.count ?? total,
                sample: sampleOf(plan, context),
                skipped: plan.rendered.skipped?.length ?? 0,
            },
            admin_url: adminUrl,
            shop,
            ...approvalOf(plan, context),
        };
        return ok(out, `${total} variation change(s) for product ${id} need a preview. ${approvalText(plan)}`);
    }

    const body: Row = {};
    if (creates.length > 0) body.create = creates;
    if (updates.length > 0) body.update = updates;
    const result = await writeOrPlan(
        ctx,
        "variations_upsert",
        () => ctx.api.request<{ data?: Row }>({ route: "admin.variations.batch", method: "POST", path, body }),
        { route: "admin.variations.batch", method: "POST", path, body },
    );
    if ("plan" in result) {
        const context = await conventionsOf(ctx);
        return ok({ ...empty, admin_url: adminUrl, shop, ...approvalOf(result.plan, context) }, approvalText(result.plan));
    }
    const data = result.done.data?.data ?? {};
    const created = numbers(data.created);
    const updated = numbers(data.updated);
    const errors = updates
        .map((entry) => entry.id as number)
        .filter((variationId) => !updated.includes(variationId))
        .map((variationId) => ({ variation_id: variationId, error: "not_found" }));
    const out = { created, updated, errors, admin_url: adminUrl, shop };
    const missing = errors.length > 0 ? ` Not found: ${errors.map((entry) => entry.variation_id).join(", ")}.` : "";
    return ok(out, `Product ${id}: created ${created.length}, updated ${updated.length} variation(s).${missing}\n${adminUrl}`);
}

export const variationsUpsert: ToolDefinition<typeof input, typeof output> = {
    name: "variations_upsert",
    title: "Create or update variations",
    description:
        "Create or update variations / تنوع‌های محصول (size, color…) of a variable product: attribute terms, prices (unit required), sale price, SKU, status. Up to 20 items apply directly; more return a plan_id to show and apply with plan_apply. Stock: use inventory_adjust.",
    toolset: "catalog",
    access: "write",
    capability: "catalog.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.products.index", "admin.variations.batch", "admin.mcp.plans.store"],
    handler: upsert,
};
