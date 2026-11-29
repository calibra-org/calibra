import app from "@adonisjs/core/services/app";
import hash from "@adonisjs/core/services/hash";
import { faker } from "@faker-js/faker";
import { faker as fakerEn } from "@faker-js/faker/locale/en";
import { faker as fakerFa } from "@faker-js/faker/locale/fa";
import { DateTime } from "luxon";
import { promises as fs } from "node:fs";

import { DevOnlySeeder } from "#database/seed_modules/dev/dev_only_seeder";
import { listCountiesForProvince } from "#services/iran_county_resolver";
import { ingestFile } from "#services/media_storage";
import SettingsService from "#services/settings_service";
import { slugify } from "#services/slug_service";
import { maybeTenantId } from "#services/tenant_context";
import { reserveNumberBlock } from "#services/tenant_numbering_service";
import { toMediaUploadConfig } from "#transformers/media_settings_transformer";

import { BULK_CATEGORY_TREE, type CategoryNode, type LeafProductSpec } from "./bulk_catalog_taxonomy.js";

const BATCH = 500;

/**
 * Email suffix that tags every user inserted by this seeder. Used as the idempotency marker on
 * subsequent runs and as the deletion scope for `--reset`. Demo seeders use `@calibra.dev`, so the
 * two datasets never collide.
 */
const BULK_EMAIL_DOMAIN = "@bulk.calibra.dev";

/**
 * SKU prefix that tags every product inserted by this seeder. Demo SKUs use uppercase 3-letter
 * codes (PHN-001, etc.) so the two datasets never collide.
 */
const BULK_SKU_PREFIX = "BULK-";

/**
 * Shared bcrypt-equivalent (scrypt) hash for the seeded users. Hashing is expensive (~30–100ms on
 * the dev container) so we do it once and reuse the string for every insert.
 */
const SHARED_PASSWORD = "Passw0rd1!";

/**
 * Optional knobs for callers. The `db:bulk-seed` ace command surfaces these as CLI flags. Leaving
 * `orders` / `reviews` unset triggers the realistic-ratio derivation in {@link BulkDatasetSeeder}
 * (orders ≈ 20% of customers ever buy, reviews ≈ 60% of completed orders); pass an explicit
 * number to override.
 */
export interface BulkSeederOptions {
    products?: number;
    users?: number;
    orders?: number;
    reviews?: number;
    reset?: boolean;
    /**
     * Ingest the on-disk seed images through the sharp variant pipeline and link them to products.
     * Defaults to `true`. Set `false` to skip image ingestion entirely (products get no images) —
     * used by the test-env demo seed where the sharp pass would dominate runtime.
     */
    images?: boolean;
    /**
     * Seed the bulk catalog scaffolding (BULK brands / tags / category tree) and products. Defaults
     * to `true`. `false` seeds only customers + orders (+ reviews) against an existing catalog —
     * `dev:demo-shop` uses it to give an imported shop realistic orders.
     */
    catalog?: boolean;
    /** SKU prefix of the products orders are placed against. Defaults to `BULK-`. */
    orderSkuPrefix?: string;
    /** Orders are spread over the last N days. Defaults to 18 months. */
    orderWindowDays?: number;
    /** Most line items per order (default 8). */
    orderMaxLines?: number;
    /** Most units per line item (default 4). */
    orderMaxQuantity?: number;
}

/**
 * Share of customers who place at least one order in the seeded window. Anchors `orders` to the
 * `users` count when the caller doesn't override `--orders` — picked to model a real merchant
 * where most signups never convert. Tweak together with {@link REVIEW_OF_ORDERS_RATIO} if the
 * dashboard charts need denser data.
 */
const ORDER_OF_CUSTOMERS_RATIO = 0.2;

/**
 * Share of orders that earn a product review. Real-world e-commerce sees 5–15%; we run higher so
 * the admin review-moderation page has enough rows to exercise filters and pagination.
 */
const REVIEW_OF_ORDERS_RATIO = 0.6;

/**
 * Realistic Iranian e-commerce dataset generator. Produces:
 *
 *   - `users` users (a fixed roster of 20 named admins from {@link FIXED_ADMINS}, all other rows
 *     get `role: customer`) tagged with `@bulk.calibra.dev`
 *   - one `customers` row per user, 1–3 addresses each, IR profile + valid `national_id`
 *     checksum on ~70% of customers
 *   - `products` products tagged with `BULK-` SKU prefix, ~80% simple / ~18% variable /
 *     ~2% grouped, status mix ~85% publish / ~10% draft / ~5% pending, ~30–40% on sale, 1–4
 *     images per product (picsum URLs keyed off the slug), `fa`+`en` translations, 1–3 category
 *     links and a ~50% brand link, one `inventory_items` row per simple product and per variation
 *   - `orders` orders distributed across the customers with realistic status, internally
 *     consistent totals (subtotal + shipping + tax − discount = grand_total), 1–8 line items
 *     each, spread across the last 18 months
 *   - `reviews` product reviews tied to completed orders so `verified` is meaningful
 *
 * Idempotent — re-running with no flags changes zero rows. Use `--reset` to wipe just the bulk
 * dataset (the demo seeders' `@calibra.dev` users and non-`BULK-` products are untouched).
 *
 * Default volumes target a mature merchant snapshot: **100,000 products / 500,000 users + 20
 * admins / 100,000 orders / 60,000 reviews**. Orders and reviews derive from the resolved
 * customer count via {@link ORDER_OF_CUSTOMERS_RATIO} and {@link REVIEW_OF_ORDERS_RATIO} when
 * the caller doesn't supply `--orders` / `--reviews`, so shrinking `--users` automatically
 * shrinks the downstream volumes proportionally. A fresh full run takes roughly 10–15 minutes on
 * the dev docker-compose Postgres. Inserts go through `multiInsert` in batches of {@link BATCH}
 * rows.
 */
/**
 * Tehran-heavy Zipf-like weights for distributing addresses across Iran's provinces. Mirrors the
 * shape `dev/regional_demo_seeder` uses so the dashboard map's province colouring stays consistent
 * regardless of which seeder produced the underlying orders.
 */
const IRAN_PROVINCE_WEIGHTS: ReadonlyArray<{ code: string; weight: number }> = [
    { code: "IR-24", weight: 25 },
    { code: "IR-31", weight: 8 },
    { code: "IR-11", weight: 7 },
    { code: "IR-08", weight: 6 },
    { code: "IR-10", weight: 6 },
    { code: "IR-04", weight: 5 },
    { code: "IR-09", weight: 4 },
    { code: "IR-26", weight: 4 },
    { code: "IR-23", weight: 3 },
];

export default class BulkDatasetSeeder extends DevOnlySeeder {
    private options: BulkSeederOptions = {};

    /**
     * Tehran-heavy weighted pool of province `regions.id` values. Built once per run from
     * {@link IRAN_PROVINCE_WEIGHTS} so every IR address the seeder writes gets a `region_id` —
     * that's what the dashboard's regional map joins on to colour the provinces.
     */
    private iranProvincePool: number[] = [];

    /**
     * `province regions.id` → its real sajaddp counties (Persian names), from the **system** county
     * data (`listCountiesForProvince`, the same source the regional dashboard rolls up to). An IR
     * address's `city` is sampled from *its own province's* counties so `(region_id, city)` is
     * geographically consistent — without this the seed paired a random province with a random
     * city from a flat list, so e.g. a Tehran-province order showed up under "کرج / اردبیل / …".
     */
    private iranCountiesByProvinceId = new Map<number, string[]>();

    setOptions(options: BulkSeederOptions): this {
        this.options = { ...this.options, ...options };
        return this;
    }

    /**
     * Load Iran's province IDs (top-level `regions` rows under `country_code='IR'`) and assemble
     * the Tehran-heavy weighted pool the address inserts sample from. The remaining tail provinces
     * share ~32% of the weight evenly. Idempotent — re-running just rebuilds the array.
     */
    private async loadIranProvincePool(): Promise<void> {
        const provinces = (await this.client
            .from("regions")
            .select(["id", "code"])
            .where("country_code", "IR")
            .whereNull("parent_id")) as Array<{ id: number | string; code: string }>;
        if (provinces.length === 0) {
            this.iranProvincePool = [];
            return;
        }
        const byCode = new Map(provinces.map((p) => [p.code, Number(p.id)]));
        /** Map each province id to its real counties (system data) so addresses stay in-province. */
        this.iranCountiesByProvinceId = new Map(
            provinces.map((p) => [Number(p.id), listCountiesForProvince(p.code).map((c) => c.fa)]),
        );
        const pool: number[] = [];
        const explicit = new Set(IRAN_PROVINCE_WEIGHTS.map((w) => w.code));
        for (const w of IRAN_PROVINCE_WEIGHTS) {
            const id = byCode.get(w.code);
            if (id === undefined) continue;
            for (let i = 0; i < w.weight; i += 1) pool.push(id);
        }
        const tail = provinces.filter((p) => !explicit.has(p.code));
        const tailWeightEach = Math.max(1, Math.floor(32 / Math.max(1, tail.length)));
        for (const p of tail) {
            for (let i = 0; i < tailWeightEach; i += 1) pool.push(Number(p.id));
        }
        this.iranProvincePool = pool;
    }

    /** Sample one province `regions.id` from {@link iranProvincePool}, or `null` if the pool is empty. */
    private pickIranProvinceId(): number | null {
        if (this.iranProvincePool.length === 0) return null;
        return this.iranProvincePool[Math.floor(Math.random() * this.iranProvincePool.length)] ?? null;
    }

    /**
     * A geographically-consistent IR address locus: a weighted province `region_id` plus a `city`
     * that is a real county **of that province** (system data). The dashboard joins orders→province
     * on `region_id` and rolls `city` up to a county within it, so the pair must agree. Falls back to
     * faker's generic city only when the province has no county data (shouldn't happen for IR).
     */
    private pickIranAddress(): { regionId: number | null; city: string } {
        const regionId = this.pickIranProvinceId();
        if (regionId === null) return { regionId: null, city: faker.location.city() };
        const counties = this.iranCountiesByProvinceId.get(regionId) ?? [];
        const city = counties.length > 0 ? faker.helpers.arrayElement(counties) : faker.location.city();
        return { regionId, city };
    }

    /**
     * Resolves the raw option object into the four concrete row targets the seeder writes against.
     * Encapsulates the derivation rules so the run loop just sees four numbers.
     */
    private resolveTotals(): { products: number; users: number; orders: number; reviews: number } {
        const products = this.options.products ?? 1_000;
        const users = this.options.users ?? 5_000;
        const orders = this.options.orders ?? Math.floor(users * ORDER_OF_CUSTOMERS_RATIO);
        const reviews = this.options.reviews ?? Math.floor(orders * REVIEW_OF_ORDERS_RATIO);
        return { products, users, orders, reviews };
    }

