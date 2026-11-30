import { BaseTransformer } from "@adonisjs/core/transformers";
import { DateTime } from "luxon";

import type Cart from "#models/cart";
import type CartAppliedCoupon from "#models/cart_applied_coupon";
import type CartItem from "#models/cart_item";
import type CartSavedItem from "#models/cart_saved_item";
import type { LineAvailability } from "#services/cart_line_availability";
import type { CartTotalsResult } from "#services/cart_totals_service";
import type { CartSlotResolution } from "#services/delivery_slots/cart_slot";
import type { ShopCalendar } from "#services/shipping/delivery_estimate";
import { presentRate, type ShippingRateOption } from "#services/shipping_rate_service";
import { serializeRatePresentation } from "#transformers/shipping_rate_presentation";

/**
 * Composite view the {@link CartTransformer} receives. We bundle the cart with its preloaded items,
 * the computed totals, and the enumerated shipping options into one wrapper rather than reaching
 * into the model from a sibling transformer — keeps the envelope assembly in a single, grep-able
 * place.
 */
export interface CartView {
    cart: Cart;
    items: CartItem[];
    /** Live stock / price / publish state per line id (absent for lines it could not resolve). */
    availability?: Map<number, LineAvailability>;
    /** The "next purchase" (save for later) list, newest first. */
    savedItems?: CartSavedItem[];
    /** Live stock / price / publish state per saved row id. */
    savedAvailability?: Map<number, LineAvailability>;
    appliedCoupons: CartAppliedCoupon[];
    totals: CartTotalsResult;
    shippingOptions: ShippingRateOption[];
    /** Delivery time-slot state for the selected rate (absent on envelopes that skip it). */
    deliverySlot?: CartSlotResolution;
    /** The shop's dispatch calendar + the instant the delivery estimates are computed for. */
    shippingCalendar?: ShopCalendar;
    now?: DateTime;
    locale: string;
}

interface ItemDisplay {
    name: string | null;
    sku: string | null;
    imageUrl: string | null;
}

/**
 * Owns the `/api/v1/cart/*` response shape. The contract is fixed: every endpoint (`GET`, `POST`,
 * `PATCH`, `DELETE`) returns the same `{data: {...full cart + totals}}` envelope so the SDK only
 * has to know one shape per resource. Money fields stay as integer minor units — display
 * formatting is the storefront's job.
 */
export default class CartTransformer extends BaseTransformer<CartView> {
    toObject() {
        const { cart, items, appliedCoupons, totals, shippingOptions, locale } = this.resource;

        return {
            id: Number(cart.id),
            token: cart.token,
            customer_id: cart.customerId === null ? null : Number(cart.customerId),
            currency: cart.currency,
            items: this.serializeItems(items, totals, locale, this.resource.availability),
            saved_items: this.serializeSavedItems(this.resource.savedItems ?? [], locale, this.resource.savedAvailability),
            applied_coupons: this.serializeAppliedCoupons(appliedCoupons),
            shipping_rates: this.serializeShippingRates(
                shippingOptions,
                cart.shippingZoneMethodId === null ? null : Number(cart.shippingZoneMethodId),
                locale,
            ),
            delivery_slot: serializeDeliverySlot(this.resource.deliverySlot),
            address: {
                country: cart.country ?? null,
                region_id: cart.regionId === null || cart.regionId === undefined ? null : Number(cart.regionId),
                postcode: cart.postcode ?? null,
            },
            totals: {
                items_total: totals.itemsTotal,
                items_tax_total: totals.itemsTaxTotal,
                shipping_total: totals.shippingTotal,
                shipping_tax_total: totals.shippingTaxTotal,
                discount_total: totals.discountTotal,
                discount_tax_total: totals.discountTaxTotal,
                tax_total: totals.taxTotal,
                grand_total: totals.grandTotal,
                needs_shipping: totals.needsShipping,
                needs_payment: totals.needsPayment,
            },
            created_at: cart.createdAt?.toISO() ?? null,
            updated_at: cart.updatedAt?.toISO() ?? null,
        };
    }

