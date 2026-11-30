import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { CartRuleException } from "#exceptions/domain_exceptions";
import type Cart from "#models/cart";
import CartItem from "#models/cart_item";
import CartSavedItem from "#models/cart_saved_item";
import Product from "#models/product";
import ProductVariation from "#models/product_variation";
import { availabilityFor } from "#services/cart_line_availability";
import { buildCartView, resolveCustomerContext } from "#services/cart_view_builder";
import { defaultValidationContext, rulesFor } from "#services/country_address_rules/index";
import { slotDateOf } from "#services/delivery_slots/cart_slot";
import { deliverySlotService } from "#services/delivery_slots/delivery_slot_service";
import { preloadDeals } from "#services/merchandising/deal_rules";
import { dealLimitViolation, loadDeals } from "#services/merchandising/deal_service";
import { resolvePrice } from "#services/price_resolver";
import { findEligibleRate } from "#services/shipping_rate_service";
import { currentTrx, withTenantTransaction } from "#services/tenant_context";
import CartTransformer from "#transformers/cart_transformer";
import DeliverySlotCalendarTransformer from "#transformers/delivery_slot_calendar_transformer";
import {
    addItemValidator,
    moveSavedToCartValidator,
    selectDeliverySlotValidator,
    selectShippingRateValidator,
    updateCustomerValidator,
    updateItemValidator,
} from "#validators/cart/cart_validator";

/** Most rows one cart's "next purchase" list may hold. */
export const SAVED_ITEMS_LIMIT = 100;

/**
 * Single resource controller for `/api/v1/cart/*`. Every action returns the same
 * `{data: cart-envelope}` shape — the {@link CartTransformer} owns the serialization and the
 * controller methods are thin orchestrators around the mutation + recomputation flow.
 *
 * The cart is materialized by `cart_middleware` on every request and reachable as `ctx.cart`. The
 * controller never has to load it again; the only DB writes touch `cart_items` and the cart's
 * derived address fields.
 */
export default class CartController {
    async show(ctx: HttpContext) {
        return this.respond(ctx);
    }

    /**
     * `POST /api/v1/cart/items`. Adds (or increments) a line. Two concurrent calls with the same
     * (product, variation) tuple cannot race: the partial UNIQUE index on cart_items keeps the
     * second INSERT from succeeding, and the wrapping transaction with `SELECT … FOR UPDATE` on the
     * cart row serializes the increment path. Net effect: one row, summed quantity.
     */
    async addItem(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(addItemValidator);
        const cart = ctx.cart;

        const { product, variation } = await this.loadProductAndVariation(payload.product_id, payload.variation_id ?? null);
        await this.assertInStock(product, variation);
        const requestedQuantity = product.soldIndividually ? Math.min(payload.quantity, 1) : payload.quantity;
        const priceSnapshot = this.resolveCurrentPrice(product, variation);

        await withTenantTransaction(async (trx) => {
            await trx.from("carts").where("id", Number(cart.id)).forUpdate().first();

            const existing = await CartItem.query({ client: trx })
                .where("cart_id", Number(cart.id))
                .where("product_id", Number(product.id))
                .where((q) => {
                    if (variation === null) q.whereNull("variation_id");
                    else q.where("variation_id", Number(variation.id));
                })
                .forUpdate()
                .first();

            if (existing) {
                const sum = existing.quantity + requestedQuantity;
                const next = product.soldIndividually ? Math.min(sum, 1) : sum;
                if (next > existing.quantity) {
                    this.assertDealLimit(ctx, product, variation, next);
                    await this.assertQuantityAvailable(product, variation, next);
                }
                existing.quantity = next;
                existing.useTransaction(trx);
                await existing.save();
                return;
            }

            this.assertDealLimit(ctx, product, variation, requestedQuantity);
            await this.assertQuantityAvailable(product, variation, requestedQuantity);
            await CartItem.create(
                {
                    cartId: cart.id,
                    productId: product.id,
                    variationId: variation === null ? null : variation.id,
                    quantity: requestedQuantity,
                    priceSnapshot,
                    attributesSnapshot: {},
                },
                { client: trx },
            );
        });

        return this.respond(ctx);
    }