    async run() {
        faker.seed(42);
        fakerFa.seed(42);
        fakerEn.seed(42);

        const totals = this.resolveTotals();

        if (this.options.reset) await this.reset();

        const now = DateTime.utc().toSQL();

        await this.loadIranProvincePool();

        const withCatalog = this.options.catalog !== false;
        const brandIds = withCatalog ? await this.ensureBulkBrands(now) : [];
        const tagIds = withCatalog ? await this.ensureBulkTags(now) : [];
        const leafCategories = withCatalog ? await this.ensureBulkCategoryTree(now) : [];
        if (withCatalog && leafCategories.length === 0) {
            console.warn("No bulk category leaves resolved — BULK_CATEGORY_TREE may be empty.");
            return;
        }
        if (withCatalog) console.log(`Resolved ${leafCategories.length} leaf categories from BULK_CATEGORY_TREE.`);

        /**
         * Idempotency check. Each section inserts only the delta between its current bulk count
         * and the target. A second run with the same targets produces zero new rows.
         */
        const existing = await this.countExistingBulk();
        console.log(
            `Current bulk dataset: users=${existing.users}, products=${existing.products}, orders=${existing.orders}, reviews=${existing.reviews}`,
        );

        const usersNeeded = Math.max(0, totals.users - existing.users);
        const productsNeeded = withCatalog ? Math.max(0, totals.products - existing.products) : 0;
        const ordersNeeded = Math.max(0, totals.orders - existing.orders);
        const earlyReviewsNeeded = Math.max(0, totals.reviews - existing.reviews);

        if (usersNeeded === 0 && productsNeeded === 0 && ordersNeeded === 0 && earlyReviewsNeeded === 0) {
            console.log("Bulk dataset already at or above target — nothing to insert. Pass --reset to start over.");
            return;
        }

        console.log(
            `Targets: users=${totals.users}, products=${totals.products}, orders=${totals.orders}, reviews=${totals.reviews}`,
        );

        const passwordHash = usersNeeded > 0 ? await hash.use("scrypt").make(SHARED_PASSWORD) : "";

        if (usersNeeded > 0) {
            console.time("[bulk-seed] users + customers");
            const customerInserted = await this.seedUsersAndCustomers(usersNeeded, passwordHash, now);
            console.timeEnd("[bulk-seed] users + customers");
            console.log(`Inserted ${customerInserted.users} users + ${customerInserted.customers} customers`);
        }

        if (productsNeeded > 0) {
            console.time("[bulk-seed] products + translations + images + inventory");
            const productInserted = await this.seedProducts(productsNeeded, leafCategories, brandIds, tagIds, now);
            console.timeEnd("[bulk-seed] products + translations + images + inventory");
            console.log(
                `Inserted ${productInserted.products} products (${productInserted.variations} variations) + ${productInserted.translations} translations + ${productInserted.images} images + ${productInserted.inventory} inventory rows + ${productInserted.tagLinks} tag links`,
            );
        }

        if (ordersNeeded > 0) {
            console.time("[bulk-seed] orders + line items + status history");
            const orderInserted = await this.seedOrders(ordersNeeded, now);
            console.timeEnd("[bulk-seed] orders + line items + status history");
            console.log(
                `Inserted ${orderInserted.orders} orders + ${orderInserted.lineItems} line items + ${orderInserted.history} history rows`,
            );
        }

        const reviewsNeeded = Math.max(0, totals.reviews - existing.reviews);
        if (reviewsNeeded > 0 && ordersNeeded > 0) {
            console.time("[bulk-seed] reviews");
            const reviewInserted = await this.seedReviews(reviewsNeeded, now);
            console.timeEnd("[bulk-seed] reviews");
            console.log(`Inserted ${reviewInserted} reviews`);
        }
    }

    /**
     * Active tenant id for the run, or `null` when invoked without a tenant context. Bulk counts,
     * idempotency deltas, and `--reset` are scoped by it so each tenant's dataset is independent —
     * otherwise the second tenant would see the first's bulk rows and skip seeding.
     */
    private get tenantId(): number | null {
        const id = maybeTenantId();
        return id === null ? null : Number(id);
    }

    private async countExistingBulk(): Promise<{ users: number; products: number; orders: number; reviews: number }> {
        const tid = this.tenantId;
        const usersQuery = this.client.from("users").where("email", "like", `%${BULK_EMAIL_DOMAIN}`);
        const productsQuery = this.client.from("products").where("sku", "like", `${BULK_SKU_PREFIX}%`);
        const ordersQuery = this.client
            .from("orders")
            .leftJoin("customers", "customers.id", "orders.customer_id")
            .leftJoin("users", "users.id", "customers.user_id")
            .where("users.email", "like", `%${BULK_EMAIL_DOMAIN}`);
        const reviewsQuery = this.client
            .from("product_reviews")
            .leftJoin("products", "products.id", "product_reviews.product_id")
            .where("products.sku", "like", `${BULK_SKU_PREFIX}%`);
        if (tid !== null) {
            usersQuery.where("users.tenant_id", tid);
            productsQuery.where("products.tenant_id", tid);
            ordersQuery.where("orders.tenant_id", tid);
            reviewsQuery.where("product_reviews.tenant_id", tid);
        }
        const usersRow = (await usersQuery.count("* as count").first()) as { count: string | number } | undefined;
        const productsRow = (await productsQuery.count("* as count").first()) as { count: string | number } | undefined;
        const ordersRow = (await ordersQuery.count("* as count").first()) as { count: string | number } | undefined;
        const reviewsRow = (await reviewsQuery.count("* as count").first()) as { count: string | number } | undefined;
        return {
            users: Number(usersRow?.count ?? 0),
            products: Number(productsRow?.count ?? 0),
            orders: Number(ordersRow?.count ?? 0),
            reviews: Number(reviewsRow?.count ?? 0),
        };
    }

    /**
     * Drops the bulk dataset in FK-safe order. Only rows tagged with the bulk markers are
     * affected — the demo seeders' rows are untouched.
     */
    private async reset(): Promise<void> {
        console.log("Resetting bulk dataset (rows tagged BULK-*  / @bulk.calibra.dev)…");
        const tid = this.tenantId;

        const bulkUsersQuery = this.client.from("users").select("id").where("email", "like", `%${BULK_EMAIL_DOMAIN}`);
        if (tid !== null) bulkUsersQuery.where("tenant_id", tid);
        const bulkUserIds = (await bulkUsersQuery).map((r: { id: number | string }) => Number(r.id));

        const bulkCustomerIds = (
            await this.client
                .from("customers")
                .select("id")
                .whereIn("user_id", bulkUserIds.length === 0 ? [-1] : bulkUserIds)
        ).map((r: { id: number | string }) => Number(r.id));

        const bulkOrderIds = (
            await this.client
                .from("orders")
                .select("id")
                .whereIn("customer_id", bulkCustomerIds.length === 0 ? [-1] : bulkCustomerIds)
        ).map((r: { id: number | string }) => Number(r.id));

        const bulkProductsQuery = this.client.from("products").select("id").where("sku", "like", `${BULK_SKU_PREFIX}%`);
        if (tid !== null) bulkProductsQuery.where("tenant_id", tid);
        const bulkProductIds = (await bulkProductsQuery).map((r: { id: number | string }) => Number(r.id));

        const ordersFilter = bulkOrderIds.length === 0 ? [-1] : bulkOrderIds;
        const productsFilter = bulkProductIds.length === 0 ? [-1] : bulkProductIds;
        const customersFilter = bulkCustomerIds.length === 0 ? [-1] : bulkCustomerIds;
        const usersFilter = bulkUserIds.length === 0 ? [-1] : bulkUserIds;

        await this.client
            .from("order_line_item_taxes")
            .whereIn("line_item_id", this.client.from("order_line_items").select("id").whereIn("order_id", ordersFilter))
            .delete();
        await this.client.from("order_line_items").whereIn("order_id", ordersFilter).delete();
        await this.client.from("order_tax_lines").whereIn("order_id", ordersFilter).delete();
        await this.client.from("order_shipping_lines").whereIn("order_id", ordersFilter).delete();
        await this.client.from("order_coupon_lines").whereIn("order_id", ordersFilter).delete();
        await this.client
            .from("order_refund_line_items")
            .whereIn("refund_id", this.client.from("order_refunds").select("id").whereIn("order_id", ordersFilter))
            .delete();
        await this.client.from("order_refunds").whereIn("order_id", ordersFilter).delete();
        await this.client.from("order_status_history").whereIn("order_id", ordersFilter).delete();
        await this.client.from("order_addresses").whereIn("order_id", ordersFilter).delete();
        await this.client.from("orders").whereIn("id", ordersFilter).delete();
        const couponsDelete = this.client.from("coupons").where("code", "like", "BULK_%");
        if (tid !== null) couponsDelete.where("tenant_id", tid);
        await couponsDelete.delete();

        await this.client.from("product_reviews").whereIn("product_id", productsFilter).delete();

        await this.client.from("inventory_items").whereIn("product_id", productsFilter).delete();
        await this.client.from("product_translations").whereIn("product_id", productsFilter).delete();
        await this.client.from("product_images").whereIn("product_id", productsFilter).delete();
        await this.client
            .from("product_variation_attributes")
            .whereIn("variation_id", this.client.from("product_variations").whereIn("product_id", productsFilter).select("id"))
            .delete();
        await this.client.from("product_variations").whereIn("product_id", productsFilter).delete();
        await this.client
            .from("product_attribute_link_terms")
            .whereIn("link_id", this.client.from("product_attribute_links").whereIn("product_id", productsFilter).select("id"))
            .delete();
        await this.client.from("product_attribute_links").whereIn("product_id", productsFilter).delete();
        await this.client.from("product_category_links").whereIn("product_id", productsFilter).delete();
        await this.client.from("product_brand_links").whereIn("product_id", productsFilter).delete();
        await this.client.from("product_tag_links").whereIn("product_id", productsFilter).delete();
        await this.client.from("products").whereIn("id", productsFilter).delete();

        await this.client.from("customer_addresses").whereIn("customer_id", customersFilter).delete();
        await this.client.from("customer_iran_profiles").whereIn("customer_id", customersFilter).delete();
        await this.client.from("customers").whereIn("id", customersFilter).delete();
        await this.client.from("users").whereIn("id", usersFilter).delete();

        /**
         * Bulk-owned categories live under `slug LIKE 'bk-%'`. Wipe the translations + rows so
         * the next run rebuilds the tree from BULK_CATEGORY_TREE cleanly; the 8 demo categories
         * shipped by 0002_catalog_demo_seeder don't match the prefix and stay untouched.
         */
        const bulkCategoryIds = (
            await this.client
                .from("product_category_translations")
                .select("category_id")
                .where("locale", "en")
                .where("slug", "like", "bk-%")
        ).map((r: { category_id: number | string }) => Number(r.category_id));
        if (bulkCategoryIds.length > 0) {
            await this.client.from("product_category_translations").whereIn("category_id", bulkCategoryIds).delete();
            await this.client.from("product_categories").whereIn("id", bulkCategoryIds).delete();
        }

        console.log(
            `Reset removed ${bulkOrderIds.length} orders, ${bulkProductIds.length} products, ${bulkCustomerIds.length} customers, ${bulkUserIds.length} users.`,
        );
    }