    private serializeItems(
        items: CartItem[],
        totals: CartTotalsResult,
        locale: string,
        availability?: Map<number, LineAvailability>,
    ) {
        const totalsByLineId = new Map(totals.lines.map((line) => [line.id, line]));

        return items.map((item) => {
            const lineId = Number(item.id);
            const lineTotals = totalsByLineId.get(lineId);
            const display = resolveItemDisplay(item, locale);
            const live = availability?.get(lineId);

            return {
                id: lineId,
                product_id: Number(item.productId),
                variation_id: item.variationId === null ? null : Number(item.variationId),
                name: display.name,
                sku: display.sku,
                image: display.imageUrl,
                price: Number(item.priceSnapshot),
                quantity: item.quantity,
                subtotal: lineTotals?.subtotal ?? 0,
                subtotal_tax: lineTotals?.subtotalTax ?? 0,
                total: lineTotals?.total ?? 0,
                total_tax: lineTotals?.totalTax ?? 0,
                attributes_snapshot: item.attributesSnapshot ?? {},
                stock_status: live?.stockStatus ?? "in_stock",
                max_quantity: live ? live.maxQuantity : null,
                current_price: live ? live.currentPrice : Number(item.priceSnapshot),
                purchasable: live?.purchasable ?? true,
                deal_limit: live?.dealLimit ?? null,
            };
        });
    }

    /**
     * The "next purchase" list. `price` is the unit price when the row was saved (null when it had
     * none); `current_price` is today's, so the storefront can say the price changed before moving
     * the row back to the cart (which always adds it at today's price).
     */
    private serializeSavedItems(rows: CartSavedItem[], locale: string, availability?: Map<number, LineAvailability>) {
        return rows.map((row) => {
            const id = Number(row.id);
            const display = resolveItemDisplay(row, locale);
            const live = availability?.get(id);
            return {
                id,
                product_id: Number(row.productId),
                variation_id: row.variationId === null ? null : Number(row.variationId),
                name: display.name,
                sku: display.sku,
                image: display.imageUrl,
                price: row.priceSnapshot === null ? null : Number(row.priceSnapshot),
                quantity: row.quantity,
                attributes_snapshot: row.attributesSnapshot ?? {},
                stock_status: live?.stockStatus ?? "in_stock",
                max_quantity: live ? live.maxQuantity : null,
                current_price: live ? live.currentPrice : null,
                purchasable: live?.purchasable ?? false,
                saved_at: row.updatedAt?.toISO() ?? null,
            };
        });
    }

    private serializeAppliedCoupons(rows: CartAppliedCoupon[]) {
        return rows.map((row) => ({
            coupon_id: Number(row.couponId),
            code: row.codeSnapshot,
        }));
    }

    private serializeShippingRates(options: ShippingRateOption[], selectedId: number | null, locale: string) {
        const calendar = this.resource.shippingCalendar ?? { workingDays: [], holidays: [] };
        const now = this.resource.now ?? DateTime.now();
        return options.map((option) => ({
            id: option.id,
            method_code: option.methodCode,
            ...serializeRatePresentation(presentRate(option, locale, calendar, now)),
            total: option.cost,
            total_tax: 0,
            selected: selectedId === option.id,
        }));
    }
}

/**
 * `delivery_slot` on the cart envelope: whether the selected shipping method needs a time slot and
 * the current pick (date in `YYYY-MM-DD`, Tehran wall-clock window, surcharge in minor units).
 */
function serializeDeliverySlot(resolution: CartSlotResolution | undefined) {
    const selected = resolution?.selected ?? null;
    return {
        required: resolution?.required ?? false,
        selected:
            selected === null
                ? null
                : {
                      date: selected.date,
                      window_id: selected.windowId,
                      starts_at: selected.startsAt,
                      ends_at: selected.endsAt,
                      surcharge: selected.surcharge,
                  },
    };
}

/**
 * Pick the storefront-facing display strings for a cart line from whatever the preloaded relations
 * carry. The line's product translation in the active locale wins; SKU and image fall back to the
 * variation when available, then to the parent product. Everything else is `null` rather than a
 * placeholder so the storefront knows to omit the missing field.
 */
function resolveItemDisplay(item: CartItem | CartSavedItem, locale: string): ItemDisplay {
    const product = (item as { product?: unknown }).product as
        | undefined
        | {
              sku: string | null;
              translations?: Array<{ locale: string; name: string }>;
              images?: Array<{ position: number; media?: { url: string | null } | null }>;
          };
    const variation = (item as { variation?: unknown }).variation as
        | undefined
        | {
              sku: string | null;
              imageMediaId?: bigint | number | null;
          };

    const translations = product?.translations ?? [];
    const matched = translations.find((row) => row.locale === locale) ?? translations[0] ?? null;
    const name = matched?.name ?? null;

    const sku = variation?.sku ?? product?.sku ?? null;

    const productImages = product?.images ?? [];
    const featured = productImages.find((image) => image.position === 0) ?? productImages[0] ?? null;
    const imageUrl = featured?.media?.url ?? null;

    return { name, sku, imageUrl };
}
