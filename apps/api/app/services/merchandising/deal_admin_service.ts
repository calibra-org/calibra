import type { HttpContext } from "@adonisjs/core/http";
import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";
import { DateTime } from "luxon";

import { BusinessRuleException } from "#exceptions/domain_exceptions";
import Deal from "#models/deal";
import Product from "#models/product";
import ProductVariation from "#models/product_variation";
import { BudgetService, loadProductDeals } from "#services/ai/budget_service";
import { dealDiscountChange, dealPriceChange } from "#services/ai/discount_changes";
import { percentOffPrice } from "#services/merchandising/deal_rules";
import { resolvePrice } from "#services/price_resolver";
import { currentTrx, maybeTenantId } from "#services/tenant_context";

/**
 * The admin's reads and writes of deals (Marketing → Deals). Every query filters on the active
 * tenant explicitly on top of RLS (like `#services/reorder_service`), so a foreign id is a 404
 * even on a connection that bypasses RLS. Cross-field rules answer with stable `deal.*` rule codes.
 */

/** Restricts a deal query to the active tenant and loads what the admin transformer reads. */
function scoped(query: ModelQueryBuilderContract<typeof Deal>): ModelQueryBuilderContract<typeof Deal> {
    const tenantId = maybeTenantId();
    if (tenantId !== null) query.where("deals.tenant_id", String(tenantId));
    return query
        .preload("product", (q) => q.preload("translations").preload("images", (img) => img.preload("media")))
        .preload("variation");
}

export async function findDeal(id: number): Promise<Deal | null> {
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    return scoped(Deal.query().where("id", id)).first();
}

/** Every deal in display (drag-and-drop) order. */
export async function listDeals(): Promise<Deal[]> {
    return scoped(Deal.query()).orderBy("position", "asc").orderBy("id", "asc");
}

/** Variation id → its attribute terms in `locale` joined with " · " (for the admin rows). */
export async function variationLabels(deals: readonly Deal[], locale: string): Promise<Map<number, string>> {
    const ids = [...new Set(deals.filter((d) => d.variationId !== null).map((d) => Number(d.variationId)))];
    const labels = new Map<number, string>();
    if (ids.length === 0) return labels;
    const rows = (await currentTrx()
        .from("product_variation_attributes as pva")
        .innerJoin("product_attribute_term_translations as t", "t.term_id", "pva.term_id")
        .whereIn("pva.variation_id", ids)
        .whereIn("t.locale", [locale, "fa"])
        .orderBy("pva.attribute_id", "asc")
        .select("pva.variation_id", "t.locale", "t.name", "pva.attribute_id")) as {
        variation_id: number | string;
        locale: string;
        name: string;
        attribute_id: number | string;
    }[];
    const picked = new Map<string, { variation: number; name: string; exact: boolean }>();
    for (const row of rows) {
        const key = `${row.variation_id}:${row.attribute_id}`;
        const exact = row.locale === locale;
        const current = picked.get(key);
        if (!current || (exact && !current.exact))
            picked.set(key, { variation: Number(row.variation_id), name: row.name, exact });
    }
    for (const entry of picked.values()) {
        labels.set(entry.variation, labels.has(entry.variation) ? `${labels.get(entry.variation)} · ${entry.name}` : entry.name);
    }
    return labels;
}

function rule(ctx: HttpContext, key: string, fallback: string, field: string, data: Record<string, unknown> = {}): never {
    throw new BusinessRuleException(ctx.i18n.t(`messages.errors.deals.${key}`, data, fallback), `deal.${key}`, {
        field,
        ...data,
    });
}

function parseInstant(ctx: HttpContext, value: string, field: string): DateTime {
    const parsed = DateTime.fromISO(value, { setZone: true });
    if (!parsed.isValid) rule(ctx, "invalid_timestamp", "Invalid date and time", field);
    return parsed.toUTC();
}

/** The product (+ variation) a deal targets, validated to belong to this shop and be priceable. */
async function loadTarget(
    ctx: HttpContext,
    productId: number,
    variationId: number | null,
): Promise<{ product: Product; variation: ProductVariation | null }> {
    const query = Product.query().where("id", productId).whereNull("deleted_at");
    const tenantId = maybeTenantId();
    if (tenantId !== null) query.where("tenant_id", String(tenantId));
    const product = await query.first();
    if (!product) rule(ctx, "product_not_found", "Product not found", "product_id");
    let variation: ProductVariation | null = null;
    if (variationId !== null) {
        variation = await ProductVariation.query()
            .where("id", variationId)
            .where("product_id", Number(product.id))
            .whereNull("deleted_at")
            .first();
        if (!variation) rule(ctx, "variation_not_found", "This variation does not belong to the product", "variation_id");
    }
    return { product, variation };
}

