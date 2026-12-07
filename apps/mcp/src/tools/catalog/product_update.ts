import { z } from "zod";

import { toolError } from "../../api/errors";
import { dateInput, parseDateInput } from "../../conventions/dates";
import { moneyInput, toRial } from "../../conventions/money";
import { clip } from "../../conventions/text";
import { conventionsOf, ok, shopOf, shopOutput } from "../common";
import { approvalFields, approvalOf, approvalText, type PlanOperation, writeOrPlan } from "../plans";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

import { productOut } from "./product_get";
import {
    dataOf,
    fetchProduct,
    htmlToText,
    idInput,
    mergedTranslation,
    PRODUCTS_PATH,
    productRefInput,
    resolveProductId,
} from "./shared";

/**
 * `product_update` (`docs/mcp.md` §5.3): change one product and answer the changed fields before and
 * after. The write carries `If-Match` (the `updated_at` the model read, else the one just fetched), so
 * an edit made meanwhile answers `STALE`. A price change over the daily price-drift budget that a
 * person may approve becomes an `over_budget` plan (§4.6) when it carries only plannable fields.
 */

/** Body fields an `over_budget` plan on `admin.products.patch` may carry (`PRODUCT_BULK_FIELDS`). */
const PLANNABLE_FIELDS = new Set([
    "regular_price",
    "sale_price",
    "sale_starts_at",
    "sale_ends_at",
    "status",
    "category_ids",
    "tag_ids",
]);

const changesInput = z
    .object({
        name: z.string().trim().min(1).max(300).optional(),
        status: z.enum(["publish", "draft", "private", "pending"]).optional(),
        price: moneyInput.optional().describe("New regular price; unit required."),
        sale_price: moneyInput.nullable().optional().describe("New sale price, or null to end the sale."),
        sale_window: z
            .object({
                from: dateInput.nullable().optional(),
                to: dateInput.nullable().optional(),
            })
            .strict()
            .optional()
            .describe("When the sale price applies (ISO or Jalali dates); null clears a bound."),
        sku: z.string().trim().min(1).max(100).nullable().optional(),
        description_html: z.string().max(20_000).optional(),
        short_description: z.string().max(2_000).nullable().optional(),
        category_ids: z.array(idInput).max(50).optional().describe("Replaces the product's categories."),
        brand_id: idInput.nullable().optional(),
        tag_ids: z.array(idInput).max(50).optional().describe("Replaces the product's tags."),
        image_media_ids: z.array(idInput).max(30).optional().describe("Replaces the images; the first is the main one."),
    })
    .strict();

const input = z
    .object({
        product: productRefInput,
        updated_at: z.string().min(1).max(64).optional().describe("The updated_at product_get returned (refuses a stale edit)."),
        changes: changesInput,
    })
    .strict();

const fieldValue = z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(z.string()),
    z.record(z.string(), z.unknown()),
]);

const output = z.object({
    product: z.object({ id: z.number(), name: z.string(), status: z.string() }).optional(),
    changed_fields: z.array(z.string()).optional(),
    before: z.record(z.string(), fieldValue).optional(),
    after: z.record(z.string(), fieldValue).optional(),
    admin_url: z.string(),
    shop: shopOutput,
    ...approvalFields,
});

type Args = z.infer<typeof input>;
type Product = ReturnType<typeof productOut>;
type Row = Record<string, unknown>;
type Field = z.infer<typeof fieldValue>;

/** The PATCH body of `changes`, against the stored product (translations resent whole). */
function patchBody(changes: Args["changes"], stored: Row, context: ShopContext): Row {
    const body: Row = {};
    if (changes.status !== undefined) body.status = changes.status;
    if (changes.price !== undefined) body.regular_price = toRial(changes.price, "changes.price");
    if (changes.sale_price !== undefined) {
        body.sale_price = changes.sale_price === null ? null : toRial(changes.sale_price, "changes.sale_price");
    }
    if (changes.sale_window?.from !== undefined) {
        body.sale_starts_at =
            changes.sale_window.from === null
                ? null
                : parseDateInput(changes.sale_window.from, "from", context.timezone).toISOString();
    }
    if (changes.sale_window?.to !== undefined) {
        body.sale_ends_at =
            changes.sale_window.to === null ? null : parseDateInput(changes.sale_window.to, "to", context.timezone).toISOString();
    }
    if (changes.sku !== undefined) body.sku = changes.sku;
    if (changes.category_ids !== undefined) body.category_ids = changes.category_ids;
    if (changes.tag_ids !== undefined) body.tag_ids = changes.tag_ids;
    if (changes.brand_id !== undefined) body.brand_ids = changes.brand_id === null ? [] : [changes.brand_id];
    if (changes.image_media_ids !== undefined) body.image_media_ids = changes.image_media_ids;
    const text: Row = {};
    if (changes.name !== undefined) text.name = changes.name;
    if (changes.description_html !== undefined) text.description = changes.description_html;
    if (changes.short_description !== undefined) text.short_description = changes.short_description;
    if (Object.keys(text).length > 0) body.translations = [mergedTranslation(stored, text)];
    return body;
}

