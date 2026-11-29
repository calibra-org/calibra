"use server";

import { refresh } from "next/cache";

import { type ActionFailure, type ActionResult, fail, invalid, ok } from "#/actions/result";
import { apiServer } from "#/lib/api";
import type { Cart, DeliverySlotCalendar } from "#/lib/data";
import type { ErrorContext } from "#/lib/error-messages";
import { asciiDigits } from "#/lib/phone";

/**
 * Cart mutations. Each one calls the API (which owns the cart, its prices, stock, coupons, and
 * totals), mirrors the `cart_token` cookie the API may issue, refreshes the router so the header
 * badge and any server-rendered totals update, and hands the fresh cart back.
 *
 * A failure carries the cart as the API sees it right after the failure (`cart`), so the UI can
 * roll back an optimistic change to server truth instead of guessing — e.g. after a refused
 * quantity the line snaps back and shows the stock the API reports now.
 */
export type CartFailure = ActionFailure & { cart?: Cart | null };
export type CartResult = { ok: true; data: Cart } | CartFailure;

async function currentCart(): Promise<Cart | null | undefined> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/cart");
        return data?.data ?? null;
    } catch {
        /** Unknown, not empty: the UI keeps what it has. */
        return undefined;
    }
}

async function failWithCart(error: unknown, context: ErrorContext): Promise<CartFailure> {
    const failure = await fail(error, context);
    /** Transport failures mean the API is unreachable — asking it again for the cart would just time out. */
    if (failure.code === "E_NETWORK" || failure.code === "E_TIMEOUT") return failure;
    const cart = await currentCart();
    return cart === undefined ? failure : { ...failure, cart };
}

export async function addToCart(input: { productId: number; variationId: number | null; quantity: number }): Promise<CartResult> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/cart/items", {
            body: { product_id: input.productId, variation_id: input.variationId, quantity: input.quantity },
        });
        refresh();
        return ok(data!.data);
    } catch (error) {
        return fail(error, "cart");
    }
}

export async function updateCartLine(lineId: number, quantity: number): Promise<CartResult> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.PATCH("/api/v1/cart/items/{line_id}", {
            params: { path: { line_id: lineId } },
            body: { quantity },
        });
        refresh();
        return ok(data!.data);
    } catch (error) {
        return failWithCart(error, "cart");
    }
}

export async function removeCartLine(lineId: number): Promise<CartResult> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.DELETE("/api/v1/cart/items/{line_id}", { params: { path: { line_id: lineId } } });
        refresh();
        return ok(data!.data);
    } catch (error) {
        return failWithCart(error, "cart");
    }
}

/**
 * Take today's price for a line whose product was repriced after it was added. The API captures
 * the unit price at add time and never re-prices a line, so the line is replaced: removed, then
 * the same product/variation/quantity added again at the current price.
 */
export async function acceptCurrentPrice(input: {
    lineId: number;
    productId: number;
    variationId: number | null;
    quantity: number;
}): Promise<CartResult> {
    try {
        const api = await apiServer();
        await api.storefront.DELETE("/api/v1/cart/items/{line_id}", { params: { path: { line_id: input.lineId } } });
        const { data } = await api.storefront.POST("/api/v1/cart/items", {
            body: { product_id: input.productId, variation_id: input.variationId, quantity: input.quantity },
        });
        refresh();
        return ok(data!.data);
    } catch (error) {
        refresh();
        return failWithCart(error, "cart");
    }
}

/** "بعدا می‌خرم": move a line to the cart's "next purchase" list (variant, quantity and price kept). */
export async function saveForLater(lineId: number): Promise<CartResult> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/cart/items/{line_id}/save-for-later", {
            params: { path: { line_id: lineId } },
        });
        refresh();
        return ok(data!.data);
    } catch (error) {
        return failWithCart(error, "cart");
    }
}

/**
 * "انتقال به سبد": move a saved row back, re-validated by the API (sold out, fewer left, gone). The
 * line joins the cart at today's price. `quantity` moves fewer units than were saved ("move the 2
 * that are left").
 */
export async function moveSavedToCart(savedId: number, quantity?: number): Promise<CartResult> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/cart/saved/{saved_id}/move-to-cart", {
            params: { path: { saved_id: savedId } },
            body: quantity === undefined ? {} : { quantity },
        });
        refresh();
        return ok(data!.data);
    } catch (error) {
        return failWithCart(error, "cart");
    }
}

/** Drop a row from the "next purchase" list. */
export async function removeSaved(savedId: number): Promise<CartResult> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.DELETE("/api/v1/cart/saved/{saved_id}", {
            params: { path: { saved_id: savedId } },
        });
        refresh();
        return ok(data!.data);
    } catch (error) {
        return failWithCart(error, "cart");
    }
}

/** Re-read the cart (the "try again" after a failed sync). */
export async function reloadCart(): Promise<CartResult> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/cart");
        return ok(data!.data);
    } catch (error) {
        return fail(error, "cart");
    }
}

export async function applyCoupon(code: string): Promise<CartResult> {
    const trimmed = code.trim();
    if (trimmed === "") {
        const { getTranslations } = await import("next-intl/server");
        const t = await getTranslations("errors");
        return invalid(t("couponEmpty"), "code");
    }
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/cart/coupons", { body: { code: trimmed } });
        refresh();
        return ok(data!.data);
    } catch (error) {
        return fail(error, "coupon");
    }
}

export async function removeCoupon(code: string): Promise<CartResult> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.DELETE("/api/v1/cart/coupons/{code}", { params: { path: { code } } });
        refresh();
        return ok(data!.data);
    } catch (error) {
        return failWithCart(error, "coupon");
    }
}

/**
 * Point the cart at a delivery region so the API can work out which shipping rates apply, then
 * return the cart with its `shipping_rates`.
 */
export async function setCartDestination(input: { regionId: number; postcode: string | null }): Promise<CartResult> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/cart/customer", {
            body: {
                country: "IR",
                region_id: input.regionId,
                postcode: input.postcode ? asciiDigits(input.postcode) || null : null,
            },
        });
        return ok(data!.data);
    } catch (error) {
        return fail(error, "checkout");
    }
}

/** The bookable delivery calendar of the cart's selected shipping method (never cached by the API). */
export async function loadDeliverySlots(): Promise<ActionResult<DeliverySlotCalendar>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/cart/delivery-slots");
        return ok(data!.data);
    } catch (error) {
        return fail(error, "checkout");
    }
}

/** Pick a delivery day + window; the API adds its surcharge to the shipping total. */
export async function selectDeliverySlot(input: { date: string; windowId: number }): Promise<CartResult> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/cart/delivery-slot", {
            body: { date: input.date, window_id: input.windowId },
        });
        return ok(data!.data);
    } catch (error) {
        return failWithCart(error, "checkout");
    }
}

/** Choose one of the cart's eligible shipping rates. */
export async function selectShippingRate(rateId: number): Promise<CartResult> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/cart/shipping-rate", { body: { shipping_zone_method_id: rateId } });
        return ok(data!.data);
    } catch (error) {
        return failWithCart(error, "checkout");
    }
}