    /**
     * Brand roster owned by the bulk seeder. Each entry seeds one `product_brands` row + its
     * `(fa, en)` translations. Idempotent via `product_brand_translations`'s unique
     * Reads the global attribute taxonomy (Color · Size · Weight · Material · Capacity) seeded
     * by `dev/attributes_seeder`. Returns one axis per attribute with its term ids so variable
     * products can pin variations along them. Empty array when the taxonomy hasn't been seeded
     * — the variable-product flow is a no-op in that case, products fall back to plain rows.
     */
    private async loadAttributeAxes(): Promise<Array<{ attributeId: number; termIds: number[] }>> {
        const rows = await this.client
            .from("product_attributes as a")
            .leftJoin("product_attribute_terms as t", "t.attribute_id", "a.id")
            .whereIn("a.code", ["color", "size", "weight", "material", "capacity"])
            .select("a.id as attribute_id", "t.id as term_id")
            .orderBy("a.id")
            .orderBy("t.menu_order");
        const byAttribute = new Map<number, number[]>();
        for (const row of rows as Array<{ attribute_id: number | string; term_id: number | string | null }>) {
            const attributeId = Number(row.attribute_id);
            if (row.term_id === null || row.term_id === undefined) continue;
            const arr = byAttribute.get(attributeId) ?? [];
            arr.push(Number(row.term_id));
            byAttribute.set(attributeId, arr);
        }
        return Array.from(byAttribute.entries())
            .filter(([, termIds]) => termIds.length > 0)
            .map(([attributeId, termIds]) => ({ attributeId, termIds }));
    }

    /**
     * `(locale, slug)` constraint, so re-runs reuse the existing ids.
     */
    private async ensureBulkBrands(now: string): Promise<number[]> {
        const existingQuery = this.client
            .from("product_brand_translations")
            .select(["brand_id", "slug"])
            .where("locale", "en")
            .whereIn(
                "slug",
                BULK_BRANDS.map((b) => b.slugEn),
            );
        if (this.tenantId !== null) existingQuery.where("tenant_id", this.tenantId);
        const existing = await existingQuery;
        const slugToId = new Map<string, number>();
        for (const r of existing) slugToId.set(String(r.slug), Number(r.brand_id));

        const ids: number[] = [];
        for (let i = 0; i < BULK_BRANDS.length; i += 1) {
            const b = BULK_BRANDS[i]!;
            const existingId = slugToId.get(b.slugEn);
            if (existingId !== undefined) {
                ids.push(existingId);
                continue;
            }
            const [{ id: newId }] = await this.client
                .table("product_brands")
                .returning("id")
                .insert({ menu_order: i + 1, attributes: {}, created_at: now, updated_at: now });
            const brandId = Number(newId);
            ids.push(brandId);
            await this.client.table("product_brand_translations").insert([
                { brand_id: brandId, locale: "fa", name: b.fa, slug: b.slugFa, created_at: now, updated_at: now },
                { brand_id: brandId, locale: "en", name: b.en, slug: b.slugEn, created_at: now, updated_at: now },
            ]);
        }
        return ids;
    }

    /**
     * Walks {@link BULK_CATEGORY_TREE}, upserting categories and their `(fa, en)` translations
     * with parent links intact (every child references its parent's id). Returns the leaf-only
     * nodes (those with `products` specs) paired with their inserted `category_id`, so the
     * product generator can drop each product into the most-specific category.
     *
     * Idempotent — every category translation is keyed on `(locale, slug)` and re-runs reuse the
     * existing id without changing rows.
     */
    private async ensureBulkCategoryTree(now: string): Promise<Array<{ categoryId: number; spec: LeafProductSpec }>> {
        const existingTranslationsQuery = this.client
            .from("product_category_translations")
            .select(["category_id", "slug"])
            .where("locale", "en")
            .where("slug", "like", "bk-%");
        if (this.tenantId !== null) existingTranslationsQuery.where("tenant_id", this.tenantId);
        const existingTranslations = await existingTranslationsQuery;
        const slugToId = new Map<string, number>();
        for (const r of existingTranslations) slugToId.set(String(r.slug), Number(r.category_id));

        const leaves: Array<{ categoryId: number; spec: LeafProductSpec }> = [];
        let menuOrder = 0;

        const insertNode = async (node: CategoryNode, parentId: number | null): Promise<number> => {
            menuOrder += 1;
            const slugEn = slugify(node.slugBase, "en");
            const slugFa = slugify(`${node.slugBase}-fa`, "en");
            let categoryId = slugToId.get(slugEn);
            if (categoryId === undefined) {
                const [{ id: newId }] = await this.client.table("product_categories").returning("id").insert({
                    parent_id: parentId,
                    display: "default",
                    menu_order: menuOrder,
                    attributes: {},
                    created_at: now,
                    updated_at: now,
                });
                categoryId = Number(newId);
                slugToId.set(slugEn, categoryId);
                await this.client.table("product_category_translations").insert([
                    { category_id: categoryId, locale: "fa", name: node.fa, slug: slugFa, created_at: now, updated_at: now },
                    { category_id: categoryId, locale: "en", name: node.en, slug: slugEn, created_at: now, updated_at: now },
                ]);
            } else {
                /** Ensure parent_id stays correct if the tree shape changed between runs. */
                await this.client.from("product_categories").where("id", categoryId).update({
                    parent_id: parentId,
                    menu_order: menuOrder,
                    updated_at: now,
                });
            }
            if (node.products) leaves.push({ categoryId, spec: node.products });
            for (const child of node.children ?? []) await insertNode(child, categoryId);
            return categoryId;
        };

        for (const root of BULK_CATEGORY_TREE) await insertNode(root, null);
        return leaves;
    }

    /**
     * The base seeders don't ship product tags — the bulk seeder owns the tag taxonomy. Creates
     * the fixed {@link BULK_TAGS} list once and returns the ids; reused on subsequent runs via
     * the unique `(locale, slug)` constraint on `product_tag_translations`.
     */
    private async ensureBulkTags(now: string): Promise<number[]> {
        const existingTranslationsQuery = this.client
            .from("product_tag_translations")
            .select(["tag_id", "slug"])
            .where("locale", "en")
            .whereIn(
                "slug",
                BULK_TAGS.map((t) => t.slugEn),
            );
        if (this.tenantId !== null) existingTranslationsQuery.where("tenant_id", this.tenantId);
        const existingTranslations = await existingTranslationsQuery;
        const slugToId = new Map<string, number>();
        for (const r of existingTranslations) slugToId.set(String(r.slug), Number(r.tag_id));

        const ids: number[] = [];
        for (let i = 0; i < BULK_TAGS.length; i += 1) {
            const t = BULK_TAGS[i]!;
            const existingId = slugToId.get(t.slugEn);
            if (existingId !== undefined) {
                ids.push(existingId);
                continue;
            }
            const [{ id: newId }] = await this.client
                .table("product_tags")
                .returning("id")
                .insert({ menu_order: i + 1, attributes: {}, created_at: now, updated_at: now });
            const tagId = Number(newId);
            ids.push(tagId);
            await this.client.table("product_tag_translations").insert([
                { tag_id: tagId, locale: "fa", name: t.fa, slug: t.slugFa, created_at: now, updated_at: now },
                { tag_id: tagId, locale: "en", name: t.en, slug: t.slugEn, created_at: now, updated_at: now },
            ]);
        }
        return ids;
    }

    private async seedUsersAndCustomers(
        target: number,
        passwordHash: string,
        now: string,
    ): Promise<{ users: number; customers: number }> {
        const existingEmailsQuery = this.client.from("users").select("email").where("email", "like", `%${BULK_EMAIL_DOMAIN}`);
        if (this.tenantId !== null) existingEmailsQuery.where("tenant_id", this.tenantId);
        const existingEmails = new Set<string>(
            (await existingEmailsQuery).map((r: { email: string }) => String(r.email).toLowerCase()),
        );

        const userRows: Array<Record<string, unknown>> = [];
        for (let i = 0; i < target; i += 1) {
            userRows.push({
                email: uniqueBulkEmail(existingEmails, i),
                password_hash: passwordHash,
                role: "customer",
                locale: "fa",
                created_at: now,
                updated_at: now,
            });
        }
        if (userRows.length === 0) return { users: 0, customers: 0 };

        /**
         * Pre-pend the {@link FIXED_ADMINS} roster so a fresh `--reset` always lands the same 20
         * named operator logins regardless of `--users`. Already-present admin emails are skipped
         * so re-running with a larger `--users` flag doesn't duplicate them.
         */
        for (const admin of FIXED_ADMINS) {
            if (existingEmails.has(admin.email)) continue;
            if (userRows.some((r) => r.email === admin.email)) continue;
            userRows.unshift({
                email: admin.email,
                password_hash: passwordHash,
                role: "admin",
                locale: "fa",
                created_at: now,
                updated_at: now,
            });
        }

        const insertedUsers: Array<{ id: number; email: string }> = [];
        for (const chunk of chunked(userRows, BATCH)) {
            const rows = await this.client.table("users").returning(["id", "email"]).insert(chunk);
            for (const r of rows) insertedUsers.push({ id: Number(r.id), email: String(r.email) });
        }

        const fixedAdminByEmail = new Map(FIXED_ADMINS.map((a) => [a.email, a]));
        const customerRows = insertedUsers.map((u) => {
            const admin = fixedAdminByEmail.get(u.email);
            if (admin) {
                return {
                    user_id: u.id,
                    first_name: admin.firstName,
                    last_name: admin.lastName,
                    phone: randomIranianPhone(),
                    country_default: "IR",
                    is_paying_customer: false,
                    attributes: {},
                    created_at: now,
                    updated_at: now,
                };
            }
            const ir = faker.datatype.boolean({ probability: 0.7 });
            return {
                user_id: u.id,
                first_name: ir ? fakerFa.person.firstName() : fakerEn.person.firstName(),
                last_name: ir ? fakerFa.person.lastName() : fakerEn.person.lastName(),
                phone: ir ? randomIranianPhone() : faker.phone.number({ style: "international" }),
                country_default: ir ? "IR" : faker.helpers.arrayElement(["US", "DE", "TR", "AE"]),
                is_paying_customer: faker.datatype.boolean({ probability: 0.6 }),
                attributes: {},
                created_at: now,
                updated_at: now,
            };
        });

        const insertedCustomers: Array<{ id: number; user_id: number; country: string }> = [];
        for (const chunk of chunked(customerRows, BATCH)) {
            const rows = await this.client.table("customers").returning(["id", "user_id", "country_default"]).insert(chunk);
            for (const r of rows) {
                insertedCustomers.push({ id: Number(r.id), user_id: Number(r.user_id), country: String(r.country_default) });
            }
        }

        const iranProfiles: Array<Record<string, unknown>> = [];
        const addresses: Array<Record<string, unknown>> = [];
        for (const c of insertedCustomers) {
            if (c.country === "IR") {
                iranProfiles.push({
                    customer_id: c.id,
                    national_id: randomValidIranianNationalId(),
                    attributes: {},
                    created_at: now,
                    updated_at: now,
                });
            }
            const addressCount = faker.number.int({ min: 1, max: 3 });
            for (let i = 0; i < addressCount; i += 1) {
                const isIr = c.country === "IR";
                /** Province + a county of that province, so `(region_id, city)` agree (system data). */
                const irLoc = isIr ? this.pickIranAddress() : null;
                addresses.push({
                    customer_id: c.id,
                    kind: faker.helpers.arrayElement(["billing", "shipping", "both"]),
                    label: `address-${i + 1}`,
                    first_name: isIr ? fakerFa.person.firstName() : fakerEn.person.firstName(),
                    last_name: isIr ? fakerFa.person.lastName() : fakerEn.person.lastName(),
                    address_line_1: isIr ? randomIranianStreet() : faker.location.streetAddress(),
                    city: irLoc ? irLoc.city : faker.location.city(),
                    postcode: isIr ? randomIranianPostcode() : faker.location.zipCode(),
                    country: c.country,
                    region_id: irLoc ? irLoc.regionId : null,
                    phone: isIr ? randomIranianPhone() : faker.phone.number({ style: "international" }),
                    is_default: i === 0,
                    region_text: isIr ? null : faker.location.state(),
                    attributes: {},
                    created_at: now,
                    updated_at: now,
                });
            }
        }

        for (const chunk of chunked(iranProfiles, BATCH)) {
            await this.client.table("customer_iran_profiles").insert(chunk);
        }
        for (const chunk of chunked(addresses, BATCH)) {
            await this.client.table("customer_addresses").insert(chunk);
        }

        return { users: insertedUsers.length, customers: insertedCustomers.length };
    }

