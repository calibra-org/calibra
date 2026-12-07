import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import type { Capability } from "#authz/capabilities";
import { AiErrors } from "#exceptions/ai_error";
import Coupon from "#models/coupon";
import Deal from "#models/deal";
import Product from "#models/product";
import ProductVariation from "#models/product_variation";
import { loadProductDeals, productEffectivePrice } from "#services/ai/budget_service";
import type { DiscountChange, PriceChange } from "#services/ai/budget_service";
import {
    couponDiscountChange,
    couponDiscountTarget,
    type CouponDiscountFields,
    dealDiscountChange,
    dealPriceChange,
} from "#services/ai/discount_changes";
import { PLAN_LIMITS } from "#services/ai/plan_types";
import type { PlanKind, PlanOperationInput, RenderedItem, RenderedPlan } from "#services/ai/plan_types";
import { preloadDeals } from "#services/merchandising/deal_rules";
import { resolvePrice } from "#services/price_resolver";
import { loadShopCalendar } from "#services/shipping/shop_calendar";
import { adminDealCreateValidator, adminDealUpdateValidator } from "#validators/admin/deal_validator";
import { adminDeliverySlotsUpdateValidator } from "#validators/admin/delivery_slots_validator";
import { adminShippingCalendarValidator } from "#validators/admin/shipping_validator";
import { batchProductsValidator, updateProductValidator } from "#validators/catalog/product_validator";
import { batchVariationsValidator, createVariationValidator } from "#validators/catalog/variation_validator";
import { createCouponValidator, updateCouponValidator } from "#validators/coupons/coupon_validator";

/**
 * The plan kinds (`docs/mcp.md` §4.6 step 1): for each write kind, the routes it may contain and, per
 * route, the **declared change set** (the body fields allowed), checked against the route's own
 * VineJS validators without side effects, plus how the API renders the operation from the current
 * database state. Field names come from the route validators, not from the doc's prose (the doc's
 * `date_on_sale_from` / `date_on_sale_to` are `sale_starts_at` / `sale_ends_at` here, and the product
 * validators carry no `stock_status`).
 *
 * `PLAN_KINDS` (the kind names) lives in `#services/ai/plan_types`; this file exports the specs as
 * {@link PLAN_KIND_SPECS}.
 */

/** What the API learns from one operation's body (§4.6 step 4). */
export interface OperationRender {
    items: RenderedItem[];
    skipped: RenderedPlan["skipped"];
    prices: PriceChange[];
    /** Coupon and deal discounts the operation sets (`coupon_max_percent`, `coupon_max_fixed_rial`). */
    discounts?: DiscountChange[];
    /** Items the operation trashes or deletes (`trash_per_day`). */
    trash: number;
    affected?: Record<string, number>;
}

/** One route a kind may contain. */
export interface PlanRouteSpec {
    method: PlanOperationInput["method"];
    /** The capability the route's gate needs (checked against the requester's role). */
    capability: Capability;
    /**
     * Parses `body` with the route's own validators and refuses fields outside the change set
     * (`422 E_MCP_FIELD_FORBIDDEN`, field named from `field`). Answers the operation's item count.
     */
    check(body: unknown, field: string): Promise<number>;
    /** Renders the operation from the current database state (read-only). */
    render(trx: TransactionClientContract, body: unknown, params: Readonly<Record<string, string>>): Promise<OperationRender>;
}

export interface PlanKindSpec {
    routes: Readonly<Record<string, PlanRouteSpec>>;
    /** Most operations one plan of this kind carries. */
    maxOperations: number;
    /** Items count toward `bulk_items_max` / `bulk_items_per_day` (bulk kinds). */
    bulk: boolean;
}

export type WritePlanKind = Exclude<PlanKind, "customer_export">;

/** Product fields a bulk update may change (`updateProductValidator` names). */
export const PRODUCT_BULK_FIELDS = [
    "regular_price",
    "sale_price",
    "sale_starts_at",
    "sale_ends_at",
    "status",
    "category_ids",
    "tag_ids",
] as const;

/** Variation fields a bulk upsert may set (`createVariationValidator` names). */
export const VARIATION_BULK_FIELDS = ["sku", "regular_price", "sale_price", "sale_starts_at", "sale_ends_at", "status"] as const;

