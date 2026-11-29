"use server";

import { refresh } from "next/cache";

import { type ActionResult, fail, ok } from "#/actions/result";
import { apiServer } from "#/lib/api";
import type { Cart } from "#/lib/data";

/**
 * Cart mutations. Each one calls the API (which owns the cart, its prices, coupons, and totals),
 * mirrors the `cart_token` cookie the API may issue, refreshes the router so the header badge and
 * any server-rendered totals update, and hands the fresh cart back to the caller.
 */

export async function addToCart(input: {
    productId: number;
    variationId: number | null;
    quantity: number;
}): Promise<ActionResult<Cart>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/cart/items", {
            body: { product_id: input.productId, variation_id: input.variationId, quantity: input.quantity },
        });
        refresh();
        return ok(data!.data);
    } catch (error) {
        return fail(error);
    }
}

export async function updateCartLine(lineId: number, quantity: number): Promise<ActionResult<Cart>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.PATCH("/api/v1/cart/items/{line_id}", {
            params: { path: { line_id: lineId } },
            body: { quantity },
        });
        refresh();
        return ok(data!.data);
    } catch (error) {
        return fail(error);
    }
}

export async function removeCartLine(lineId: number): Promise<ActionResult<Cart>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.DELETE("/api/v1/cart/items/{line_id}", { params: { path: { line_id: lineId } } });
        refresh();
        return ok(data!.data);
    } catch (error) {
        return fail(error);
    }
}

export async function applyCoupon(code: string): Promise<ActionResult<Cart>> {
    const trimmed = code.trim();
    if (trimmed === "") return fail(new Error("empty"));
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/cart/coupons", { body: { code: trimmed } });
        refresh();
        return ok(data!.data);
    } catch (error) {
        return fail(error);
    }
}

export async function removeCoupon(code: string): Promise<ActionResult<Cart>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.DELETE("/api/v1/cart/coupons/{code}", { params: { path: { code } } });
        refresh();
        return ok(data!.data);
    } catch (error) {
        return fail(error);
    }
}

/**
 * Point the cart at a delivery region so the API can work out which shipping rates apply, then
 * return the cart with its `shipping_rates`.
 */
export async function setCartDestination(input: { regionId: number; postcode: string | null }): Promise<ActionResult<Cart>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/cart/customer", {
            body: { country: "IR", region_id: input.regionId, postcode: input.postcode || null },
        });
        return ok(data!.data);
    } catch (error) {
        return fail(error);
    }
}

/** Choose one of the cart's eligible shipping rates. */
export async function selectShippingRate(rateId: number): Promise<ActionResult<Cart>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/cart/shipping-rate", { body: { shipping_zone_method_id: rateId } });
        return ok(data!.data);
    } catch (error) {
        return fail(error);
    }
}