    async updateItem(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(updateItemValidator);
        const line = await this.findOwnedLine(ctx.cart, ctx.params.line_id);

        if (payload.quantity === 0) {
            await line.delete();
            return this.respond(ctx);
        }

        const product = await Product.find(line.productId);
        if (!product) throw new CartRuleException("E_PRODUCT_MISSING", "Cart line references a missing product", 422);
        await loadDeals(product);
        const variation = line.variationId === null ? null : await ProductVariation.find(line.variationId);
        if (
            product.status !== "publish" ||
            product.deletedAt ||
            (line.variationId !== null && (!variation || variation.deletedAt))
        ) {
            throw new CartRuleException("E_PRODUCT_UNAVAILABLE", "Product not available", 422);
        }

        await this.assertInStock(product, variation);
        const next = product.soldIndividually ? Math.min(payload.quantity, 1) : payload.quantity;
        if (next > line.quantity) {
            this.assertDealLimit(ctx, product, variation, next);
            await this.assertQuantityAvailable(product, variation, next);
        }
        line.quantity = next;
        await line.save();

        return this.respond(ctx);
    }

    async removeItem(ctx: HttpContext) {
        const line = await this.findOwnedLine(ctx.cart, ctx.params.line_id);
        await line.delete();
        return this.respond(ctx);
    }

    /**
     * `POST /api/v1/cart/items/:line_id/save-for-later` — "بعدا می‌خرم": move a line to the cart's
     * "next purchase" list, keeping its product, variation, quantity and unit price. Saving the same
     * variant again sums the quantities. The list is capped at {@link SAVED_ITEMS_LIMIT} rows.
     */
    async saveForLater(ctx: HttpContext) {
        const cart = ctx.cart;
        const line = await this.findOwnedLine(cart, ctx.params.line_id);
        await withTenantTransaction(async (trx) => {
            await trx.from("carts").where("id", Number(cart.id)).forUpdate().first();
            const existing = await CartSavedItem.query({ client: trx })
                .where("cart_id", Number(cart.id))
                .where("product_id", Number(line.productId))
                .where((q) => {
                    if (line.variationId === null) q.whereNull("variation_id");
                    else q.where("variation_id", Number(line.variationId));
                })
                .forUpdate()
                .first();
            if (existing) {
                existing.useTransaction(trx);
                existing.quantity = existing.quantity + line.quantity;
                existing.priceSnapshot = line.priceSnapshot;
                await existing.save();
            } else {
                const countRow = await CartSavedItem.query({ client: trx })
                    .where("cart_id", Number(cart.id))
                    .count("* as total")
                    .first();
                if (Number(countRow?.$extras.total ?? 0) >= SAVED_ITEMS_LIMIT) {
                    throw new CartRuleException(
                        "E_SAVED_LIMIT",
                        `The next-purchase list holds at most ${SAVED_ITEMS_LIMIT} items`,
                        422,
                        {
                            limit: SAVED_ITEMS_LIMIT,
                        },
                    );
                }
                await CartSavedItem.create(
                    {
                        cartId: cart.id,
                        productId: line.productId,
                        variationId: line.variationId,
                        quantity: line.quantity,
                        priceSnapshot: line.priceSnapshot,
                        attributesSnapshot: line.attributesSnapshot ?? {},
                    },
                    { client: trx },
                );
            }
            line.useTransaction(trx);
            await line.delete();
        });
        return this.respond(ctx);
    }