    private async seedProducts(
        target: number,
        leafCategories: Array<{ categoryId: number; spec: LeafProductSpec }>,
        brandIds: number[],
        tagIds: number[],
        now: string,
    ): Promise<{
        products: number;
        variations: number;
        translations: number;
        images: number;
        inventory: number;
        tagLinks: number;
    }> {
        const existingSkusQuery = this.client.from("products").select("sku").where("sku", "like", `${BULK_SKU_PREFIX}%`);
        if (this.tenantId !== null) existingSkusQuery.where("tenant_id", this.tenantId);
        const existingSkus = new Set<string>((await existingSkusQuery).map((r: { sku: string }) => String(r.sku)));
        const existingProductSlugsEn = new Set<string>(
            (await this.client.from("product_translations").select("slug").where("locale", "en")).map((r: { slug: string }) =>
                String(r.slug),
            ),
        );

        const productSpecs: Array<{
            sku: string;
            type: "simple" | "variable" | "grouped";
            status: "publish" | "draft" | "pending";
            regular_price: number;
            sale_price: number | null;
            sale_starts_at: Date | null;
            sale_ends_at: Date | null;
            featured: boolean;
            name_fa: string;
            name_en: string;
            slug_fa: string;
            slug_en: string;
            short_fa: string;
            short_en: string;
            description_fa: string;
            description_en: string;
            categoryIds: number[];
            brandId: number | null;
            tagIds: number[];
            variations: Array<{
                sku: string;
                regular_price: number;
                sale_price: number | null;
                pins: Array<{ attribute_id: number; term_id: number | null }>;
            }>;
            attributeLinks: Array<{ attribute_id: number; term_ids: number[]; used_for_variation: boolean }>;
        }> = [];

        /**
         * Load the global attribute taxonomy seeded by `dev/attributes_seeder`. Variable products
         * pick 1–2 of these and pin each variation to a unique combination of terms.
         */
        const attributeAxes = await this.loadAttributeAxes();

        for (let i = 0; i < target; i += 1) {
            const sku = uniqueBulkSku(existingSkus, i);

            /** Pick a random leaf category and pull the realistic product template from it. */
            const leaf = faker.helpers.arrayElement(leafCategories);
            const spec = leaf.spec;
            const brandLabel = String(faker.helpers.arrayElement(spec.brands));
            const modelLabel = String(faker.helpers.arrayElement(spec.models));
            const blurb = String(faker.helpers.arrayElement(spec.blurbs));

            const typeRoll = faker.number.float({ min: 0, max: 1 });
            const type: "simple" | "variable" | "grouped" = typeRoll < 0.8 ? "simple" : typeRoll < 0.98 ? "variable" : "grouped";

            const statusRoll = faker.number.float({ min: 0, max: 1 });
            const status: "publish" | "draft" | "pending" =
                statusRoll < 0.85 ? "publish" : statusRoll < 0.95 ? "draft" : "pending";

            const regular = faker.number.int({ min: spec.priceMin, max: spec.priceMax });
            const sale = faker.datatype.boolean({ probability: 0.35 })
                ? Math.floor(regular * faker.number.float({ min: 0.6, max: 0.92 }))
                : null;
            /**
             * On-sale products get an active scheduled window (started in the last 30 days, ends in
             * the next 30) so the list's "sale period" column renders a real range instead of "—".
             * Products that aren't on sale leave the window null — that empty cell is correct.
             */
            const saleStartsAt = sale === null ? null : faker.date.recent({ days: 30 });
            const saleEndsAt = sale === null ? null : faker.date.soon({ days: 30 });

            const nameFa = spec.namePatternFa.replace("{brand}", brandLabel).replace("{model}", modelLabel);
            const nameEn = spec.namePatternEn.replace("{brand}", brandLabel).replace("{model}", modelLabel);

            const slugFa = uniqueSlug(existingProductSlugsEn, slugify(`${nameFa}-${sku}`, "fa"));
            const slugEn = uniqueSlug(existingProductSlugsEn, slugify(`${nameEn}-${sku}`, "en"));

            /**
             * Every product gets at least one category (its leaf) and roughly one in three picks
             * up a sibling cross-category link so the bulk dataset exercises multi-category
             * products too.
             */
            const chosenCategoryIds = [leaf.categoryId];
            if (faker.datatype.boolean({ probability: 0.3 })) {
                const otherLeaf = faker.helpers.arrayElement(leafCategories);
                if (otherLeaf.categoryId !== leaf.categoryId) chosenCategoryIds.push(otherLeaf.categoryId);
            }

            /**
             * Every product gets a brand — operators on the admin list expect the brand column
             * to be populated. 50/50 left half the rows brandless which made the filter and
             * column look broken.
             */
            const brandChosen = brandIds.length > 0 ? faker.helpers.arrayElement(brandIds) : null;

            /**
             * Every product gets between 1 and 4 tags (was 0–3 with 30% chance of skipping
             * entirely — operators want the tag chips to actually appear in the list).
             */
            const chosenTagIds =
                tagIds.length > 0
                    ? faker.helpers.arrayElements(tagIds, faker.number.int({ min: 1, max: Math.min(4, tagIds.length) }))
                    : [];

            const variations: Array<{
                sku: string;
                regular_price: number;
                sale_price: number | null;
                pins: Array<{ attribute_id: number; term_id: number | null }>;
            }> = [];
            const attributeLinks: Array<{ attribute_id: number; term_ids: number[]; used_for_variation: boolean }> = [];
            if (type === "variable" && attributeAxes.length > 0) {
                /**
                 * Pick 1 or 2 attributes for this product. Two-axis products feel more realistic
                 * (e.g. Color × Size for apparel; Material × Capacity for housewares) but the
                 * majority stay single-axis so the variation grid doesn't explode.
                 */
                const axisCount = faker.number.float({ min: 0, max: 1 }) < 0.65 ? 1 : 2;
                const pickedAxes = faker.helpers.arrayElements(attributeAxes, axisCount);
                const pickedTermsPerAxis = pickedAxes.map((axis) => {
                    const take = Math.min(axis.termIds.length, faker.number.int({ min: 2, max: 4 }));
                    return {
                        attribute_id: axis.attributeId,
                        term_ids: faker.helpers.arrayElements(axis.termIds, take),
                    };
                });
                for (const link of pickedTermsPerAxis) {
                    attributeLinks.push({
                        attribute_id: link.attribute_id,
                        term_ids: link.term_ids,
                        used_for_variation: true,
                    });
                }

                /** Cartesian of the picked terms — one variation per combination, capped at 8. */
                let combos: Array<Array<{ attribute_id: number; term_id: number | null }>> = [[]];
                for (const link of pickedTermsPerAxis) {
                    const next: Array<Array<{ attribute_id: number; term_id: number | null }>> = [];
                    for (const partial of combos) {
                        for (const termId of link.term_ids) {
                            next.push([...partial, { attribute_id: link.attribute_id, term_id: termId }]);
                        }
                    }
                    combos = next;
                }
                if (combos.length > 8) combos = faker.helpers.arrayElements(combos, 8);

                for (let v = 0; v < combos.length; v += 1) {
                    const vPrice = Math.floor(regular * faker.number.float({ min: 0.9, max: 1.2 }));
                    variations.push({
                        sku: `${sku}-V${v + 1}`,
                        regular_price: vPrice,
                        sale_price: sale ? Math.floor(vPrice * 0.9) : null,
                        pins: combos[v]!,
                    });
                }
            }

            productSpecs.push({
                sku,
                type,
                status,
                regular_price: regular,
                sale_price: sale,
                sale_starts_at: saleStartsAt,
                sale_ends_at: saleEndsAt,
                featured: faker.datatype.boolean({ probability: 0.05 }),
                name_fa: nameFa,
                name_en: nameEn,
                slug_fa: slugFa,
                slug_en: slugEn,
                short_fa: blurb,
                short_en: blurb,
                description_fa: `${blurb}\n\n${fakerFa.lorem.paragraphs(2, "\n\n")}`,
                description_en: `${blurb}\n\n${fakerEn.lorem.paragraphs(2, "\n\n")}`,
                categoryIds: chosenCategoryIds,
                brandId: brandChosen,
                attributeLinks,
                tagIds: chosenTagIds,
                variations,
            });
        }

        const productRows = productSpecs.map((p) => ({
            type: p.type,
            sku: p.sku,
            status: p.status,
            catalog_visibility: "visible",
            featured: p.featured,
            virtual: false,
            downloadable: false,
            regular_price: p.regular_price,
            sale_price: p.sale_price,
            sale_starts_at: p.sale_starts_at,
            sale_ends_at: p.sale_ends_at,
            tax_status: "taxable",
            sold_individually: false,
            reviews_allowed: true,
            menu_order: 0,
            attributes: {},
            created_at: now,
            updated_at: now,
        }));

        const insertedProductIds: number[] = [];
        for (const chunk of chunked(productRows, BATCH)) {
            const rows = await this.client.table("products").returning("id").insert(chunk);
            for (const r of rows) insertedProductIds.push(Number(r.id));
        }

        let translationsCount = 0;
        let imagesCount = 0;
        let inventoryCount = 0;
        let variationsCount = 0;

        const translationRows: Array<Record<string, unknown>> = [];
        const imageMediaRows: Array<Record<string, unknown>> = [];
        const categoryLinkRows: Array<Record<string, unknown>> = [];
        const brandLinkRows: Array<Record<string, unknown>> = [];
        const tagLinkRows: Array<Record<string, unknown>> = [];
        const variationRows: Array<Record<string, unknown>> = [];
        const inventoryRows: Array<Record<string, unknown>> = [];
        const productImageLinks: Array<{ product_id: number; slug: string; image_count: number; alt: string }> = [];

        for (let i = 0; i < productSpecs.length; i += 1) {
            const spec = productSpecs[i]!;
            const productId = insertedProductIds[i]!;

            translationRows.push(
                {
                    product_id: productId,
                    locale: "fa",
                    name: spec.name_fa,
                    slug: spec.slug_fa,
                    description: spec.description_fa,
                    short_description: spec.short_fa,
                    created_at: now,
                    updated_at: now,
                },
                {
                    product_id: productId,
                    locale: "en",
                    name: spec.name_en,
                    slug: spec.slug_en,
                    description: spec.description_en,
                    short_description: spec.short_en,
                    created_at: now,
                    updated_at: now,
                },
            );

            for (const categoryId of spec.categoryIds) {
                categoryLinkRows.push({
                    product_id: productId,
                    category_id: categoryId,
                    created_at: now,
                    updated_at: now,
                });
            }
            if (spec.brandId !== null) {
                brandLinkRows.push({
                    product_id: productId,
                    brand_id: spec.brandId,
                    created_at: now,
                    updated_at: now,
                });
            }
            for (const tagId of spec.tagIds) {
                tagLinkRows.push({
                    product_id: productId,
                    tag_id: tagId,
                    created_at: now,
                    updated_at: now,
                });
            }

            const imageCount = faker.number.int({ min: 1, max: 4 });
            productImageLinks.push({ product_id: productId, slug: spec.slug_en, image_count: imageCount, alt: spec.name_en });

            if (spec.type === "simple" || spec.type === "grouped") {
                /**
                 * Realistic distribution: ~80% well-stocked (8–250), ~10% low-stock (1–7),
                 * ~10% out-of-stock (0). The previous min:0 / uniform distribution made the
                 * stock column look broken with way too many zeros.
                 */
                const stockBucket = faker.number.float({ min: 0, max: 1 });
                const stockQty =
                    stockBucket < 0.1
                        ? 0
                        : stockBucket < 0.2
                          ? faker.number.int({ min: 1, max: 7 })
                          : faker.number.int({ min: 8, max: 250 });
                const stockStatus = stockQty === 0 ? "outofstock" : "instock";
                inventoryRows.push({
                    product_id: productId,
                    variation_id: null,
                    location_id: null,
                    stock_quantity: stockQty,
                    manage_stock: true,
                    backorders: "no",
                    low_stock_threshold: 5,
                    stock_status: stockStatus,
                    created_at: now,
                    updated_at: now,
                });
            }

            if (spec.type === "variable") {
                for (const v of spec.variations) {
                    variationRows.push({
                        product_id: productId,
                        sku: v.sku,
                        regular_price: v.regular_price,
                        sale_price: v.sale_price,
                        virtual: false,
                        downloadable: false,
                        manage_stock_mode: "own",
                        menu_order: 0,
                        attributes: {},
                        created_at: now,
                        updated_at: now,
                    });
                }
            }
        }

        for (const chunk of chunked(translationRows, BATCH)) {
            await this.client.table("product_translations").insert(chunk);
            translationsCount += chunk.length;
        }
        for (const chunk of chunked(categoryLinkRows, BATCH)) {
            await this.client.table("product_category_links").insert(chunk);
        }
        for (const chunk of chunked(brandLinkRows, BATCH)) {
            await this.client.table("product_brand_links").insert(chunk);
        }
        for (const chunk of chunked(tagLinkRows, BATCH)) {
            await this.client.table("product_tag_links").insert(chunk);
        }

        const insertedVariationIdsByProduct = new Map<number, number[]>();
        if (variationRows.length > 0) {
            for (const chunk of chunked(variationRows, BATCH)) {
                const inserted = await this.client.table("product_variations").returning(["id", "product_id"]).insert(chunk);
                for (const r of inserted) {
                    const pid = Number(r.product_id);
                    const arr = insertedVariationIdsByProduct.get(pid) ?? [];
                    arr.push(Number(r.id));
                    insertedVariationIdsByProduct.set(pid, arr);
                }
            }
            variationsCount = variationRows.length;

            const variationInventoryRows: Array<Record<string, unknown>> = [];
            for (const [pid, variationIds] of insertedVariationIdsByProduct.entries()) {
                for (const vid of variationIds) {
                    /** Same realistic distribution as simple products — most variations are well-stocked. */
                    const stockBucket = faker.number.float({ min: 0, max: 1 });
                    const stockQty =
                        stockBucket < 0.1
                            ? 0
                            : stockBucket < 0.2
                              ? faker.number.int({ min: 1, max: 7 })
                              : faker.number.int({ min: 5, max: 80 });
                    variationInventoryRows.push({
                        product_id: pid,
                        variation_id: vid,
                        location_id: null,
                        stock_quantity: stockQty,
                        manage_stock: true,
                        backorders: "no",
                        low_stock_threshold: 5,
                        stock_status: stockQty === 0 ? "outofstock" : "instock",
                        created_at: now,
                        updated_at: now,
                    });
                }
            }
            for (const chunk of chunked(variationInventoryRows, BATCH)) {
                await this.client.table("inventory_items").insert(chunk);
            }
            inventoryCount += variationInventoryRows.length;

            /**
             * Write the attribute_links + link_terms + variation pins now that we have variation
             * ids. The order matches the productSpecs walk above: for every variable spec, the
             * insertedVariationIdsByProduct has its ids in the same order as `spec.variations`.
             */
            const attributeLinkRows: Array<Record<string, unknown>> = [];
            const attributeLinkInsertOrder: Array<{ productId: number; attributeId: number; termIds: number[] }> = [];
            const variationAttributeRows: Array<Record<string, unknown>> = [];
            const defaultVariationByProduct = new Map<number, number>();

            for (let i = 0; i < productSpecs.length; i += 1) {
                const spec = productSpecs[i]!;
                if (spec.type !== "variable") continue;
                const productId = insertedProductIds[i]!;
                const variationIds = insertedVariationIdsByProduct.get(productId) ?? [];
                if (variationIds.length === 0) continue;

                spec.attributeLinks.forEach((link, position) => {
                    attributeLinkRows.push({
                        product_id: productId,
                        attribute_id: link.attribute_id,
                        position,
                        visible: true,
                        used_for_variation: link.used_for_variation,
                        created_at: now,
                        updated_at: now,
                    });
                    attributeLinkInsertOrder.push({ productId, attributeId: link.attribute_id, termIds: link.term_ids });
                });

                for (let v = 0; v < spec.variations.length; v += 1) {
                    const variationId = variationIds[v];
                    if (variationId === undefined) continue;
                    for (const pin of spec.variations[v]!.pins) {
                        variationAttributeRows.push({
                            variation_id: variationId,
                            attribute_id: pin.attribute_id,
                            term_id: pin.term_id,
                            created_at: now,
                            updated_at: now,
                        });
                    }
                }

                defaultVariationByProduct.set(productId, variationIds[0]!);
            }

            if (attributeLinkRows.length > 0) {
                /**
                 * Returning ids row-by-row so the link_terms inserts can map back to the link's
                 * id. The link rows are ordered identically to `attributeLinkInsertOrder`, so we
                 * walk both lists in lockstep.
                 */
                const insertedLinkIds: number[] = [];
                for (const chunk of chunked(attributeLinkRows, BATCH)) {
                    const rows = await this.client.table("product_attribute_links").returning("id").insert(chunk);
                    for (const r of rows) insertedLinkIds.push(Number(r.id));
                }

                const linkTermRows: Array<Record<string, unknown>> = [];
                for (let i = 0; i < insertedLinkIds.length; i += 1) {
                    const linkId = insertedLinkIds[i]!;
                    const meta = attributeLinkInsertOrder[i]!;
                    for (const termId of meta.termIds) {
                        linkTermRows.push({
                            link_id: linkId,
                            term_id: termId,
                            created_at: now,
                            updated_at: now,
                        });
                    }
                }
                for (const chunk of chunked(linkTermRows, BATCH)) {
                    await this.client.table("product_attribute_link_terms").insert(chunk);
                }
            }

            for (const chunk of chunked(variationAttributeRows, BATCH)) {
                await this.client.table("product_variation_attributes").insert(chunk);
            }

            if (defaultVariationByProduct.size > 0) {
                for (const [productId, variationId] of defaultVariationByProduct.entries()) {
                    await this.client
                        .from("products")
                        .where("id", productId)
                        .update({ default_variation_id: variationId, updated_at: now });
                }
            }
        }

        for (const chunk of chunked(inventoryRows, BATCH)) {
            await this.client.table("inventory_items").insert(chunk);
        }
        inventoryCount += inventoryRows.length;

        /**
         * Ingest the committed seed images once (through the same sharp variant pipeline as real
         * uploads), then reuse the resulting pool across products. ~50 distinct local images give
         * plenty of visual variety while keeping the media library + bucket storage lean — and the
         * admin renders the generated thumbnail/medium/large variants out of the box.
         */
        const mediaPoolIds = this.options.images === false ? [] : await this.buildMediaPool(now);

        let mediaCursor = 0;
        for (const link of productImageLinks) {
            for (let n = 0; n < link.image_count; n += 1) {
                const mediaId = mediaPoolIds.length > 0 ? mediaPoolIds[mediaCursor % mediaPoolIds.length] : undefined;
                mediaCursor += 1;
                if (mediaId === undefined) break;
                imageMediaRows.push({
                    product_id: link.product_id,
                    media_id: mediaId,
                    position: n,
                    created_at: now,
                    updated_at: now,
                });
            }
        }
        for (const chunk of chunked(imageMediaRows, BATCH)) {
            await this.client.table("product_images").insert(chunk);
            imagesCount += chunk.length;
        }

        return {
            products: insertedProductIds.length,
            variations: variationsCount,
            translations: translationsCount,
            images: imagesCount,
            inventory: inventoryCount,
            tagLinks: tagLinkRows.length,
        };
    }