type Body = Record<string, unknown>;

function isRecord(value: unknown): value is Body {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Refuses a body that is not an object, or that carries a key outside `allowed`. */
function assertKeys(value: unknown, allowed: readonly string[], field: string): Body {
    if (!isRecord(value)) throw AiErrors.fieldForbidden(field, "shape");
    for (const key of Object.keys(value)) {
        if (!allowed.includes(key)) throw AiErrors.fieldForbidden(`${field}.${key}`);
    }
    return value;
}

/** A route that takes no body (`DELETE`): an empty object counts as none. */
function assertNoBody(body: unknown, field: string): void {
    if (body === null || body === undefined) return;
    if (isRecord(body) && Object.keys(body).length === 0) return;
    throw AiErrors.fieldForbidden(field, "no_body");
}

function assertItemCap(count: number, field: string): number {
    if (count > PLAN_LIMITS.itemsPerOperation) throw AiErrors.fieldForbidden(field, "too_many");
    return Math.max(1, count);
}

function positiveId(value: unknown, field: string): number {
    const id = typeof value === "number" ? value : Number.NaN;
    if (!Number.isSafeInteger(id) || id <= 0) throw AiErrors.fieldForbidden(field, "id");
    return id;
}

function numeric(value: unknown): number | null {
    if (value === null || value === undefined) return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function isoOrNull(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.toISOString();
    if (DateTime.isDateTime(value)) return value.toUTC().toISO();
    return String(value);
}

function asDateTime(value: unknown): DateTime | null {
    if (value === null || value === undefined) return null;
    const parsed = DateTime.fromISO(String(value), { zone: "utc" });
    return parsed.isValid ? parsed : null;
}

/** Display names of products (Persian first, then any locale). */
async function productNames(trx: TransactionClientContract, ids: readonly number[]): Promise<Map<number, string>> {
    const names = new Map<number, string>();
    if (ids.length === 0) return names;
    const rows = (await trx
        .from("product_translations")
        .whereIn("product_id", [...ids])
        .select("product_id", "locale", "name")
        .orderByRaw("CASE WHEN locale = 'fa' THEN 0 ELSE 1 END")) as Array<{
        product_id: number | string;
        name: string;
    }>;
    for (const row of rows) if (!names.has(Number(row.product_id))) names.set(Number(row.product_id), row.name);
    return names;
}

async function linkIds(trx: TransactionClientContract, table: string, column: string, productId: number): Promise<number[]> {
    const rows = (await trx.from(table).where("product_id", productId).select(column)) as Array<Record<string, number | string>>;
    return rows.map((row) => Number(row[column])).sort((a, b) => a - b);
}

/** The before / after of the product fields an update changes; prices as integers (Rial). */
async function productDiff(
    trx: TransactionClientContract,
    product: Product,
    update: Body,
): Promise<{ before: Body; after: Body; price: PriceChange }> {
    await loadProductDeals(product);
    const priceBefore = productEffectivePrice(product);
    const before: Body = {};
    const after: Body = {};
    for (const field of PRODUCT_BULK_FIELDS) {
        if (!Object.hasOwn(update, field)) continue;
        if (field === "category_ids" || field === "tag_ids") {
            const table = field === "category_ids" ? "product_category_links" : "product_tag_links";
            const column = field === "category_ids" ? "category_id" : "tag_id";
            before[field] = await linkIds(trx, table, column, Number(product.id));
            after[field] = [...(update[field] as number[])].sort((a, b) => a - b);
            continue;
        }
        if (field === "regular_price" || field === "sale_price") {
            const key = field === "regular_price" ? "regularPrice" : "salePrice";
            before[field] = numeric(product[key]);
            after[field] = numeric(update[field]);
            continue;
        }
        if (field === "sale_starts_at" || field === "sale_ends_at") {
            const key = field === "sale_starts_at" ? "saleStartsAt" : "saleEndsAt";
            before[field] = isoOrNull(product[key]);
            after[field] = isoOrNull(asDateTime(update[field]));
            continue;
        }
        before[field] = product.status;
        after[field] = update[field];
    }
    /** The effective price after the change, computed in memory (never saved). */
    if (Object.hasOwn(update, "regular_price")) product.regularPrice = numeric(update.regular_price) as never;
    if (Object.hasOwn(update, "sale_price")) product.salePrice = numeric(update.sale_price) as never;
    if (Object.hasOwn(update, "sale_starts_at")) product.saleStartsAt = asDateTime(update.sale_starts_at);
    if (Object.hasOwn(update, "sale_ends_at")) product.saleEndsAt = asDateTime(update.sale_ends_at);
    const priceAfter = productEffectivePrice(product);
    before.effective_price = priceBefore;
    after.effective_price = priceAfter;
    return { before, after, price: { kind: "product", id: Number(product.id), before: priceBefore, after: priceAfter } };
}

/** Product ids of a batch `delete` list (`[1, 2]` or `[{ id }]`). */
function deleteIds(body: Body): number[] {
    const list = Array.isArray(body.delete) ? (body.delete as unknown[]) : [];
    return list.map((entry) => (typeof entry === "number" ? entry : Number((entry as { id?: unknown }).id)));
}

function emptyRender(): OperationRender {
    return { items: [], skipped: [], prices: [], trash: 0 };
}

/** `products_bulk`: `admin.products.batch` with `update` items and soft `delete` ids only. */
const productsBatch: PlanRouteSpec = {
    method: "POST",
    capability: "catalog.manage",
    async check(body, field) {
        const record = assertKeys(body, ["update", "delete"], field);
        await batchProductsValidator.validate(record);
        const updates = Array.isArray(record.update) ? (record.update as unknown[]) : [];
        const deletes = Array.isArray(record.delete) ? (record.delete as unknown[]) : [];
        for (const [index, item] of updates.entries()) {
            const itemField = `${field}.update.${index}`;
            const update = assertKeys(item, ["id", ...PRODUCT_BULK_FIELDS], itemField);
            positiveId(update.id, `${itemField}.id`);
            if (Object.keys(update).length < 2) throw AiErrors.fieldForbidden(itemField, "empty");
            await updateProductValidator.validate(update);
        }
        for (const [index, entry] of deletes.entries()) {
            const itemField = `${field}.delete.${index}`;
            if (typeof entry === "number") positiveId(entry, itemField);
            else positiveId(assertKeys(entry, ["id"], itemField).id, `${itemField}.id`);
        }
        if (updates.length + deletes.length === 0) throw AiErrors.fieldForbidden(field, "empty");
        return assertItemCap(updates.length + deletes.length, field);
    },
    async render(trx, body) {
        const record = body as Body;
        const updates = (Array.isArray(record.update) ? record.update : []) as Body[];
        const deletes = deleteIds(record);
        const ids = [...updates.map((item) => Number(item.id)), ...deletes];
        const products = await Product.query({ client: trx }).whereIn("id", ids).whereNull("deleted_at");
        const byId = new Map(products.map((product) => [Number(product.id), product]));
        const names = await productNames(trx, [...byId.keys()]);
        const out = emptyRender();
        for (const update of updates) {
            const id = Number(update.id);
            const product = byId.get(id);
            if (!product) {
                out.skipped.push({ entity_kind: "product", entity_id: id, reason: "not_found" });
                continue;
            }
            const diff = await productDiff(trx, product, update);
            out.items.push({ entity_kind: "product", entity_id: id, name: names.get(id) ?? null, ...diff });
            out.prices.push(diff.price);
        }
        for (const id of deletes) {
            const product = byId.get(id);
            if (!product) {
                out.skipped.push({ entity_kind: "product", entity_id: id, reason: "not_found" });
                continue;
            }
            out.items.push({
                entity_kind: "product",
                entity_id: id,
                name: names.get(id) ?? null,
                before: { status: product.status, trashed: false },
                after: { trashed: true },
            });
            out.trash += 1;
        }
        return out;
    },
};

/** `variations_bulk`: `admin.variations.batch` with price, sale, sku and status fields; no deletes. */
const variationsBatch: PlanRouteSpec = {
    method: "POST",
    capability: "catalog.manage",
    async check(body, field) {
        const record = assertKeys(body, ["create", "update"], field);
        await batchVariationsValidator.validate(record);
        const creates = Array.isArray(record.create) ? (record.create as unknown[]) : [];
        const updates = Array.isArray(record.update) ? (record.update as unknown[]) : [];
        for (const [index, item] of creates.entries()) {
            const create = assertKeys(item, [...VARIATION_BULK_FIELDS, "attribute_pins"], `${field}.create.${index}`);
            await createVariationValidator.validate(create);
        }
        for (const [index, item] of updates.entries()) {
            const itemField = `${field}.update.${index}`;
            const update = assertKeys(item, ["id", ...VARIATION_BULK_FIELDS], itemField);
            positiveId(update.id, `${itemField}.id`);
            await createVariationValidator.validate(update);
        }
        if (creates.length + updates.length === 0) throw AiErrors.fieldForbidden(field, "empty");
        return assertItemCap(creates.length + updates.length, field);
    },
    async render(trx, body, params) {
        const record = body as Body;
        const productId = Number(params.product_id);
        const out = emptyRender();
        const product = await Product.query({ client: trx }).where("id", productId).whereNull("deleted_at").first();
        const creates = (Array.isArray(record.create) ? record.create : []) as Body[];
        const updates = (Array.isArray(record.update) ? record.update : []) as Body[];
        if (!product || product.type !== "variable") {
            out.skipped.push({ entity_kind: "product", entity_id: productId, reason: product ? "not_variable" : "not_found" });
            return out;
        }
        const name = (await productNames(trx, [productId])).get(productId) ?? null;
        for (const create of creates) {
            out.items.push({ entity_kind: "variation", entity_id: 0, name, before: {}, after: { ...create } });
        }
        const ids = updates.map((item) => Number(item.id));
        const rows = (await trx
            .from("product_variations")
            .where("product_id", productId)
            .whereIn("id", ids)
            .whereNull("deleted_at")
            .select("id", "sku", "status", "regular_price", "sale_price", "sale_starts_at", "sale_ends_at")) as Array<
            Record<string, unknown>
        >;
        const byId = new Map(rows.map((row) => [Number(row.id), row]));
        for (const update of updates) {
            const id = Number(update.id);
            const row = byId.get(id);
            if (!row) {
                out.skipped.push({ entity_kind: "variation", entity_id: id, reason: "not_found" });
                continue;
            }
            const current = {
                regularPrice: numeric(row.regular_price),
                salePrice: numeric(row.sale_price),
                saleStartsAt: row.sale_starts_at ? DateTime.fromJSDate(new Date(String(row.sale_starts_at))) : null,
                saleEndsAt: row.sale_ends_at ? DateTime.fromJSDate(new Date(String(row.sale_ends_at))) : null,
            };
            const next = {
                regularPrice: Object.hasOwn(update, "regular_price") ? numeric(update.regular_price) : current.regularPrice,
                salePrice: Object.hasOwn(update, "sale_price") ? numeric(update.sale_price) : current.salePrice,
                saleStartsAt: Object.hasOwn(update, "sale_starts_at") ? asDateTime(update.sale_starts_at) : current.saleStartsAt,
                saleEndsAt: Object.hasOwn(update, "sale_ends_at") ? asDateTime(update.sale_ends_at) : current.saleEndsAt,
            };
            const priceBefore = numeric(resolvePrice(product as never, current as never).effectivePrice);
            const priceAfter = numeric(resolvePrice(product as never, next as never).effectivePrice);
            const before: Body = { effective_price: priceBefore };
            const after: Body = { effective_price: priceAfter };
            for (const field of VARIATION_BULK_FIELDS) {
                if (!Object.hasOwn(update, field)) continue;
                before[field] = field.endsWith("_at") ? isoOrNull(row[field]) : (numeric(row[field]) ?? row[field] ?? null);
                after[field] = update[field] ?? null;
            }
            out.items.push({ entity_kind: "variation", entity_id: id, name, before, after });
            out.prices.push({ kind: "variation", id, before: priceBefore, after: priceAfter });
        }
        return out;
    },
};

/**
 * A destructive route: no body (a `DELETE`), one entity read for the rendered target, and what else
 * it takes with it (`affected`).
 */
function deleteRoute(options: {
    capability: Capability;
    entityKind: string;
    load: (trx: TransactionClientContract, params: Readonly<Record<string, string>>) => Promise<Body | null>;
    name: (row: Body) => string | null;
    affected?: (trx: TransactionClientContract, params: Readonly<Record<string, string>>) => Promise<Record<string, number>>;
}): PlanRouteSpec {
    return {
        method: "DELETE",
        capability: options.capability,
        async check(body, field) {
            assertNoBody(body, field);
            return 1;
        },
        async render(trx, _body, params) {
            const out = emptyRender();
            const id = Number(params.id);
            const row = await options.load(trx, params);
            if (!row) {
                out.skipped.push({ entity_kind: options.entityKind, entity_id: id, reason: "not_found" });
                return out;
            }
            out.items.push({
                entity_kind: options.entityKind,
                entity_id: id,
                name: options.name(row),
                before: row,
                after: { deleted: true },
            });
            out.trash = 1;
            if (options.affected) out.affected = await options.affected(trx, params);
            return out;
        },
    };
}

async function countOf(query: Promise<unknown>): Promise<number> {
    const row = (await query) as Array<{ count: string | number }>;
    return Number(row[0]?.count ?? 0);
}

/** `destructive`: one operation on a route `destructive_preview` covers (§5.3, §5.8). */
const DESTRUCTIVE_ROUTES: Readonly<Record<string, PlanRouteSpec>> = {
    "admin.shippingZones.destroy": deleteRoute({
        capability: "settings.manage",
        entityKind: "shipping_zone",
        load: async (trx, params) =>
            ((await trx.from("shipping_zones").where("id", Number(params.id)).select("id", "name").first()) as Body | null) ??
            null,
        name: (row) => String(row.name),
        affected: async (trx, params) => ({
            methods: await countOf(trx.from("shipping_zone_methods").where("zone_id", Number(params.id)).count("* as count")),
        }),
    }),
    "admin.shippingMethods.destroy": deleteRoute({
        capability: "settings.manage",
        entityKind: "shipping_method",
        load: async (trx, params) =>
            ((await trx
                .from("shipping_methods")
                .where("id", Number(params.id))
                .select("id", "title_default")
                .first()) as Body | null) ?? null,
        name: (row) => String(row.title_default),
        affected: async (trx, params) => ({
            zones: await countOf(trx.from("shipping_zone_methods").where("method_id", Number(params.id)).count("* as count")),
        }),
    }),
    "admin.shippingZoneMethods.destroy": deleteRoute({
        capability: "settings.manage",
        entityKind: "shipping_zone_method",
        load: async (trx, params) =>
            ((await trx
                .from("shipping_zone_methods")
                .where("id", Number(params.id))
                .where("zone_id", Number(params.zone_id))
                .select("id", "zone_id", "method_id", "title_override")
                .first()) as Body | null) ?? null,
        name: (row) => (row.title_override === null ? null : String(row.title_override)),
    }),
    "admin.taxRates.destroy": deleteRoute({
        capability: "settings.manage",
        entityKind: "tax_rate",
        load: async (trx, params) =>
            ((await trx
                .from("tax_rates")
                .where("id", Number(params.id))
                .select("id", "label", "rate", "country")
                .first()) as Body | null) ?? null,
        name: (row) => (row.label === null ? null : String(row.label)),
    }),
    "admin.reviews.reply.destroy": deleteRoute({
        capability: "catalog.manage",
        entityKind: "review_reply",
        load: async (trx, params) =>
            ((await trx
                .from("product_reviews")
                .where("id", Number(params.id))
                .whereNotNull("reply_body")
                .select("id", "product_id", "reply_draft")
                .first()) as Body | null) ?? null,
        name: () => null,
    }),
    "admin.shippingCalendar.update": {
        method: "PUT",
        capability: "settings.manage",
        async check(body, field) {
            await adminShippingCalendarValidator.validate(assertKeys(body, ["working_days", "holidays"], field));
            return 1;
        },
        async render(_trx, body) {
            const calendar = await loadShopCalendar();
            const record = body as Body;
            return {
                ...emptyRender(),
                items: [
                    {
                        entity_kind: "shipping_calendar",
                        entity_id: 0,
                        name: null,
                        before: { working_days: calendar.workingDays, holidays: calendar.holidays },
                        after: { working_days: record.working_days, holidays: record.holidays },
                    },
                ],
            };
        },
    },
    "admin.shippingMethods.deliverySlots.update": {
        method: "PUT",
        capability: "settings.manage",
        async check(body, field) {
            if (!isRecord(body)) throw AiErrors.fieldForbidden(field, "shape");
            await adminDeliverySlotsUpdateValidator.validate(body);
            return 1;
        },
        async render(trx, body, params) {
            const id = Number(params.id);
            const method = (await trx
                .from("shipping_methods")
                .where("id", id)
                .select("id", "title_default")
                .first()) as Body | null;
            const out = emptyRender();
            if (!method) {
                out.skipped.push({ entity_kind: "shipping_method", entity_id: id, reason: "not_found" });
                return out;
            }
            const windows = await countOf(trx.from("delivery_slot_windows").where("shipping_method_id", id).count("* as count"));
            const record = body as Body;
            out.items.push({
                entity_kind: "delivery_slots",
                entity_id: id,
                name: String(method.title_default),
                before: { windows },
                after: { enabled: record.enabled, windows: Array.isArray(record.windows) ? record.windows.length : 0 },
            });
            return out;
        },
    },
};

/** A coupon write for `over_budget`: the route's own validator, never shopper emails. */
function couponRoute(method: "POST" | "PATCH"): PlanRouteSpec {
    return {
        method,
        capability: "marketing.manage",
        async check(body, field) {
            if (!isRecord(body) || Object.keys(body).length === 0) throw AiErrors.fieldForbidden(field, "empty");
            if (Array.isArray(body.email_restrictions) && body.email_restrictions.length > 0) {
                throw AiErrors.fieldForbidden(`${field}.email_restrictions`);
            }
            await (method === "POST" ? createCouponValidator : updateCouponValidator).validate(body);
            return 1;
        },
        async render(trx, body, params) {
            const record = body as CouponDiscountFields & { code?: string };
            const out = emptyRender();
            let coupon: Coupon | null = null;
            if (params.id !== undefined) {
                coupon = await Coupon.query({ client: trx })
                    .where("id", Number(params.id))
                    .whereNull("deleted_at")
                    .preload("productConstraints")
                    .preload("categoryConstraints")
                    .first();
                if (!coupon) {
                    out.skipped.push({ entity_kind: "coupon", entity_id: Number(params.id), reason: "not_found" });
                    return out;
                }
            }
            const target = couponDiscountTarget(record, coupon);
            const discount = await couponDiscountChange(target);
            out.items.push({
                entity_kind: "coupon",
                entity_id: coupon ? Number(coupon.id) : 0,
                name: record.code ?? coupon?.code ?? null,
                before: coupon
                    ? {
                          discount_type: coupon.discountType,
                          amount_minor: numeric(coupon.amountMinor),
                          amount_percent: numeric(coupon.amountPercent),
                      }
                    : {},
                after: {
                    discount_type: target.type ?? null,
                    amount_minor: target.amountMinor,
                    amount_percent: target.amountPercent,
                },
            });
            if (discount) out.discounts = [discount];
            return out;
        },
    };
}

/**
 * A deal write for `over_budget`: the route's own validator; renders the discount and the change to
 * the target's effective price as the write would check them (`applyDealWrite`).
 */
function dealRoute(method: "POST" | "PATCH"): PlanRouteSpec {
    return {
        method,
        capability: "catalog.manage",
        async check(body, field) {
            if (!isRecord(body) || Object.keys(body).length === 0) throw AiErrors.fieldForbidden(field, "empty");
            await (method === "POST" ? adminDealCreateValidator : adminDealUpdateValidator).validate(body);
            return 1;
        },
        async render(trx, body, params) {
            const record = body as Body;
            const out = emptyRender();
            let stored: Deal | null = null;
            if (params.id !== undefined) {
                stored = await Deal.query({ client: trx }).where("id", Number(params.id)).first();
                if (!stored) {
                    out.skipped.push({ entity_kind: "deal", entity_id: Number(params.id), reason: "not_found" });
                    return out;
                }
            }
            const productId = stored ? Number(stored.productId) : Number(record.product_id);
            const variationId = stored ? numeric(stored.variationId) : numeric(record.variation_id);
            const product = await Product.query({ client: trx })
                .where("id", productId)
                .whereNull("deleted_at")
                .preload("deals", preloadDeals)
                .first();
            const variation =
                product && variationId !== null
                    ? await ProductVariation.query({ client: trx })
                          .where("id", variationId)
                          .where("product_id", productId)
                          .whereNull("deleted_at")
                          .first()
                    : null;
            if (!product || (variationId !== null && !variation)) {
                out.skipped.push({ entity_kind: "deal", entity_id: Number(stored?.id ?? 0), reason: "target_not_found" });
                return out;
            }
            const regular = numeric(resolvePrice(product as never, variation ?? undefined, DateTime.utc(), []).regularPrice);
            const dealPrice = numeric(record.deal_price) ?? numeric(stored?.dealPrice) ?? 0;
            if (regular === null || dealPrice >= regular) {
                out.skipped.push({ entity_kind: "deal", entity_id: Number(stored?.id ?? 0), reason: "price_not_below_regular" });
                return out;
            }
            const isActive = typeof record.is_active === "boolean" ? record.is_active : (stored?.isActive ?? true);
            const priceChanged = stored === null || numeric(stored.dealPrice) !== dealPrice;
            const price = dealPriceChange(product, variation, {
                id: stored ? Number(stored.id) : null,
                variationId,
                dealPriceRial: dealPrice,
                isActive,
            });
            if (priceChanged) out.discounts = [dealDiscountChange(regular, dealPrice)];
            if (priceChanged || stored?.isActive !== isActive) out.prices.push(price);
            const name = (await productNames(trx, [productId])).get(productId) ?? null;
            out.items.push({
                entity_kind: "deal",
                entity_id: stored ? Number(stored.id) : 0,
                name,
                before: stored
                    ? { deal_price: numeric(stored.dealPrice), is_active: stored.isActive, effective_price: price.before }
                    : { effective_price: price.before },
                after: { deal_price: dealPrice, is_active: isActive, effective_price: price.after },
            });
            return out;
        },
    };
}

/**
 * `over_budget`: one tier-1 operation that answered `E_AI_BUDGET_EXCEEDED` with `approvable: true`:
 * the price-drift writes (`product_update`'s price fields, a variation batch, a deal's price), the
 * trash budget (`product_trash`) and the coupon budgets (coupon and deal discounts).
 */
const OVER_BUDGET_ROUTES: Readonly<Record<string, PlanRouteSpec>> = {
    "admin.products.patch": {
        method: "PATCH",
        capability: "catalog.manage",
        async check(body, field) {
            const record = assertKeys(body, PRODUCT_BULK_FIELDS, field);
            if (Object.keys(record).length === 0) throw AiErrors.fieldForbidden(field, "empty");
            await updateProductValidator.validate(record);
            return 1;
        },
        async render(trx, body, params) {
            return productsBatch.render(trx, { update: [{ ...(body as Body), id: Number(params.id) }] }, params);
        },
    },
    "admin.products.destroy": {
        method: "DELETE",
        capability: "catalog.manage",
        async check(body, field) {
            assertNoBody(body, field);
            return 1;
        },
        async render(trx, _body, params) {
            return productsBatch.render(trx, { delete: [Number(params.id)] }, params);
        },
    },
    "admin.variations.batch": variationsBatch,
    "admin.coupons.store": couponRoute("POST"),
    "admin.coupons.patch": couponRoute("PATCH"),
    "admin.deals.store": dealRoute("POST"),
    "admin.deals.update": dealRoute("PATCH"),
};

export const PLAN_KIND_SPECS: Readonly<Record<WritePlanKind, PlanKindSpec>> = {
    products_bulk: {
        routes: { "admin.products.batch": productsBatch },
        maxOperations: PLAN_LIMITS.operationsPerPlan,
        bulk: true,
    },
    variations_bulk: {
        routes: { "admin.variations.batch": variationsBatch },
        maxOperations: PLAN_LIMITS.operationsPerPlan,
        bulk: true,
    },
    destructive: { routes: DESTRUCTIVE_ROUTES, maxOperations: 1, bulk: false },
    over_budget: { routes: OVER_BUDGET_ROUTES, maxOperations: 1, bulk: false },
};

/** Whether `kind` is a write kind (it has a spec here). */
export function isWritePlanKind(kind: string): kind is WritePlanKind {
    return Object.hasOwn(PLAN_KIND_SPECS, kind);
}