/** The price the deal must beat: the target's regular price (variation's own, else the product's). */
function regularOf(product: Product, variation: ProductVariation | null): number | null {
    const regular = resolvePrice(product, variation ?? undefined, DateTime.utc(), []).regularPrice;
    return regular === null || regular === undefined ? null : Number(regular);
}

/** The validated write payload (create or update). `undefined` = leave as is, `null` = clear. */
export interface DealWrite {
    product_id?: number;
    variation_id?: number | null;
    deal_price?: number;
    starts_at?: string;
    ends_at?: string;
    quantity_cap?: number | null;
    per_order_limit?: number | null;
    is_active?: boolean;
}

/** Another switched-on deal on the same product + variation whose window overlaps `[start, end)`. */
async function assertNoOverlap(ctx: HttpContext, deal: Deal, start: DateTime, end: DateTime): Promise<void> {
    if (!deal.isActive) return;
    const query = Deal.query()
        .where("product_id", Number(deal.productId))
        .where("is_active", true)
        .where("starts_at", "<", end.toISO()!)
        .where("ends_at", ">", start.toISO()!);
    if (deal.variationId === null) query.whereNull("variation_id");
    else query.where("variation_id", Number(deal.variationId));
    if (deal.$isPersisted) query.whereNot("id", Number(deal.id));
    const tenantId = maybeTenantId();
    if (tenantId !== null) query.where("tenant_id", String(tenantId));
    if (await query.first()) rule(ctx, "overlap", "This product already has a deal in that window", "starts_at");
}

/**
 * Validates `payload` against the shop's data and applies it to `deal` (new or loaded). Returns
 * whether anything changed — a PATCH that repeats the stored values writes nothing, so the caller
 * skips the audit row and the cache invalidation (settle-then-persist on the active switch).
 */
export async function applyDealWrite(ctx: HttpContext, deal: Deal, payload: DealWrite): Promise<boolean> {
    const isNew = !deal.$isPersisted;
    let product: Product;
    let variation: ProductVariation | null;
    if (isNew) {
        ({ product, variation } = await loadTarget(ctx, payload.product_id!, payload.variation_id ?? null));
        deal.productId = product.id;
        deal.variationId = variation === null ? null : variation.id;
        deal.quantitySold = 0;
        deal.isActive = payload.is_active ?? true;
        const positions = Deal.query().max("position as max");
        const tenantId = maybeTenantId();
        if (tenantId !== null) positions.where("tenant_id", String(tenantId));
        const last = await positions.first();
        deal.position = Number((last as unknown as { $extras: { max: number | null } } | null)?.$extras.max ?? -1) + 1;
    } else {
        ({ product, variation } = await loadTarget(
            ctx,
            Number(deal.productId),
            deal.variationId === null ? null : Number(deal.variationId),
        ));
    }

    const nextPrice = payload.deal_price ?? (isNew ? undefined : Number(deal.dealPrice));
    if (nextPrice === undefined) rule(ctx, "price_required", "Enter a deal price", "deal_price");
    const regular = regularOf(product, variation);
    if (regular === null) rule(ctx, "no_regular_price", "The product has no regular price", "deal_price");
    if (nextPrice >= regular) {
        rule(ctx, "price_not_below_regular", "The deal price must be below the regular price", "deal_price", { regular });
    }
    if (ctx.mcp && (isNew || Number(deal.dealPrice) !== nextPrice)) {
        /** A deal is a discount for the AI budgets (`docs/mcp.md` §7.4): percent off and Rial off. */
        await BudgetService.checkDiscount(ctx.mcp, dealDiscountChange(Number(regular), nextPrice));
    }

    const start = payload.starts_at === undefined ? deal.startsAt : parseInstant(ctx, payload.starts_at, "starts_at");
    const end = payload.ends_at === undefined ? deal.endsAt : parseInstant(ctx, payload.ends_at, "ends_at");
    if (!start || !end) rule(ctx, "window_required", "Choose when the deal starts and ends", "starts_at");
    if (end.toMillis() <= start.toMillis()) rule(ctx, "invalid_window", "The end must be after the start", "ends_at");

    const cap = payload.quantity_cap === undefined ? (isNew ? null : deal.quantityCap) : payload.quantity_cap;
    if (cap !== null && cap < deal.quantitySold) {
        rule(ctx, "cap_below_sold", "The cap cannot be lower than what is already sold", "quantity_cap", {
            sold: deal.quantitySold,
        });
    }

    if (Number(deal.dealPrice ?? -1) !== nextPrice) deal.dealPrice = nextPrice;
    if (!deal.startsAt || deal.startsAt.toMillis() !== start.toMillis()) deal.startsAt = start;
    if (!deal.endsAt || deal.endsAt.toMillis() !== end.toMillis()) deal.endsAt = end;
    if (payload.quantity_cap !== undefined || isNew) deal.quantityCap = cap;
    if (payload.per_order_limit !== undefined || isNew) deal.perOrderLimit = payload.per_order_limit ?? null;
    if (payload.is_active !== undefined) deal.isActive = payload.is_active;

    /** Lucid compares bigint and number strictly — normalise so an echoed value is not "dirty". */
    if (!isNew && Number(deal.$original.dealPrice) === Number(deal.dealPrice)) deal.dealPrice = deal.$original.dealPrice;

    await assertNoOverlap(ctx, deal, start, end);

    if (ctx.mcp && (isNew || "dealPrice" in deal.$dirty || "isActive" in deal.$dirty)) {
        /**
         * The deal price is the target's selling price while it runs: a grant's new deal, new deal
         * price or switch flip is held to the price-drift budget (a window-only edit keeps the price a
         * person or an earlier checked write set).
         */
        await loadProductDeals(product);
        await BudgetService.checkPriceChange(
            ctx.mcp,
            dealPriceChange(product, variation, {
                id: isNew ? null : Number(deal.id),
                variationId: variation === null ? null : Number(variation.id),
                dealPriceRial: nextPrice,
                isActive: deal.isActive,
            }),
        );
    }

    const changed = isNew || deal.$isDirty;
    if (changed) await deal.save();
    return changed;
}