    /**
     * Ingest every committed seed image (`database/seed_assets/products`) through the media pipeline
     * once — compressing it to WebP and uploading it to the media bucket, generating
     * thumbnail/medium/large variants with sharp, recording real dimensions — and insert one media
     * row per image. Returns the inserted
     * media ids so products can be linked round-robin. Rows are byte-for-byte what a real operator
     * upload produces, so the admin renders optimized variants without any seed-specific code path.
     */
    private async buildMediaPool(now: string | null): Promise<number[]> {
        const dir = app.makePath("database/seed_assets/products");
        let files: string[] = [];
        try {
            files = (await fs.readdir(dir)).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
        } catch {
            console.warn(`Seed image dir missing (${dir}); products will have no images.`);
            return [];
        }

        const { variants } = toMediaUploadConfig(await new SettingsService().all("media"));

        const rows: Array<Record<string, unknown>> = [];
        for (const [idx, file] of files.entries()) {
            const saved = await ingestFile(app.makePath("database/seed_assets/products", file), {
                variants,
                filename: file,
            });
            rows.push({
                kind: "image",
                url: saved.url,
                mime: saved.mime ?? "image/jpeg",
                size_bytes: saved.sizeBytes,
                width: saved.width,
                height: saved.height,
                alt: `Calibra mock ${idx + 1}`,
                title: file,
                filename: file,
                attributes: { variants: saved.variants },
                created_at: now,
                updated_at: now,
            });
        }

        const ids: number[] = [];
        for (const chunk of chunked(rows, BATCH)) {
            const inserted = await this.client.table("media").returning("id").insert(chunk);
            for (const r of inserted) ids.push(Number(r.id));
        }
        return ids;
    }