/** The comparable value of each field a change may touch. */
function fieldsOf(product: Product, raw: Row): Record<string, Field> {
    const description = typeof raw.description === "string" ? clip(htmlToText(raw.description), 200) : null;
    return {
        name: product.name,
        status: product.status,
        price: product.price?.display ?? null,
        sale_price: product.sale_price?.display ?? null,
        sale_window: { from: product.sale_window.from?.jalali ?? null, to: product.sale_window.to?.jalali ?? null },
        sku: product.sku,
        description: description,
        short_description: product.short_description,
        categories: product.categories.map((entry) => entry.name),
        brands: product.brands.map((entry) => entry.name),
        tags: product.tags.map((entry) => entry.name),
        images: product.images.map((image) => String(image.media_id)),
    };
}

/** Tool change keys → the compared fields they touch. */
const CHANGE_FIELDS: Readonly<Record<keyof Args["changes"], string>> = {
    name: "name",
    status: "status",
    price: "price",
    sale_price: "sale_price",
    sale_window: "sale_window",
    sku: "sku",
    description_html: "description",
    short_description: "short_description",
    category_ids: "categories",
    brand_id: "brands",
    tag_ids: "tags",
    image_media_ids: "images",
};

function diff(before: Record<string, Field>, after: Record<string, Field>, requested: string[]) {
    const changed = requested.filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]));
    return {
        changed_fields: changed,
        before: Object.fromEntries(changed.map((field) => [field, before[field] ?? null])),
        after: Object.fromEntries(changed.map((field) => [field, after[field] ?? null])),
    };
}

async function update(args: Args, ctx: ToolContext) {
    const keys = Object.keys(args.changes).filter((key) => args.changes[key as keyof Args["changes"]] !== undefined);
    if (keys.length === 0) throw toolError("INVALID_INPUT", "No change given.", { field: "changes" });
    const id = await resolveProductId(ctx, args.product);
    const context = await conventionsOf(ctx);
    const stored = await fetchProduct(ctx, id);
    const before = productOut(stored, context, ctx);
    const body = patchBody(args.changes, stored, context);
    const path = `${PRODUCTS_PATH}/${id}`;
    const plannable = Object.keys(body).every((key) => PLANNABLE_FIELDS.has(key));
    const operation: PlanOperation | null = plannable ? { route: "admin.products.patch", method: "PATCH", path, body } : null;

    const result = await writeOrPlan(
        ctx,
        "product_update",
        () =>
            ctx.api.request({
                route: "admin.products.patch",
                method: "PATCH",
                path,
                body,
                ifMatch: args.updated_at ?? before.updated_at ?? undefined,
            }),
        operation,
    );
    const shop = shopOf(ctx.grant);
    if ("plan" in result) {
        return ok({ admin_url: before.admin_url, shop, ...approvalOf(result.plan, context) }, approvalText(result.plan));
    }
    const updated = dataOf(result.done.data);
    const after = productOut(updated, context, ctx);
    const requested = [...new Set(keys.map((key) => CHANGE_FIELDS[key as keyof Args["changes"]]))];
    const changes = diff(fieldsOf(before, stored), fieldsOf(after, updated), requested);
    const out = {
        product: { id: after.id, name: after.name, status: after.status },
        ...changes,
        admin_url: after.admin_url,
        shop,
    };
    const lines = changes.changed_fields.map(
        (field) => `- ${field}: ${JSON.stringify(changes.before[field])} → ${JSON.stringify(changes.after[field])}`,
    );
    const head =
        lines.length === 0 ? `Product ${id} «${after.name}»: nothing changed.` : `Updated product ${id} «${after.name}»:`;
    return ok(out, [head, ...lines, after.admin_url].join("\n"));
}

export const productUpdate: ToolDefinition<typeof input, typeof output> = {
    name: "product_update",
    title: "Update a product",
    description:
        "Update one product / ویرایش محصول: name, status, price and sale price (unit required), sale window, SKU, descriptions, categories, brand, tags, images. Returns before/after of the changed fields. Pass updated_at from product_get to refuse a stale edit. Over-limit price changes return an approval plan instead.",
    toolset: "catalog",
    access: "write",
    capability: "catalog.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.products.index", "admin.products.show", "admin.products.patch", "admin.mcp.plans.store"],
    handler: update,
};