export interface BulkDealInput {
    product_ids: number[];
    pricing: { mode: "fixed" | "percent_off"; value: number };
    starts_at: string;
    ends_at: string;
    quantity_cap?: number | null;
    per_order_limit?: number | null;
    dry_run?: boolean;
}

export interface BulkDealRow {
    product_id: number;
    name: string | null;
    regular_price: number | null;
    deal_price: number | null;
    discount_percent: number;
    status: "created" | "preview" | "skipped";
    reason: string | null;
    deal_id: number | null;
}

/**
 * Adds one product-wide deal per product with a shared window and price rule. Each product is
 * computed and validated on its own; a product that cannot take the deal (no regular price, price
 * not below it, an overlapping deal) is reported as `skipped` with its rule code instead of failing
 * the batch. `dry_run` only computes.
 */
export async function bulkCreateDeals(ctx: HttpContext, input: BulkDealInput): Promise<BulkDealRow[]> {
    const start = parseInstant(ctx, input.starts_at, "starts_at");
    const end = parseInstant(ctx, input.ends_at, "ends_at");
    if (end.toMillis() <= start.toMillis()) rule(ctx, "invalid_window", "The end must be after the start", "ends_at");
    if (input.pricing.mode === "percent_off" && input.pricing.value >= 100) {
        rule(ctx, "invalid_percent", "The percentage must be between 1 and 99", "pricing.value");
    }

    const query = Product.query().whereIn("id", input.product_ids).whereNull("deleted_at").preload("translations");
    const tenantId = maybeTenantId();
    if (tenantId !== null) query.where("tenant_id", String(tenantId));
    const products = new Map((await query).map((p) => [Number(p.id), p]));

    const rows: BulkDealRow[] = [];
    for (const productId of input.product_ids) {
        const product = products.get(productId);
        const name =
            product?.translations.find((t) => t.locale === ctx.i18n.locale)?.name ?? product?.translations[0]?.name ?? null;
        const regular = product ? regularOf(product, null) : null;
        const price =
            regular === null
                ? null
                : input.pricing.mode === "fixed"
                  ? input.pricing.value
                  : percentOffPrice(regular, input.pricing.value);
        const base: BulkDealRow = {
            product_id: productId,
            name,
            regular_price: regular,
            deal_price: price,
            discount_percent:
                regular !== null && price !== null && price < regular ? Math.floor(((regular - price) * 100) / regular) : 0,
            status: input.dry_run ? "preview" : "created",
            reason: null,
            deal_id: null,
        };
        if (!product) {
            rows.push({ ...base, status: "skipped", reason: "deal.product_not_found" });
            continue;
        }
        if (regular === null || price === null || price >= regular) {
            rows.push({ ...base, status: "skipped", reason: "deal.price_not_below_regular" });
            continue;
        }
        const deal = new Deal();
        deal.productId = product.id;
        deal.variationId = null;
        deal.isActive = true;
        try {
            await assertNoOverlap(ctx, deal, start, end);
        } catch (error) {
            if (error instanceof BusinessRuleException) {
                rows.push({ ...base, status: "skipped", reason: "deal.overlap" });
                continue;
            }
            throw error;
        }
        if (input.dry_run) {
            rows.push(base);
            continue;
        }
        const created = new Deal();
        await applyDealWrite(ctx, created, {
            product_id: productId,
            variation_id: null,
            deal_price: price,
            starts_at: start.toISO()!,
            ends_at: end.toISO()!,
            quantity_cap: input.quantity_cap ?? null,
            per_order_limit: input.per_order_limit ?? null,
        });
        rows.push({ ...base, deal_id: Number(created.id) });
    }
    return rows;
}