    private async seedOrders(target: number, now: string): Promise<{ orders: number; lineItems: number; history: number }> {
        const bulkCustomersQuery = this.client
            .from("customers")
            .select(["customers.id as id", "customers.user_id as user_id", "users.email as email"])
            .leftJoin("users", "users.id", "customers.user_id")
            .where("users.email", "like", `%${BULK_EMAIL_DOMAIN}`);
        if (this.tenantId !== null) bulkCustomersQuery.where("customers.tenant_id", this.tenantId);
        const bulkCustomers = await bulkCustomersQuery;

        if (bulkCustomers.length === 0) {
            console.warn("No bulk customers found; skipping orders.");
            return { orders: 0, lineItems: 0, history: 0 };
        }

        const productPoolQuery = this.client
            .from("products")
            .select(["id", "sku", "regular_price"])
            .where("sku", "like", `${this.options.orderSkuPrefix ?? BULK_SKU_PREFIX}%`)
            .where("status", "publish")
            .whereNotNull("regular_price")
            .whereNull("deleted_at")
            .limit(2_000);
        if (this.tenantId !== null) productPoolQuery.where("tenant_id", this.tenantId);
        const productPool = await productPoolQuery;

        if (productPool.length === 0) {
            console.warn("No bulk products with status=publish; skipping orders.");
            return { orders: 0, lineItems: 0, history: 0 };
        }

        /**
         * Reserve a contiguous per-tenant order-number block from `tenant_number_counters` (the old
         * global `order_number_seq` is gone). Advancing the counter here keeps later real orders —
         * which call `nextNumber("order")` — from colliding with the seeded numbers.
         */
        const orderNumberBase = await reserveNumberBlock("order", target);

        const nameTranslations: Map<number, string> = new Map();
        for (const chunk of chunked(productPool, 500)) {
            const ids = chunk.map((p: { id: number | string }) => Number(p.id));
            const rows = await this.client
                .from("product_translations")
                .select(["product_id", "name"])
                .whereIn("product_id", ids)
                .where("locale", "fa");
            for (const r of rows) nameTranslations.set(Number(r.product_id), String(r.name));
        }

        const startWindow =
            this.options.orderWindowDays === undefined
                ? DateTime.utc().minus({ months: 18 })
                : DateTime.utc().minus({ days: this.options.orderWindowDays });
        const endWindow = DateTime.utc();

        const orderRows: Array<Record<string, unknown>> = [];
        const orderLineSpecs: Array<{
            orderIndex: number;
            productId: number;
            sku: string;
            name: string;
            quantity: number;
            price: number;
            subtotal: number;
            total: number;
        }> = [];
        const orderAddressSpecs: Array<{ orderIndex: number; kind: "billing" | "shipping"; row: Record<string, unknown> }> = [];

        const statuses: Array<{ s: string; p: number }> = [
            { s: "completed", p: 0.6 },
            { s: "processing", p: 0.2 },
            { s: "pending", p: 0.08 },
            { s: "on_hold", p: 0.05 },
            { s: "cancelled", p: 0.05 },
            { s: "refunded", p: 0.02 },
        ];

        for (let i = 0; i < target; i += 1) {
            const customer = faker.helpers.arrayElement(bulkCustomers) as { id: number; user_id: number; email: string };
            const status = weightedPick(statuses);
            const createdAt = faker.date.between({
                from: startWindow.toJSDate(),
                to: endWindow.toJSDate(),
            });
            const createdIso = createdAt.toISOString();
            const isCompleted = status === "completed" || status === "refunded";
            const isPaid = isCompleted || status === "processing";

            const lineCount = faker.number.int({ min: 1, max: this.options.orderMaxLines ?? 8 });
            let itemsTotal = 0;
            const lineSpecs: typeof orderLineSpecs = [];
            for (let li = 0; li < lineCount; li += 1) {
                const product = faker.helpers.arrayElement(productPool) as { id: number; sku: string; regular_price: number };
                const qty = faker.number.int({ min: 1, max: this.options.orderMaxQuantity ?? 4 });
                const price = Number(product.regular_price);
                const subtotal = price * qty;
                itemsTotal += subtotal;
                lineSpecs.push({
                    orderIndex: i,
                    productId: Number(product.id),
                    sku: String(product.sku),
                    name: nameTranslations.get(Number(product.id)) ?? `Product ${product.id}`,
                    quantity: qty,
                    price,
                    subtotal,
                    total: subtotal,
                });
            }

            const shippingTotal = faker.helpers.arrayElement([0, 250_000, 500_000, 750_000]);
            const discountTotal =
                faker.datatype.boolean({ probability: 0.15 }) && itemsTotal > 1_000_000
                    ? Math.floor(itemsTotal * faker.number.float({ min: 0.05, max: 0.2 }))
                    : 0;
            const itemsTaxTotal = Math.floor((itemsTotal - discountTotal) * 0.09);
            const shippingTaxTotal = Math.floor(shippingTotal * 0.09);
            const taxTotal = itemsTaxTotal + shippingTaxTotal;
            const grandTotal = itemsTotal + shippingTotal + taxTotal - discountTotal;

            orderRows.push({
                customer_id: customer.id,
                order_number: orderNumberBase + i,
                /** `order_key` is globally unique (a public token, not tenant-scoped) and faker is
                 *  seeded deterministically per run, so the tenant id keeps two tenants' keys apart. */
                order_key: `wc_bulk_t${this.tenantId ?? 0}_${i}_${faker.string.alphanumeric({ length: 8 })}`,
                status,
                currency: "IRR",
                currency_display: "IRT",
                prices_include_tax: false,
                billing_email: customer.email,
                created_via: "checkout",
                items_total: itemsTotal,
                items_tax_total: itemsTaxTotal,
                shipping_total: shippingTotal,
                shipping_tax_total: shippingTaxTotal,
                fees_total: 0,
                fees_tax_total: 0,
                discount_total: discountTotal,
                discount_tax_total: 0,
                tax_total: taxTotal,
                grand_total: grandTotal,
                payment_method_code_snapshot: faker.helpers.arrayElement(["bank_transfer", "zarinpal", "cod"]),
                payment_method_title_snapshot: faker.helpers.arrayElement(["انتقال بانکی", "زرین‌پال", "پرداخت در محل"]),
                date_paid_at: isPaid ? createdIso : null,
                date_completed_at: isCompleted ? createdIso : null,
                attributes: { bulk_seed: true },
                created_at: createdIso,
                updated_at: createdIso,
            });

            for (const ls of lineSpecs) orderLineSpecs.push(ls);

            /** Province + a real county of it, so the regional drill-down lists in-province cities. */
            const shipTo = this.pickIranAddress();
            const billing = {
                kind: "billing" as const,
                first_name: fakerFa.person.firstName(),
                last_name: fakerFa.person.lastName(),
                address_line_1: randomIranianStreet(),
                city: shipTo.city,
                postcode: randomIranianPostcode(),
                country: "IR",
                region_id: shipTo.regionId,
                email: customer.email,
                phone: randomIranianPhone(),
                attributes: {},
                created_at: createdIso,
                updated_at: createdIso,
            };
            orderAddressSpecs.push({ orderIndex: i, kind: "billing", row: billing });
            orderAddressSpecs.push({
                orderIndex: i,
                kind: "shipping",
                row: { ...billing, kind: "shipping" as const },
            });
        }

        const insertedOrderIds: number[] = [];
        for (const chunk of chunked(orderRows, BATCH)) {
            const inserted = await this.client.table("orders").returning("id").insert(chunk);
            for (const r of inserted) insertedOrderIds.push(Number(r.id));
        }

        const lineRows = orderLineSpecs.map((ls) => ({
            order_id: insertedOrderIds[ls.orderIndex]!,
            product_id: ls.productId,
            variation_id: null,
            name_snapshot: ls.name,
            sku_snapshot: ls.sku,
            quantity: ls.quantity,
            price_snapshot: ls.price,
            subtotal: ls.subtotal,
            subtotal_tax: 0,
            total: ls.total,
            total_tax: 0,
            attributes_snapshot: {},
            created_at: now,
            updated_at: now,
        }));

        let lineCount = 0;
        for (const chunk of chunked(lineRows, BATCH)) {
            await this.client.table("order_line_items").insert(chunk);
            lineCount += chunk.length;
        }

        const addressRows = orderAddressSpecs.map((spec) => ({
            ...spec.row,
            order_id: insertedOrderIds[spec.orderIndex]!,
        }));
        for (const chunk of chunked(addressRows, BATCH)) {
            await this.client.table("order_addresses").insert(chunk);
        }

        const historyRows: Array<Record<string, unknown>> = [];
        for (let i = 0; i < insertedOrderIds.length; i += 1) {
            const orderId = insertedOrderIds[i]!;
            const order = orderRows[i]!;
            historyRows.push({
                order_id: orderId,
                from_status: null,
                to_status: "pending",
                occurred_at: order.created_at,
                reason: "Order created",
                created_at: order.created_at,
                updated_at: order.created_at,
            });
            if (order.status !== "pending") {
                historyRows.push({
                    order_id: orderId,
                    from_status: "pending",
                    to_status: order.status,
                    occurred_at: order.created_at,
                    reason: null,
                    created_at: order.created_at,
                    updated_at: order.created_at,
                });
            }
        }
        let historyCount = 0;
        for (const chunk of chunked(historyRows, BATCH)) {
            await this.client.table("order_status_history").insert(chunk);
            historyCount += chunk.length;
        }

        /**
         * Per-order tax / coupon / refund rows. The orders carry the right totals on the `orders`
         * row already, but the analytics report tables (Coupons, Taxes, Revenue's Returns column)
         * join through these line tables — without them, three reports show empty groups.
         */
        const taxRateRow = (await this.client.from("tax_rates").select(["id", "rate"]).first()) as
            | { id: number | string; rate: string | number }
            | null
            | undefined;
        const taxRateId = taxRateRow ? Number(taxRateRow.id) : null;

        const taxLineRows: Array<Record<string, unknown>> = [];
        for (let i = 0; i < insertedOrderIds.length; i += 1) {
            const order = orderRows[i]!;
            if ((order.tax_total as number) <= 0) continue;
            taxLineRows.push({
                order_id: insertedOrderIds[i]!,
                tax_rate_id_snapshot: taxRateId,
                rate_code_snapshot: "VAT-9",
                label_snapshot: "مالیات بر ارزش افزوده",
                rate_percent_snapshot: 9,
                compound_snapshot: false,
                tax_total: order.items_tax_total as number,
                shipping_tax_total: order.shipping_tax_total as number,
                created_at: order.created_at as string,
                updated_at: order.updated_at as string,
            });
        }
        for (const chunk of chunked(taxLineRows, BATCH)) {
            await this.client.table("order_tax_lines").insert(chunk);
        }

        const bulkCoupons = await this.ensureBulkCoupons(now);
        const couponLineRows: Array<Record<string, unknown>> = [];
        for (let i = 0; i < insertedOrderIds.length; i += 1) {
            const order = orderRows[i]!;
            if ((order.discount_total as number) <= 0 || bulkCoupons.length === 0) continue;
            const coupon = faker.helpers.arrayElement(bulkCoupons);
            couponLineRows.push({
                order_id: insertedOrderIds[i]!,
                coupon_id: coupon.id,
                code_snapshot: coupon.code,
                discount: order.discount_total as number,
                discount_tax: 0,
                created_at: order.created_at as string,
                updated_at: order.created_at as string,
            });
        }
        for (const chunk of chunked(couponLineRows, BATCH)) {
            await this.client.table("order_coupon_lines").insert(chunk);
        }

        const refundRows: Array<Record<string, unknown>> = [];
        for (let i = 0; i < insertedOrderIds.length; i += 1) {
            const order = orderRows[i]!;
            const status = order.status as string;
            const grandTotal = order.grand_total as number;
            const taxTotal = order.tax_total as number;
            const createdAt = order.created_at as string;
            let amountMinor = 0;
            let taxAmountMinor = 0;
            let reason: string | null = null;
            if (status === "refunded") {
                amountMinor = grandTotal;
                taxAmountMinor = taxTotal;
                reason = faker.helpers.arrayElement(["مرجوعی مشتری", "عدم تطابق محصول", "ایراد فنی"]);
            } else if ((status === "completed" || status === "processing") && faker.datatype.boolean({ probability: 0.03 })) {
                const fraction = faker.number.float({ min: 0.2, max: 0.5 });
                amountMinor = Math.max(1, Math.floor(grandTotal * fraction));
                taxAmountMinor = Math.floor(taxTotal * fraction);
                reason = "بازگشت جزئی";
            }
            if (amountMinor <= 0) continue;
            refundRows.push({
                order_id: insertedOrderIds[i]!,
                amount_minor: amountMinor,
                tax_amount_minor: taxAmountMinor,
                reason,
                restock_requested: false,
                gateway_refund_id: null,
                processed_at: createdAt,
                attributes: { bulk_seed: true },
                created_at: createdAt,
                updated_at: createdAt,
            });
        }
        /**
         * Assign per-tenant refund numbers from the tenant counter (the global `refund_number_seq`
         * is gone). Reserve the whole block in one shot, then number the rows contiguously.
         */
        const refundBase = await reserveNumberBlock("refund", refundRows.length);
        refundRows.forEach((row, idx) => {
            row.refund_number = refundBase + idx;
        });
        for (const chunk of chunked(refundRows, BATCH)) {
            await this.client.table("order_refunds").insert(chunk);
        }

        return { orders: insertedOrderIds.length, lineItems: lineCount, history: historyCount };
    }

