import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";

import type Customer from "#models/customer";
import Product from "#models/product";
import { preloadDeals } from "#services/merchandising/deal_rules";
import { loadSampleFlags } from "#services/samples/sample_flags";
import ProductTransformer from "#transformers/product_transformer";

/**
 * The signed-in shopper's `customers` row. Every OTP sign-in creates one, so a missing row is a
 * 404 `E_CUSTOMER_MISSING` (a shop owner, or a half-registered user), never a crash.
 */
export async function requireCustomer(ctx: HttpContext): Promise<Customer> {
    const user = ctx.auth.getUserOrFail();
    await user.load("customer");
    const customer = user.customer;
    if (!customer) {
        throw new Exception("Customer profile missing", { status: 404, code: "E_CUSTOMER_MISSING" });
    }
    return customer;
}

/** The signed-in shopper's customer row, or `null` for guests (optional-auth endpoints). */
export async function optionalCustomer(ctx: HttpContext): Promise<Customer | null> {
    await ctx.auth.check();
    const user = ctx.auth.user;
    if (!user) return null;
    await user.load("customer");
    return user.customer ?? null;
}

/** A published, non-deleted product by id, or `null`. */
export async function findShoppableProduct(productId: number): Promise<Product | null> {
    if (!Number.isFinite(productId) || productId <= 0) return null;
    return Product.query().where("id", productId).where("status", "publish").whereNull("deleted_at").first();
}

/**
 * Storefront product cards for a set of ids (published and not deleted only), keyed by id, with
 * the same preloads the catalog list uses so the payload matches the `Product` schema exactly.
 * Never cached: lists, recently viewed and alerts are per-shopper `/account/*` reads that must show
 * live price and stock. Live deals are preloaded: without them the transformer prices a curated deal
 * at its sale or regular price (the recommendation cards, recently viewed, wishlist and alert cards).
 */
export async function productCards(productIds: number[], locale: string): Promise<Map<number, Record<string, unknown>>> {
    const ids = [...new Set(productIds.filter((id) => Number.isFinite(id) && id > 0))];
    const result = new Map<number, Record<string, unknown>>();
    if (ids.length === 0) return result;
    const products = await Product.query()
        .whereIn("id", ids)
        .where("status", "publish")
        .whereNull("deleted_at")
        .preload("translations")
        .preload("images", (q) => q.preload("media"))
        .preload("inventoryItems")
        .preload("deals", preloadDeals);
    await loadSampleFlags("product", products);
    for (const product of products) {
        result.set(Number(product.id), new ProductTransformer(product, locale).toObject() as Record<string, unknown>);
    }
    return result;
}