    /**
     * `POST /api/v1/cart/saved/:saved_id/move-to-cart` — "انتقال به سبد": move a saved row back to
     * the cart, re-validated like an add-to-cart: an unpublished / deleted product is
     * `E_PRODUCT_UNAVAILABLE`, a sold-out one `E_OUT_OF_STOCK`, and more units than are left
     * `E_INSUFFICIENT_STOCK` with `available` (what may still be added on top of any units already in
     * the cart). The row then joins the cart at **today's** price (an existing line keeps its own
     * captured price, as with add-to-cart) and leaves the list. A refused move keeps the row saved.
     */
    async moveToCart(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(moveSavedToCartValidator);
        const cart = ctx.cart;
        const saved = await this.findOwnedSaved(cart, ctx.params.saved_id);
        const { product, variation } = await this.loadProductAndVariation(
            Number(saved.productId),
            saved.variationId === null ? null : Number(saved.variationId),
        );
        await this.assertInStock(product, variation);
        const priceSnapshot = this.resolveCurrentPrice(product, variation);
        const requested = product.soldIndividually ? 1 : (payload.quantity ?? saved.quantity);

        await withTenantTransaction(async (trx) => {
            await trx.from("carts").where("id", Number(cart.id)).forUpdate().first();
            const existing = await CartItem.query({ client: trx })
                .where("cart_id", Number(cart.id))
                .where("product_id", Number(product.id))
                .where((q) => {
                    if (variation === null) q.whereNull("variation_id");
                    else q.where("variation_id", Number(variation.id));
                })
                .forUpdate()
                .first();
            const already = existing?.quantity ?? 0;
            const next = product.soldIndividually ? Math.min(already + requested, 1) : already + requested;
            if (next > already) this.assertDealLimit(ctx, product, variation, next);
            const { maxQuantity } = await availabilityFor(product, variation);
            if (maxQuantity !== null && next > maxQuantity) {
                const available = Math.max(0, maxQuantity - already);
                throw new CartRuleException("E_INSUFFICIENT_STOCK", `Only ${maxQuantity} left in stock`, 422, { available });
            }
            if (existing) {
                existing.useTransaction(trx);
                existing.quantity = next;
                await existing.save();
            } else {
                await CartItem.create(
                    {
                        cartId: cart.id,
                        productId: product.id,
                        variationId: variation === null ? null : variation.id,
                        quantity: next,
                        priceSnapshot,
                        attributesSnapshot: saved.attributesSnapshot ?? {},
                    },
                    { client: trx },
                );
            }
            saved.useTransaction(trx);
            await saved.delete();
        });
        return this.respond(ctx);
    }

    /** `DELETE /api/v1/cart/saved/:saved_id` — drop a row from the "next purchase" list. */
    async removeSaved(ctx: HttpContext) {
        const saved = await this.findOwnedSaved(ctx.cart, ctx.params.saved_id);
        await saved.delete();
        return this.respond(ctx);
    }

    async clear(ctx: HttpContext) {
        await CartItem.query().where("cart_id", Number(ctx.cart.id)).delete();
        ctx.cart.shippingZoneMethodId = null;
        ctx.cart.deliverySlotDate = null;
        ctx.cart.deliverySlotWindowId = null;
        await ctx.cart.save();
        return this.respond(ctx);
    }

    /**
     * `POST /api/v1/cart/customer`. Updates the address fields the cart uses for tax + shipping
     * calc only — never touches `customer_addresses`. Country rules drive postcode validation +
     * region requirement (Pattern 2); unknown countries fall through to the permissive defaults.
     */
    async updateCustomer(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(updateCustomerValidator);
        const country = payload.country.toUpperCase();
        const rules = rulesFor(country);

        if (payload.postcode && rules.postcodePattern && !rules.postcodePattern.test(payload.postcode)) {
            throw this.validationError("postcode", "format", `postcode does not match ${country} format`);
        }

        if (rules.requiresRegion && !payload.region_id && !payload.region_text) {
            throw this.validationError("region_id", "required", `region required for ${country}`);
        }

        if (payload.region_id && rules.validateRegion) {
            const ok = await rules.validateRegion(payload.region_id, defaultValidationContext);
            if (!ok) {
                throw this.validationError("region_id", "country_mismatch", `region does not belong to ${country}`);
            }
        }

        const cart = ctx.cart;
        const previousAddressKey = this.addressKey(cart);
        cart.country = country;
        cart.regionId = payload.region_id ?? null;
        cart.postcode = payload.postcode ?? null;
        /** Switching address invalidates the previously-selected shipping rate (it may not be in the new zone). */
        if (previousAddressKey !== this.addressKey(cart)) {
            cart.shippingZoneMethodId = null;
            cart.deliverySlotDate = null;
            cart.deliverySlotWindowId = null;
        }
        await cart.save();

        return this.respond(ctx);
    }

    async selectShippingRate(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(selectShippingRateValidator);
        const cart = ctx.cart;
        if (!cart.country) {
            throw this.validationError("country", "required", "set the cart address before picking a shipping rate");
        }

        const itemsTotal = await this.computeItemsTotalGross(cart);
        const eligible = await findEligibleRate(
            {
                country: cart.country,
                regionId: cart.regionId === null ? null : Number(cart.regionId),
                postcode: cart.postcode,
            },
            payload.shipping_zone_method_id,
            itemsTotal,
        );
        if (!eligible) {
            throw this.validationError(
                "shipping_zone_method_id",
                "ineligible",
                "shipping method is not eligible for the cart's current address",
            );
        }

        /** A different rate may be a different method with a different calendar: the old pick goes. */
        if (cart.shippingZoneMethodId === null || Number(cart.shippingZoneMethodId) !== eligible.id) {
            cart.deliverySlotDate = null;
            cart.deliverySlotWindowId = null;
        }
        cart.shippingZoneMethodId = eligible.id;
        await cart.save();
        return this.respond(ctx);
    }