    /**
     * Upsert a small pool of bulk-tagged coupons (BULK_*) so the seeded orders' coupon lines link
     * to real coupon rows — that's what makes the Coupons report's `Created` / `Expires` / `Type`
     * columns render instead of `—`. Idempotent on code: a second run inserts zero new rows.
     */
    private async ensureBulkCoupons(now: string): Promise<Array<{ id: number; code: string }>> {
        const specs: Array<{
            code: string;
            type: "percent" | "fixed_cart" | "fixed_product" | "free_shipping";
            amountMinor: number | null;
            amountPercent: string | null;
            freeShipping?: boolean;
        }> = [
            { code: "BULK_WELCOME10", type: "percent", amountMinor: null, amountPercent: "10.00" },
            { code: "BULK_SUMMER15", type: "percent", amountMinor: null, amountPercent: "15.00" },
            { code: "BULK_VIP20", type: "percent", amountMinor: null, amountPercent: "20.00" },
            { code: "BULK_FLASH25", type: "percent", amountMinor: null, amountPercent: "25.00" },
            { code: "BULK_NEW30", type: "percent", amountMinor: null, amountPercent: "30.00" },
            { code: "BULK_LOYAL12", type: "percent", amountMinor: null, amountPercent: "12.00" },
            { code: "BULK_CART200K", type: "fixed_cart", amountMinor: 2_000_000, amountPercent: null },
            { code: "BULK_CART500K", type: "fixed_cart", amountMinor: 5_000_000, amountPercent: null },
            { code: "BULK_CART1M", type: "fixed_cart", amountMinor: 10_000_000, amountPercent: null },
            { code: "BULK_CART2M", type: "fixed_cart", amountMinor: 20_000_000, amountPercent: null },
            { code: "BULK_HOLIDAY", type: "fixed_cart", amountMinor: 3_000_000, amountPercent: null },
            { code: "BULK_ITEM50K", type: "fixed_product", amountMinor: 500_000, amountPercent: null },
            { code: "BULK_ITEM100K", type: "fixed_product", amountMinor: 1_000_000, amountPercent: null },
            { code: "BULK_ITEM250K", type: "fixed_product", amountMinor: 2_500_000, amountPercent: null },
            { code: "BULK_SHIP", type: "free_shipping", amountMinor: null, amountPercent: null, freeShipping: true },
        ];
        const codes = specs.map((s) => s.code);
        const existingQuery = this.client.from("coupons").select(["id", "code"]).whereIn("code", codes);
        if (this.tenantId !== null) existingQuery.where("tenant_id", this.tenantId);
        const existing = (await existingQuery) as Array<{
            id: number | string;
            code: string;
        }>;
        const existingCodes = new Set(existing.map((r) => String(r.code).toUpperCase()));
        const toInsert = specs.filter((s) => !existingCodes.has(s.code.toUpperCase()));
        if (toInsert.length > 0) {
            const expires = DateTime.fromSQL(now).plus({ years: 2 }).toSQL();
            const rows = toInsert.map((s) => ({
                code: s.code,
                discount_type: s.type,
                amount_minor: s.amountMinor,
                amount_percent: s.amountPercent,
                starts_at: null,
                expires_at: expires,
                individual_use: false,
                exclude_sale_items: false,
                minimum_amount: null,
                maximum_amount: null,
                usage_limit_global: null,
                usage_limit_per_user: null,
                limit_usage_to_x_items: null,
                free_shipping: s.freeShipping ?? false,
                status: "active",
                attributes: { bulk_seed: true },
                created_at: now,
                updated_at: now,
            }));
            await this.client.table("coupons").insert(rows);
        }
        const allRowsQuery = this.client.from("coupons").select(["id", "code"]).whereIn("code", codes);
        if (this.tenantId !== null) allRowsQuery.where("tenant_id", this.tenantId);
        const allRows = (await allRowsQuery) as Array<{
            id: number | string;
            code: string;
        }>;
        return allRows.map((r) => ({ id: Number(r.id), code: String(r.code) }));
    }

    private async seedReviews(targetCount: number, now: string): Promise<number> {
        const completedOrdersQuery = this.client
            .from("orders")
            .select(["customers.id as customer_id", "order_line_items.product_id as product_id"])
            .leftJoin("customers", "customers.id", "orders.customer_id")
            .leftJoin("users", "users.id", "customers.user_id")
            .leftJoin("order_line_items", "order_line_items.order_id", "orders.id")
            .where("users.email", "like", `%${BULK_EMAIL_DOMAIN}`)
            .where("orders.status", "completed")
            .whereNotNull("order_line_items.product_id")
            .limit(8_000);
        if (this.tenantId !== null) completedOrdersQuery.where("orders.tenant_id", this.tenantId);
        const completedOrders = await completedOrdersQuery;

        if (completedOrders.length === 0) return 0;

        const target = Math.min(targetCount, completedOrders.length);
        const reviewRows: Array<Record<string, unknown>> = [];
        for (let i = 0; i < target; i += 1) {
            const row = faker.helpers.arrayElement(completedOrders) as { customer_id: number; product_id: number };
            const ratingRoll = faker.number.float({ min: 0, max: 1 });
            const rating = ratingRoll < 0.7 ? faker.number.int({ min: 4, max: 5 }) : faker.number.int({ min: 1, max: 3 });
            reviewRows.push({
                product_id: row.product_id,
                customer_id: row.customer_id,
                reviewer_name: fakerFa.person.fullName(),
                reviewer_email: faker.internet.email().toLowerCase(),
                rating,
                body: faker.helpers.arrayElement(PERSIAN_REVIEW_SAMPLES),
                status: "approved",
                verified: true,
                created_at: now,
                updated_at: now,
            });
        }

        let count = 0;
        for (const chunk of chunked(reviewRows, BATCH)) {
            await this.client.table("product_reviews").insert(chunk);
            count += chunk.length;
        }
        return count;
    }
}

