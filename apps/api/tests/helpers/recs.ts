import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";
import { createHash, randomUUID } from "node:crypto";

import Product from "#models/product";
import ProductTranslation from "#models/product_translation";
import { currentTrx, runWithTenant } from "#services/tenant_context";
import { ensureTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

/** A second shop for the recommendation specs' isolation checks (reserved id, like the test tenant). */
export const OTHER_TENANT_ID = 100_036;

/** Idempotently create the second shop (and the test tenant's currency + plan it needs). */
export async function ensureOtherTenant(): Promise<number> {
    await ensureTestTenant();
    const admin = db.connection("postgres_admin");
    const plan = await admin.from("plans").where("key", "starter").firstOrFail();
    const now = DateTime.utc().toSQL()!;
    await admin
        .table("tenants")
        .insert({
            id: OTHER_TENANT_ID,
            slug: "recs-other",
            name: "Other Shop",
            status: "active",
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "default",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .ignore();
    return OTHER_TENANT_ID;
}

/** Run `fn` inside `tenantId`'s context: a transaction with `app.current_tenant` set, like a request. */
export async function inTenant<T>(tenantId: number, fn: () => Promise<T>): Promise<T> {
    return db.transaction(async (trx) => {
        await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
        return runWithTenant(BigInt(tenantId), trx, fn);
    });
}

let seq = 0;

/** A published product of `tenantId` with fa + en translations (slugs given or generated). */
export async function createShopProduct(
    tenantId: number,
    options: {
        regularPrice: number;
        salePrice?: number | null;
        slug?: string;
        createdAt?: DateTime;
        name?: string;
        enName?: string;
        /** With a sale price: `false` keeps only the insert row (a product created already discounted). */
        honestHistory?: boolean;
    } = {
        regularPrice: 1_000_000,
    },
): Promise<number> {
    seq += 1;
    return inTenant(tenantId, async () => {
        const product = await Product.create({
            type: "simple",
            sku: `RECS-${tenantId}-${seq}-${Date.now()}`,
            status: "publish",
            catalogVisibility: "visible",
            featured: false,
            virtual: false,
            downloadable: false,
            regularPrice: options.regularPrice,
            salePrice: options.salePrice ?? null,
            taxStatus: "none",
            soldIndividually: false,
            reviewsAllowed: true,
            menuOrder: 0,
            attributes: {},
            ...(options.createdAt ? { createdAt: options.createdAt } : {}),
        });
        await ProductTranslation.createMany([
            {
                productId: product.id,
                locale: "fa",
                name: options.name ?? `کالا ${seq}`,
                slug: options.slug ?? `kala-${tenantId}-${seq}-${Date.now()}`,
                description: "",
                shortDescription: "",
                purchaseNote: null,
                externalButtonText: null,
            },
            {
                productId: product.id,
                locale: "en",
                name: options.enName ?? `Item ${seq}`,
                slug: `item-${tenantId}-${seq}-${Date.now()}`,
                description: "",
                shortDescription: "",
                purchaseNote: null,
                externalButtonText: null,
            },
        ]);
        /**
         * A product inserted already on sale has no honest reference (PR-10): give it 40 days at its
         * regular price first, as a real shop's sale product would have, unless the spec says otherwise.
         */
        if (options.salePrice != null && options.honestHistory !== false) {
            await currentTrx()
                .table("product_price_changes")
                .insert({
                    tenant_id: tenantId,
                    product_id: product.id,
                    changed_at: DateTime.utc().minus({ days: 40 }).toJSDate(),
                    regular_price: options.regularPrice,
                    effective_price: options.regularPrice,
                    cause: 1,
                });
        }
        return Number(product.id);
    });
}

let orderSeq = 0;

/**
 * Insert one order with its lines straight into the tables (admin connection, explicit tenant), the
 * way a real checkout leaves it. The buyer is the billing phone (a guest) unless `customerId` is set.
 */
export async function seedOrder(options: {
    tenantId?: number;
    lines: Array<{ productId: number; quantity?: number }>;
    status?: "draft" | "pending" | "on_hold" | "processing" | "completed" | "cancelled" | "refunded" | "failed";
    phone?: string;
    customerId?: number | null;
    staff?: boolean;
    createdAt?: Date;
    deleted?: boolean;
}): Promise<number> {
    orderSeq += 1;
    const admin = db.connection("postgres_admin");
    const tenantId = options.tenantId ?? TEST_TENANT_ID;
    const createdAt = options.createdAt ?? new Date();
    const [order] = (await admin
        .table("orders")
        .insert({
            tenant_id: tenantId,
            order_number: 7_000_000 + orderSeq * 10 + Math.floor(Math.random() * 10),
            order_key: randomUUID().replaceAll("-", ""),
            status: options.status ?? "processing",
            customer_id: options.customerId ?? null,
            placed_by_staff: options.staff ?? false,
            deleted_at: options.deleted ? createdAt : null,
            created_at: createdAt,
            updated_at: createdAt,
        })
        .returning("id")) as Array<{ id: string | number }>;
    const orderId = Number(order!.id);
    await admin.table("order_addresses").insert({
        tenant_id: tenantId,
        order_id: orderId,
        kind: "billing",
        first_name: "خریدار",
        last_name: "آزمایشی",
        address_line_1: "ولیعصر",
        city: "تهران",
        country: "IR",
        phone: options.phone ?? `0912${String(1_000_000 + orderSeq).slice(-7)}`,
    });
    await admin.table("order_line_items").insert(
        options.lines.map((line) => ({
            tenant_id: tenantId,
            order_id: orderId,
            product_id: line.productId,
            name_snapshot: "Item",
            quantity: line.quantity ?? 1,
        })),
    );
    return orderId;
}

/** Product views straight into the Audience tables: one session per view, each a distinct visitor. */
export async function seedProductViews(
    productId: number,
    count: number,
    options: { tenantId?: number; at?: Date; synthetic?: boolean } = {},
): Promise<void> {
    const admin = db.connection("postgres_admin");
    const tenantId = options.tenantId ?? TEST_TENANT_ID;
    const at = options.at ?? new Date();
    for (let i = 0; i < count; i += 1) {
        const [session] = (await admin
            .table("analytics_sessions")
            .insert({
                tenant_id: tenantId,
                visitor_hash: randomUUID(),
                started_at: at,
                last_seen_at: at,
                pageviews: 1,
                landing_path: "/product/x",
                device: "mobile",
                os: "android",
                browser: "chrome",
                source: "direct",
                is_new_visitor: true,
                synthetic: options.synthetic ?? false,
            })
            .returning("id")) as Array<{ id: string | number }>;
        await admin.table("analytics_events").insert({
            tenant_id: tenantId,
            session_id: Number(session!.id),
            occurred_at: at,
            path: "/product/x",
            product_id: productId,
        });
    }
}

/** Remove every row the recommendation specs write (both shops), children first. */
export async function clearRecsFixtures(): Promise<void> {
    const admin = db.connection("postgres_admin");
    const tenants = [TEST_TENANT_ID, OTHER_TENANT_ID];
    for (const table of [
        "rec_events",
        "rec_daily",
        "product_stats",
        "product_neighbors",
        "rec_settings",
        "rec_category_settings",
        "rec_shop_state",
        "search_terms_daily",
        "analytics_events",
        "analytics_sessions",
    ]) {
        await admin.from(table).whereIn("tenant_id", tenants).delete();
    }
    await admin.from("rec_rollout").delete();
    const orders = admin.from("orders").whereIn("tenant_id", tenants).where("order_number", ">=", 7_000_000).select("id");
    await admin.from("order_line_items").whereIn("order_id", orders).delete();
    await admin.from("order_addresses").whereIn("order_id", orders).delete();
    await admin.from("orders").whereIn("tenant_id", tenants).where("order_number", ">=", 7_000_000).delete();
    await admin.from("deals").whereIn("tenant_id", tenants).delete();
    await admin.from("product_price_changes").whereIn("tenant_id", tenants).delete();
    const products = admin.from("products").whereIn("tenant_id", tenants).where("sku", "like", "RECS-%").select("id");
    for (const table of ["product_category_links", "product_upsells", "product_cross_sells", "product_brand_links"]) {
        await admin.from(table).whereIn("product_id", products).delete();
    }
    const carts = admin.from("carts").whereIn("tenant_id", tenants).where("token", "like", "recs-%").select("id");
    await admin.from("cart_items").whereIn("cart_id", carts).delete();
    await admin.from("carts").whereIn("tenant_id", tenants).where("token", "like", "recs-%").delete();
    await admin.from("inventory_items").whereIn("product_id", products).delete();
    await admin.from("product_translations").whereIn("product_id", products).delete();
    await admin.from("products").whereIn("tenant_id", tenants).where("sku", "like", "RECS-%").delete();
    await admin
        .from("product_categories")
        .whereIn("tenant_id", tenants)
        .whereRaw("attributes @> ?::jsonb", [JSON.stringify({ recs_test: true })])
        .delete();
    await admin
        .from("product_brands")
        .whereIn("tenant_id", tenants)
        .whereRaw("attributes @> ?::jsonb", [JSON.stringify({ recs_test: true })])
        .delete();
}

/** A category of `tenantId` (marked for cleanup), optionally under a parent. */
export async function createCategory(tenantId: number, parentId: number | null = null): Promise<number> {
    const [row] = (await db
        .connection("postgres_admin")
        .table("product_categories")
        .insert({ tenant_id: tenantId, parent_id: parentId, attributes: JSON.stringify({ recs_test: true }) })
        .returning("id")) as Array<{ id: string | number }>;
    return Number(row!.id);
}

/** A brand of `tenantId` (marked for cleanup) linked to `productIds`. */
export async function createBrand(tenantId: number, productIds: number[]): Promise<number> {
    const admin = db.connection("postgres_admin");
    const [row] = (await admin
        .table("product_brands")
        .insert({ tenant_id: tenantId, attributes: JSON.stringify({ recs_test: true }) })
        .returning("id")) as Array<{ id: string | number }>;
    const brandId = Number(row!.id);
    await admin
        .table("product_brand_links")
        .insert(productIds.map((productId) => ({ tenant_id: tenantId, product_id: productId, brand_id: brandId })));
    return brandId;
}

/** Link products to a category. */
export async function linkCategory(tenantId: number, categoryId: number, productIds: number[]): Promise<void> {
    await db
        .connection("postgres_admin")
        .table("product_category_links")
        .insert(productIds.map((productId) => ({ tenant_id: tenantId, product_id: productId, category_id: categoryId })));
}

/** A stable uuid for a readable visitor label (`visitor_hash` is a uuid column). */
export function visitorUuid(label: string): string {
    const hex = createHash("md5").update(label).digest("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * One visit by `visitor` viewing `productIds` in order (one minute apart), straight into the Audience
 * tables. `viaRec` marks products whose view followed a recommendation click (a `rec_events` click row).
 */
export async function seedVisit(
    visitor: string,
    productIds: number[],
    options: { tenantId?: number; at?: Date; viaRec?: number[]; synthetic?: boolean } = {},
): Promise<number> {
    const admin = db.connection("postgres_admin");
    const tenantId = options.tenantId ?? TEST_TENANT_ID;
    const at = options.at ?? new Date(Date.now() - 86_400_000);
    const [session] = (await admin
        .table("analytics_sessions")
        .insert({
            tenant_id: tenantId,
            visitor_hash: visitorUuid(visitor),
            started_at: at,
            last_seen_at: at,
            pageviews: productIds.length,
            landing_path: "/product/x",
            device: "mobile",
            os: "android",
            browser: "chrome",
            source: "direct",
            is_new_visitor: true,
            synthetic: options.synthetic ?? false,
        })
        .returning("id")) as Array<{ id: string | number }>;
    const sessionId = Number(session!.id);
    await admin.table("analytics_events").insert(
        productIds.map((productId, index) => ({
            tenant_id: tenantId,
            session_id: sessionId,
            occurred_at: new Date(at.getTime() + index * 60_000),
            path: "/product/x",
            product_id: productId,
        })),
    );
    for (const productId of options.viaRec ?? []) {
        const index = productIds.indexOf(productId);
        await admin.table("rec_events").insert({
            tenant_id: tenantId,
            occurred_at: new Date(at.getTime() + index * 60_000 - 5_000),
            kind: 1,
            widget: 1,
            source: 1,
            variant: 1,
            product_id: productId,
            session_id: sessionId,
        });
    }
    return sessionId;
}

/** A cart (current or abandoned) holding `productIds`. */
export async function seedCart(
    owner: string,
    productIds: number[],
    options: { tenantId?: number; at?: Date } = {},
): Promise<void> {
    const admin = db.connection("postgres_admin");
    const tenantId = options.tenantId ?? TEST_TENANT_ID;
    const at = options.at ?? new Date(Date.now() - 86_400_000);
    const [cart] = (await admin
        .table("carts")
        .insert({
            tenant_id: tenantId,
            token: `recs-${owner}-`.padEnd(40, "x").slice(0, 40),
            last_activity_at: at,
            created_at: at,
        })
        .returning("id")) as Array<{ id: string | number }>;
    await admin.table("cart_items").insert(
        productIds.map((productId) => ({
            tenant_id: tenantId,
            cart_id: Number(cart!.id),
            product_id: productId,
            price_snapshot: 100_000,
            created_at: at,
        })),
    );
}
