"use server";

import { getTranslations } from "next-intl/server";
import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";

import { applyPendingFavorite } from "#/actions/lists";
import { type ActionFailure, type ActionResult, fail, invalid, ok } from "#/actions/result";
import { applyPendingReviewVote } from "#/actions/reviews";
import { type AddressDraft, addressPayload } from "#/lib/address";
import { apiServer } from "#/lib/api";
import { isStaffDevice, STAFF_DEVICE_COOKIE, STAFF_ORDER_HEADER, staffOrderSignature } from "#/lib/audience/staff-device";
import { apiError } from "#/lib/errors";
import { asciiDigits, normalizeIranMobile } from "#/lib/phone";
import { sessionToken, setDeliverTo, setSession } from "#/lib/session";

/**
 * Where the order ships: one of the signed-in shopper's saved addresses (nothing retyped), or an
 * address typed in the smart form — saved to the address book afterwards when `saveToBook` is set
 * and the shopper is signed in.
 */
export type CheckoutDestination = { savedAddressId: string } | { address: AddressDraft; saveToBook: boolean };

export interface PlaceOrderInput {
    destination: CheckoutDestination;
    email: string;
    paymentGatewayId: number;
    note: string;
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
 * A typed draft as `PUT /checkout` takes it (billing = shipping for this template). With "I'm the
 * recipient" the API fills the recipient from the shopper's profile (and stores a once-typed name).
 */
function checkoutAddress(draft: AddressDraft, email: string, phone: string | null) {
    const book = addressPayload(draft);
    return {
        recipient_is_self: draft.recipientIsSelf,
        first_name: blankToNull(book.first_name),
        last_name: blankToNull(book.last_name),
        address_line_1: book.address_line_1,
        address_line_2: null,
        city: book.city ?? "",
        region_id: book.region_id,
        postcode: book.postcode,
        plaque: book.plaque,
        unit: book.unit,
        country: "IR",
        phone,
        email: blankToNull(email),
    };
}

type Api = Awaited<ReturnType<typeof apiServer>>;
type TypedAddress = ReturnType<typeof checkoutAddress>;

/** The typed address as the API takes it, a phone refusal, or `null` for a saved address. */
async function typedAddress(input: PlaceOrderInput): Promise<TypedAddress | { error: ActionFailure } | null> {
    const destination = input.destination;
    if (!("address" in destination)) return null;
    const phone = normalizeIranMobile(destination.address.phone);
    const selfWithoutPhone = destination.address.recipientIsSelf && destination.address.phone.trim() === "";
    if (!phone && !selfWithoutPhone) {
        const t = await getTranslations("checkout.errors");
        return { error: invalid(t("phone"), "phone", "E_PHONE") };
    }
    return checkoutAddress(destination.address, input.email, phone);
}

/** `PUT /checkout`: the destination (saved address id, or the typed address for billing + shipping), payment and note. */
async function putDraft(api: Api, input: PlaceOrderInput, typed: TypedAddress | null): Promise<void> {
    await api.storefront.PUT("/api/v1/checkout", {
        body: {
            ...(typed
                ? { billing_address: typed, shipping_address: typed }
                : {
                      shipping_address_id: Number((input.destination as { savedAddressId: string }).savedAddressId),
                      billing_email: blankToNull(input.email),
                  }),
            payment_gateway_id: input.paymentGatewayId,
            customer_note: blankToNull(input.note),
        },
    });
}

/**
 * The guest's verification step, part of "place order" when the shop creates accounts for guest
 * buyers: the draft is saved first (`PUT /checkout`, so a bad address is refused before any SMS
 * goes out and the API can take the name + address from it), then a code is texted to `phone`.
 * Returns the normalised number it went to and the code's lifetime.
 */
export async function startCheckoutVerification(
    input: PlaceOrderInput & { phone: string },
): Promise<ActionResult<{ phone: string; expiresIn: number }>> {
    const phone = normalizeIranMobile(input.phone);
    if (!phone) {
        const t = await getTranslations("auth");
        return invalid(t("invalidPhone"), "verifyPhone", "E_PHONE");
    }
    const typed = await typedAddress(input);
    if (typed && "error" in typed) return typed.error;
    try {
        const api = await apiServer();
        await putDraft(api, input, typed);
    } catch (error) {
        return fail(error, "checkout");
    }
    return sendCheckoutCode(phone);
}

/** Text (or re-text) the checkout verification code to `rawPhone`. */
export async function sendCheckoutCode(rawPhone: string): Promise<ActionResult<{ phone: string; expiresIn: number }>> {
    const phone = normalizeIranMobile(rawPhone);
    if (!phone) {
        const t = await getTranslations("auth");
        return invalid(t("invalidPhone"), "verifyPhone", "E_PHONE");
    }
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/auth/otp/request", { body: { identifier: phone, channel: "sms" } });
        return ok({ phone, expiresIn: data?.data.expires_in ?? 300 });
    } catch (error) {
        return fail(error, "auth");
    }
}