/**
 * Split an array into fixed-size chunks. Stays as a generator so we never hold both the input and
 * the slices in memory at once.
 */
function* chunked<T>(items: T[], size: number): Iterable<T[]> {
    for (let i = 0; i < items.length; i += size) yield items.slice(i, i + size);
}

function uniqueBulkEmail(existing: Set<string>, index: number): string {
    const base = `bulk-${faker.string.alphanumeric({ length: 8, casing: "lower" })}-${index}`;
    let candidate = `${base}${BULK_EMAIL_DOMAIN}`;
    let suffix = 0;
    while (existing.has(candidate)) {
        suffix += 1;
        candidate = `${base}-${suffix}${BULK_EMAIL_DOMAIN}`;
    }
    existing.add(candidate);
    return candidate;
}

function uniqueBulkSku(existing: Set<string>, index: number): string {
    const hash = faker.string.alphanumeric({ length: 4, casing: "upper" });
    let candidate = `${BULK_SKU_PREFIX}${String(index + 1).padStart(6, "0")}-${hash}`;
    let suffix = 0;
    while (existing.has(candidate)) {
        suffix += 1;
        candidate = `${BULK_SKU_PREFIX}${String(index + 1).padStart(6, "0")}-${hash}${suffix}`;
    }
    existing.add(candidate);
    return candidate;
}

function uniqueSlug(existing: Set<string>, base: string): string {
    let candidate = base;
    let suffix = 0;
    while (existing.has(candidate)) {
        suffix += 1;
        candidate = `${base}-${suffix}`;
    }
    existing.add(candidate);
    return candidate;
}

function weightedPick(buckets: Array<{ s: string; p: number }>): string {
    const roll = faker.number.float({ min: 0, max: 1 });
    let acc = 0;
    for (const b of buckets) {
        acc += b.p;
        if (roll < acc) return b.s;
    }
    return buckets[buckets.length - 1]!.s;
}

/**
 * Iranian national ID — generates a 10-digit ID with a valid checksum. Mirrors the algorithm in
 * `NationalIdService.validate`.
 */
function randomValidIranianNationalId(): string {
    for (let attempt = 0; attempt < 50; attempt += 1) {
        const digits: number[] = [];
        for (let i = 0; i < 9; i += 1) digits.push(faker.number.int({ min: 0, max: 9 }));
        if (digits.every((d) => d === digits[0])) continue;
        const sum = digits.reduce((acc, d, i) => acc + d * (10 - i), 0);
        const remainder = sum % 11;
        const check = remainder < 2 ? remainder : 11 - remainder;
        digits.push(check);
        const id = digits.join("");
        if (!/^(\d)\1{9}$/.test(id)) return id;
    }
    return "1234567891";
}

function randomIranianPhone(): string {
    return `+989${faker.string.numeric({ length: 9 })}`;
}

function randomIranianPostcode(): string {
    return faker.string.numeric({ length: 10 });
}

function randomIranianStreet(): string {
    const street = faker.helpers.arrayElement(IRANIAN_STREETS);
    const plate = faker.number.int({ min: 1, max: 200 });
    return `${street}، پلاک ${plate}`;
}

const IRANIAN_STREETS = [
    "خیابان آزادی",
    "خیابان ولیعصر",
    "خیابان انقلاب",
    "خیابان فردوسی",
    "خیابان شریعتی",
    "خیابان جمهوری",
    "بلوار کشاورز",
    "خیابان سعدی",
    "بلوار میرداماد",
    "خیابان طالقانی",
    "خیابان مطهری",
    "بلوار کاوه",
];

const PERSIAN_REVIEW_SAMPLES = [
    "کیفیت محصول عالی بود و در سریع‌ترین زمان به دستم رسید.",
    "بسته‌بندی بسیار شیک و دقیق، بازم ازتون خرید می‌کنم.",
    "جنس کالا با تصویر سایت کاملا مطابقت داشت.",
    "قیمت نسبت به کیفیت منصفانه است، پیشنهاد می‌کنم.",
    "ارسال سریع بود اما بسته‌بندی می‌توانست بهتر باشد.",
    "خیلی راضی هستم، ممنون از فروشنده.",
    "محصول عالی، ارزش خرید را دارد.",
    "نسبت به قیمت قابل قبول است.",
    "از کیفیت دوخت/ساخت رضایت داشتم.",
    "تجربه خرید خوبی بود، تشکر می‌کنم.",
    "محصول دقیقا همانی بود که در سایت نمایش داده شده بود.",
    "خیلی خوب بود، فقط رنگ کمی متفاوت با تصویر سایت بود.",
    "بسیار سریع رسید، تشکر از تیم ارسال.",
    "کیفیت بسته‌بندی متوسط بود ولی کالا سالم رسید.",
    "ارزشش رو داره، حتما دوباره خرید می‌کنم.",
    "از سرویس پشتیبانی هم راضی بودم.",
];

/**
 * Fixed admin roster. Real ops teams have a named roster of admins, not a percentage of the
 * customer base. Each entry seeds one user with `role: admin` and the password is the shared
 * `Passw0rd1!`. Idempotent — already-present emails are skipped on subsequent runs.
 *
 * Exported so tests can assert against the canonical list without duplicating emails. If you add
 * or remove entries, the scale test in `tests/functional/catalog/admin_products_at_scale.spec.ts`
 * picks the change up automatically.
 */
export const FIXED_ADMINS: ReadonlyArray<{ email: string; firstName: string; lastName: string }> = [
    { email: "admin@bulk.calibra.dev", firstName: "مدیر", lastName: "ارشد" },
    { email: "ali.admin@bulk.calibra.dev", firstName: "علی", lastName: "صادقی" },
    { email: "sara.admin@bulk.calibra.dev", firstName: "سارا", lastName: "محمدی" },
    { email: "reza.admin@bulk.calibra.dev", firstName: "رضا", lastName: "کریمی" },
    { email: "maryam.admin@bulk.calibra.dev", firstName: "مریم", lastName: "احمدی" },
    { email: "hossein.admin@bulk.calibra.dev", firstName: "حسین", lastName: "جعفری" },
    { email: "fatemeh.admin@bulk.calibra.dev", firstName: "فاطمه", lastName: "حسینی" },
    { email: "mehdi.admin@bulk.calibra.dev", firstName: "مهدی", lastName: "رحیمی" },
    { email: "zahra.admin@bulk.calibra.dev", firstName: "زهرا", lastName: "موسوی" },
    { email: "amir.admin@bulk.calibra.dev", firstName: "امیر", lastName: "طاهری" },
    { email: "elahe.admin@bulk.calibra.dev", firstName: "الهه", lastName: "شریفی" },
    { email: "hamid.admin@bulk.calibra.dev", firstName: "حمید", lastName: "رضایی" },
    { email: "niloofar.admin@bulk.calibra.dev", firstName: "نیلوفر", lastName: "فرهادی" },
    { email: "saeed.admin@bulk.calibra.dev", firstName: "سعید", lastName: "کاظمی" },
    { email: "nazanin.admin@bulk.calibra.dev", firstName: "نازنین", lastName: "صفری" },
    { email: "pouya.admin@bulk.calibra.dev", firstName: "پویا", lastName: "نوری" },
    { email: "shirin.admin@bulk.calibra.dev", firstName: "شیرین", lastName: "داوودی" },
    { email: "bahram.admin@bulk.calibra.dev", firstName: "بهرام", lastName: "مهرابی" },
    { email: "yasaman.admin@bulk.calibra.dev", firstName: "یاسمن", lastName: "قاسمی" },
    { email: "arash.admin@bulk.calibra.dev", firstName: "آرش", lastName: "بهرامی" },
];

/**
 * Brand roster seeded by the bulk seeder. Mix of marquee internationals and Calibra's own house
 * brand so the storefront / admin pages have realistic-looking brand chips out of the box.
 */
const BULK_BRANDS: Array<{ fa: string; en: string; slugFa: string; slugEn: string }> = [
    { fa: "کلیربا", en: "Calibra", slugFa: "brand-calibra", slugEn: "brand-calibra" },
    { fa: "سامسونگ", en: "Samsung", slugFa: "brand-samsung", slugEn: "brand-samsung" },
    { fa: "اپل", en: "Apple", slugFa: "brand-apple", slugEn: "brand-apple" },
    { fa: "شیائومی", en: "Xiaomi", slugFa: "brand-xiaomi", slugEn: "brand-xiaomi" },
    { fa: "ال‌جی", en: "LG", slugFa: "brand-lg", slugEn: "brand-lg" },
    { fa: "آذرنوش", en: "Azarnoosh", slugFa: "brand-azarnoosh", slugEn: "brand-azarnoosh" },
    { fa: "پارسیان", en: "Parsian", slugFa: "brand-parsian", slugEn: "brand-parsian" },
];

/**
 * Tag taxonomy owned by the bulk seeder. Keyed by `(locale, slug)` for idempotent upserts.
 */
const BULK_TAGS: Array<{ fa: string; en: string; slugFa: string; slugEn: string }> = [
    { fa: "جدید", en: "New Arrival", slugFa: "tag-new-arrival", slugEn: "tag-new-arrival" },
    { fa: "پرفروش", en: "Bestseller", slugFa: "tag-bestseller", slugEn: "tag-bestseller" },
    { fa: "تخفیف ویژه", en: "Special Offer", slugFa: "tag-special-offer", slugEn: "tag-special-offer" },
    { fa: "محدود", en: "Limited Edition", slugFa: "tag-limited-edition", slugEn: "tag-limited-edition" },
    { fa: "اقتصادی", en: "Budget", slugFa: "tag-budget", slugEn: "tag-budget" },
    { fa: "لوکس", en: "Premium", slugFa: "tag-premium", slugEn: "tag-premium" },
    { fa: "هدیه", en: "Gift", slugFa: "tag-gift", slugEn: "tag-gift" },
    { fa: "ایرانی", en: "Made in Iran", slugFa: "tag-made-in-iran", slugEn: "tag-made-in-iran" },
    { fa: "وارداتی", en: "Imported", slugFa: "tag-imported", slugEn: "tag-imported" },
    { fa: "ارگانیک", en: "Organic", slugFa: "tag-organic", slugEn: "tag-organic" },
    { fa: "حرفه‌ای", en: "Professional", slugFa: "tag-professional", slugEn: "tag-professional" },
    { fa: "خانگی", en: "Home Use", slugFa: "tag-home-use", slugEn: "tag-home-use" },
];
