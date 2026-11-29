"use server";

import { getTranslations } from "next-intl/server";
import { refresh } from "next/cache";

import { type ActionResult, fail, ok } from "#/actions/result";
import { apiServer } from "#/lib/api";
import { apiError } from "#/lib/errors";
import { normalizeIranMobile } from "#/lib/phone";

export interface CheckoutAddressInput {
    firstName: string;
    lastName: string;
    phone: string;
    email: string;
    regionId: number;
    city: string;
    addressLine1: string;
    addressLine2: string;
    postcode: string;
}

export interface PlaceOrderInput {
    address: CheckoutAddressInput;
    paymentGatewayId: number;
    note: string;
    saveAddress: boolean;
    /** Generated once per checkout visit; a double click or a retry re-sends the same key. */
    idempotencyKey: string;
}

/** Where the browser goes next: the PSP's hosted page, or our own result page for offline methods. */
export interface PlaceOrderResult {
    redirectUrl: string | null;
    orderNumber: number;
    orderKey: string | null;
    methodCode: string | null;
}

function blankToNull(value: string): string | null {
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
}

/**
 * Place the order. Three API calls, in order:
 * 1. `PUT /checkout` — the draft gets the address (billing = shipping for this template), the chosen
 *    payment method, and the note. The API re-syncs the draft from the cart first, so totals are the
 *    cart's current ones.
 * 2. `POST /checkout/submit` with an `Idempotency-Key` — finalizes the order (stock reserved, coupon
 *    redeemed, number allocated) and, for a redirect gateway, opens the payment and returns the PSP
 *    URL. A replay with the same key returns the same order instead of a second one.
 * 3. (signed-in, opted in) save the address to the address book — never blocks the order.
 */
export async function placeOrder(input: PlaceOrderInput): Promise<ActionResult<PlaceOrderResult>> {
    const t = await getTranslations("checkout");
    const phone = normalizeIranMobile(input.address.phone);
    if (!phone) {
        const ta = await getTranslations("auth");
        return { ok: false, error: ta("invalidPhone"), code: "E_PHONE", field: "phone" };
    }
    const address = {
        first_name: input.address.firstName.trim(),
        last_name: input.address.lastName.trim(),
        address_line_1: input.address.addressLine1.trim(),
        address_line_2: blankToNull(input.address.addressLine2),
        city: input.address.city.trim(),
        region_id: input.address.regionId,
        postcode: blankToNull(input.address.postcode),
        country: "IR",
        phone,
        email: blankToNull(input.address.email),
    };
    try {
        const api = await apiServer();
        try {
            await api.storefront.PUT("/api/v1/checkout", {
                body: {
                    billing_address: address,
                    shipping_address: address,
                    payment_gateway_id: input.paymentGatewayId,
                    customer_note: blankToNull(input.note),
                },
            });
        } catch (error) {
            /**
             * An empty cart here usually means this very attempt already succeeded (the response was
             * lost, the shopper retried): submit consumed the cart. Fall through to submit with the
             * same Idempotency-Key, which replays the original order instead of failing.
             */
            if (apiError(error).code !== "E_CART_EMPTY") throw error;
        }
        const { data } = await api.storefront.POST("/api/v1/checkout/submit", {
            params: { header: { "Idempotency-Key": input.idempotencyKey.slice(0, 64) } },
        });
        const order = data!.data;
        const payment = data!.payment;

        if (input.saveAddress) {
            try {
                await api.storefront.POST("/api/v1/account/addresses", {
                    body: {
                        kind: "shipping",
                        first_name: address.first_name,
                        last_name: address.last_name,
                        address_line_1: address.address_line_1,
                        address_line_2: address.address_line_2,
                        city: address.city,
                        region_id: address.region_id,
                        postcode: address.postcode,
                        country: "IR",
                        phone,
                    },
                });
            } catch {
                /** Saving to the address book is a convenience; the order already exists. */
            }
        }

        refresh();
        return ok({
            redirectUrl: payment.redirect_url,
            orderNumber: order.order_number,
            orderKey: order.order_key ?? null,
            methodCode: payment.method_code,
        });
    } catch (error) {
        if (apiError(error).code === "E_PRICE_CHANGED") {
            return { ok: false, error: t("priceChanged"), code: "E_PRICE_CHANGED", field: null };
        }
        return fail(error);
    }
}

/**
 * Pay an existing unpaid order again (after a failed or cancelled payment) through the guest-safe
 * pay link, which works with only the order key the gateway return carried.
 */
export async function payOrder(input: {
    orderKey: string;
    paymentGatewayId: number;
    idempotencyKey: string;
}): Promise<ActionResult<{ redirectUrl: string | null; orderNumber: number }>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/checkout/orders/{order_key}/pay", {
            params: { path: { order_key: input.orderKey }, header: { "Idempotency-Key": input.idempotencyKey.slice(0, 64) } },
            body: { payment_gateway_id: input.paymentGatewayId },
        });
        return ok({ redirectUrl: data!.payment.redirect_url, orderNumber: data!.data.order_number });
    } catch (error) {
        return fail(error);
    }
}
