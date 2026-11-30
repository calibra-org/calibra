import { type NextRequest, NextResponse } from "next/server";

import { apiServer } from "#/lib/api";
import { failure, PRIVATE_NO_STORE, requestLocale } from "#/lib/bff-route";
import { cartToken, sessionToken } from "#/lib/session";

/** What a browser without a cart is told (the API would mint an empty cart just to answer). */
const NO_CART = { status: 404, body: { errors: [{ code: "E_CART_EMPTY" }] } };

/**
 * `GET /api/cart/delivery-slots?locale=…` — the bookable delivery calendar of the cart's selected
 * shipping method, as `{ data: DeliverySlotCalendar }`. Live (the API never caches it either):
 * windows fill up as other shoppers book them. Like `/api/cart`, it never creates a cart.
 */
export async function GET(request: NextRequest) {
    const locale = requestLocale(request);
    const [cart, session] = await Promise.all([cartToken(), sessionToken()]);
    if (!cart && !session) return failure(NO_CART, "checkout", locale);
    try {
        const api = await apiServer({ locale, tenantFromHost: true });
        const { data } = await api.storefront.GET("/api/v1/cart/delivery-slots");
        return NextResponse.json({ data: data!.data }, { headers: PRIVATE_NO_STORE });
    } catch (error) {
        return failure(error, "checkout", locale);
    }
}