    /**
     * `GET /api/v1/cart/delivery-slots`. The bookable calendar of the cart's selected shipping
     * method — every day in the merchant's booking horizon with its windows, each marked available
     * or not with the reason (closed date, no delivery that weekday, cutoff passed, too soon, full).
     * `enabled: false` with no days when no rate is selected or the method has no time slots.
     */
    async deliverySlots(ctx: HttpContext) {
        const cart = ctx.cart;
        const rateId = cart.shippingZoneMethodId === null ? null : Number(cart.shippingZoneMethodId);
        const methodId = rateId === null ? null : await deliverySlotService.methodIdForRate(rateId);
        const slots = methodId === null ? null : await deliverySlotService.loadMethodSlots(methodId);
        const days = slots ? await deliverySlotService.calendar(slots) : [];
        return {
            data: new DeliverySlotCalendarTransformer({
                shippingZoneMethodId: rateId,
                enabled: slots !== null,
                days,
                selectedDate: slotDateOf(cart.deliverySlotDate),
                selectedWindowId: cart.deliverySlotWindowId === null ? null : Number(cart.deliverySlotWindowId),
            }).toObject(),
        };
    }

    /**
     * `POST /api/v1/cart/delivery-slot`. Store the shopper's pick after checking it is bookable right
     * now. Its surcharge is added to the cart's shipping total. Refusals carry a stable code:
     * `E_SHIPPING_RATE_REQUIRED`, `E_DELIVERY_SLOTS_DISABLED`, or `E_DELIVERY_SLOT_UNAVAILABLE` with
     * the `reason`.
     */
    async selectDeliverySlot(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(selectDeliverySlotValidator);
        const cart = ctx.cart;
        if (cart.shippingZoneMethodId === null) {
            throw new CartRuleException("E_SHIPPING_RATE_REQUIRED", "Pick a shipping method first", 422);
        }
        const methodId = await deliverySlotService.methodIdForRate(Number(cart.shippingZoneMethodId));
        const slots = methodId === null ? null : await deliverySlotService.loadMethodSlots(methodId);
        if (!slots) {
            throw new CartRuleException("E_DELIVERY_SLOTS_DISABLED", "This shipping method has no delivery times", 422);
        }
        const check = await deliverySlotService.check(slots, payload.date, payload.window_id);
        if (!check.ok) {
            throw new CartRuleException("E_DELIVERY_SLOT_UNAVAILABLE", "This delivery time is not available", 422, {
                reason: check.reason,
            });
        }
        cart.deliverySlotDate = DateTime.fromISO(payload.date);
        cart.deliverySlotWindowId = payload.window_id;
        await cart.save();
        return this.respond(ctx);
    }

    private async loadProductAndVariation(
        productId: number,
        variationId: number | null,
    ): Promise<{ product: Product; variation: ProductVariation | null }> {
        const product = await Product.query()
            .where("id", productId)
            .whereNull("deleted_at")
            .where("status", "publish")
            .preload("deals", preloadDeals)
            .first();
        if (!product) throw new CartRuleException("E_PRODUCT_UNAVAILABLE", "Product not available", 422);

        let variation: ProductVariation | null = null;
        if (variationId !== null) {
            variation = await ProductVariation.query()
                .where("id", variationId)
                .where("product_id", Number(product.id))
                .whereNull("deleted_at")
                .first();
            if (!variation) {
                throw new CartRuleException("E_VARIATION_MISMATCH", "Variation does not belong to product", 422);
            }
        } else if (product.type === "variable") {
            throw new CartRuleException("E_VARIATION_REQUIRED", "Variable products require a variation_id", 422);
        }

        return { product, variation };
    }

    private async assertInStock(product: Product, variation: ProductVariation | null): Promise<void> {
        const inventoryItem = await currentTrx()
            .from("inventory_items")
            .where("product_id", Number(product.id))
            .where((q) => {
                if (variation === null) q.whereNull("variation_id");
                else q.where("variation_id", Number(variation.id));
            })
            .first();
        /**
         * Absence of an `inventory_items` row means the product is unmanaged (e.g. virtual /
         * downloadable / on-demand). Adopt the Woo semantic: unmanaged → always in stock.
         */
        if (!inventoryItem) return;
        if (inventoryItem.stock_status === "outofstock") {
            throw new CartRuleException("E_OUT_OF_STOCK", "Product is out of stock", 422);
        }
    }