/** What a verified phone did: a new account, or the buyer's existing one. */
export interface CheckoutAccountResult {
    created: boolean;
    claimedOrders: number;
}

/**
 * Check the code. On success the API has created (or found) the account, moved the guest cart and
 * draft to it and linked earlier guest orders with this phone; the token becomes the shopper's
 * session here, before the order is submitted, so a payment-gateway return lands signed in. The
 * page is not refreshed — the caller places the order next with the same idempotency key.
 */
export async function verifyCheckoutPhone(phone: string, rawCode: string): Promise<ActionResult<CheckoutAccountResult>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/checkout/verify-phone", {
            body: { phone, code: asciiDigits(rawCode) },
        });
        const result = data!.data;
        await setSession(result.token.value, result.token.expires_at);
        /** A heart or a review vote pressed as a guest lands on the new account too. */
        await applyPendingFavorite();
        await applyPendingReviewVote();
        return ok({ created: result.account.created, claimedOrders: result.account.claimed_orders });
    } catch (error) {
        return fail(error, "auth");
    }
}

/**
 * The signed `x-raayti-staff` header when this browser is the shop's staff device (D21,
 * `lib/audience/staff-device.ts`): the API stamps the order so the owner's test orders never count
 * as sales. Empty for every shopper.
 */
async function staffOrderHeader(): Promise<{ [STAFF_ORDER_HEADER]?: string }> {
    const [store, requestHeaders] = await Promise.all([cookies(), headers()]);
    if (!isStaffDevice(store.get(STAFF_DEVICE_COOKIE)?.value, requestHeaders.get("host"))) return {};
    const signature = staffOrderSignature(Date.now() / 1000);
    return signature ? { [STAFF_ORDER_HEADER]: signature } : {};
}

/**
 * Place the order. In order:
 * 1. `PUT /checkout` — the draft gets the destination (a saved address by id, or the typed address
 *    for billing + shipping), the payment method and the note. The API re-syncs the draft from the
 *    cart first (lines, coupon, shipping rate, delivery slot and its surcharge).
 * 2. `POST /checkout/submit` with an `Idempotency-Key` — finalizes the order (stock reserved, slot
 *    re-checked under a lock, number allocated) and, for a redirect gateway, opens the payment. A
 *    replay with the same key returns the same order instead of a second one.
 * 3. A typed address is saved to the book (signed in, opted in; never blocks the order) and the
 *    address shipped to becomes the "deliver to" choice, so the next checkout preselects it.
 */
export async function placeOrder(input: PlaceOrderInput): Promise<ActionResult<PlaceOrderResult>> {
    const destination = input.destination;
    const typed = await typedAddress(input);
    if (typed && "error" in typed) return typed.error;
    try {
        const api = await apiServer();
        try {
            await putDraft(api, input, typed);
        } catch (error) {
            /**
             * An empty cart here usually means this very attempt already succeeded (the response was
             * lost, the shopper retried): submit consumed the cart. Fall through to submit with the
             * same Idempotency-Key, which replays the original order instead of failing.
             */
            if (apiError(error).code !== "E_CART_EMPTY") throw error;
        }
        const staff = await staffOrderHeader();
        const { data } = await api.storefront.POST("/api/v1/checkout/submit", {
            params: { header: { "Idempotency-Key": input.idempotencyKey.slice(0, 64), ...staff } },
        });
        const order = data!.data;
        const payment = data!.payment;

        let usedAddressId: string | null = "savedAddressId" in destination ? destination.savedAddressId : null;
        if ("address" in destination && destination.saveToBook && (await sessionToken())) {
            try {
                const saved = await api.storefront.POST("/api/v1/account/addresses", {
                    body: { ...addressPayload(destination.address), kind: "shipping" },
                });
                usedAddressId = saved.data ? String(saved.data.data.id) : null;
            } catch {
                /** Saving to the address book is a convenience; the order already exists. */
            }
        }
        if (usedAddressId) {
            await setDeliverTo({ addressId: usedAddressId, regionId: null, cityId: null, cityName: null });
        }

        refresh();
        return ok({
            redirectUrl: payment.redirect_url,
            orderNumber: order.order_number,
            orderKey: order.order_key ?? null,
            methodCode: payment.method_code,
        });
    } catch (error) {
        return fail(error, "checkout");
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
        return fail(error, "payment");
    }
}