    /**
     * Refuse a line quantity above what the shop can sell right now (summed tracked stock with
     * backorders off, or one for sold-individually products). The 422 carries the number still
     * available so the storefront can offer "update to N" instead of a dead end.
     */
    private async assertQuantityAvailable(product: Product, variation: ProductVariation | null, quantity: number): Promise<void> {
        const { maxQuantity } = await availabilityFor(product, variation);
        if (maxQuantity !== null && quantity > maxQuantity) {
            throw new CartRuleException("E_INSUFFICIENT_STOCK", `Only ${maxQuantity} left in stock`, 422, {
                available: maxQuantity,
            });
        }
    }

    /**
     * While a deal prices the item, a line may hold at most its per-order limit (or the units left
     * under its cap). Refusals carry the limit so the storefront can offer "update to N".
     */
    private assertDealLimit(ctx: HttpContext, product: Product, variation: ProductVariation | null, quantity: number): void {
        const violation = dealLimitViolation(product, variation, quantity);
        if (!violation) return;
        const key = violation.code === "E_DEAL_ORDER_LIMIT" ? "order_limit" : "remaining";
        throw new CartRuleException(
            violation.code,
            ctx.i18n.t(
                `messages.errors.deals.${key}`,
                { limit: violation.limit },
                `At most ${violation.limit} per order at the deal price`,
            ),
            422,
            { limit: violation.limit, available: violation.limit },
        );
    }

    private resolveCurrentPrice(product: Product, variation: ProductVariation | null): number {
        const resolved = resolvePrice(product, variation);
        if (resolved.effectivePrice === null || resolved.effectivePrice === undefined) {
            throw new CartRuleException("E_PRODUCT_PRICELESS", "Product has no price configured", 422);
        }
        return Number(resolved.effectivePrice);
    }

    private async findOwnedLine(cart: Cart, idParam: unknown): Promise<CartItem> {
        const numericId = Number(idParam);
        if (!Number.isFinite(numericId)) {
            throw new CartRuleException("E_NOT_FOUND", "Cart line not found", 404);
        }
        const line = await CartItem.query().where("id", numericId).where("cart_id", Number(cart.id)).first();
        if (!line) {
            throw new CartRuleException("E_NOT_FOUND", "Cart line not found", 404);
        }
        return line;
    }

    private async findOwnedSaved(cart: Cart, idParam: unknown): Promise<CartSavedItem> {
        const numericId = Number(idParam);
        const row = Number.isFinite(numericId)
            ? await CartSavedItem.query().where("id", numericId).where("cart_id", Number(cart.id)).first()
            : null;
        if (!row) throw new CartRuleException("E_NOT_FOUND", "Saved item not found", 404);
        return row;
    }

    private addressKey(cart: Cart): string {
        return `${cart.country ?? ""}|${cart.regionId ?? ""}|${cart.postcode ?? ""}`;
    }

    private async computeItemsTotalGross(cart: Cart): Promise<number> {
        const rows = await currentTrx()
            .from("cart_items")
            .where("cart_id", Number(cart.id))
            .select(db.raw("COALESCE(SUM(price_snapshot * quantity), 0)::bigint as total"));
        const total = rows[0]?.total ?? 0;
        return typeof total === "bigint" ? Number(total) : Number(total);
    }

    /**
     * Assemble + serialize the full cart envelope. Called from every controller action so the
     * response shape is contract-stable: GET, POST, PATCH, DELETE all return the same body. The
     * envelope is reassembled rather than cached so totals always reflect the post-mutation state.
     */
    private async respond(ctx: HttpContext) {
        const customer = await resolveCustomerContext(ctx);
        const view = await buildCartView(ctx.cart, ctx.i18n.locale, customer);
        return { data: new CartTransformer(view).toObject() };
    }

    private validationError(field: string, rule: string, message: string): Exception {
        const error = new Exception(message, { status: 422, code: "E_VALIDATION_ERROR" });
        Object.defineProperty(error, "messages", {
            value: [{ field, rule, message }],
        });
        return error;
    }
}
