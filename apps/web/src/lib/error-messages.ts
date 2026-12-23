import type { ApiErrorInfo } from "#/lib/errors";

/**
 * Map an API failure onto a key of the `errors` message namespace (+ ICU values), so every failure
 * the shopper sees is in their language and names the problem and the way out. The API's own
 * English developer messages ("Cart line not found") never reach the UI; its localized messages
 * are only used as a last resort, for codes this table does not know yet.
 */
export interface ErrorMessage {
    key: string;
    values?: Record<string, string | number>;
    /** True when the shopper can reasonably retry the same action (transport / server trouble). */
    retryable: boolean;
}

/** Domain codes → message keys. Coupon reasons are handled by {@link COUPON_REASONS}. */
const CODE_KEYS: Record<string, string> = {
    E_OUT_OF_STOCK: "outOfStock",
    E_DEAL_SOLD_OUT: "dealSoldOut",
    E_PRODUCT_UNAVAILABLE: "productUnavailable",
    E_PRODUCT_MISSING: "productUnavailable",
    E_PRODUCT_PRICELESS: "productUnavailable",
    E_VARIATION_REQUIRED: "variationRequired",
    E_VARIATION_MISMATCH: "variationUnavailable",
    E_CART_EMPTY: "cartEmpty",
    E_ORDER_EMPTY: "cartEmpty",
    E_DRAFT_MISSING: "checkoutExpired",
    E_ORDER_NOT_DRAFT: "orderAlreadyPlaced",
    E_BILLING_REQUIRED: "addressRequired",
    E_PAYMENT_REQUIRED: "paymentRequired",
    E_PRICE_CHANGED: "priceChanged",
    E_COUPON_LIMIT_EXHAUSTED: "coupon_limit_exhausted",
    E_PAYMENT_GATEWAY_INVALID: "gatewayInvalid",
    E_ORDER_NOT_PAYABLE: "orderNotPayable",
    E_INVALID_OTP: "otpInvalid",
    E_OTP_LOCKED: "otpLocked",
    E_OTP_RATE_LIMITED: "otpRateLimited",
    E_ACCOUNT_LOCKED: "accountLocked",
    E_EMAIL_TAKEN: "emailTaken",
    E_EMAIL_ALREADY_VERIFIED: "emailAlreadyVerified",
    E_EMAIL_VERIFY_THROTTLED: "emailThrottled",
    E_EMAIL_TOKEN_INVALID: "emailTokenInvalid",
    E_ORDER_NOT_CANCELLABLE: "orderNotCancellable",
    E_INVOICE_UNAVAILABLE: "invoiceUnavailable",
    E_REVIEW_NOT_EDITABLE: "reviewNotEditable",
    E_REVIEW_DUPLICATE: "reviewDuplicate",
    E_REVIEWS_DISABLED: "reviewsDisabled",
    E_REVIEW_NOT_FOUND: "reviewNotFound",
    E_REVIEW_VOTE_OWN: "reviewVoteOwn",
    E_RETURNS_DISABLED: "returnsDisabled",
    E_RETURN_NOT_DELIVERED: "returnNotDelivered",
    E_RETURN_WINDOW_EXPIRED: "returnWindowExpired",
    E_RETURN_NOTHING_LEFT: "returnNothingLeft",
    E_RETURN_LINE_INVALID: "returnLineInvalid",
    E_RETURN_QUANTITY_EXCEEDS: "returnQuantityExceeds",
    E_RETURN_ILLEGAL_TRANSITION: "returnIllegalTransition",
    E_RETURN_PHOTO_INVALID: "returnPhotoInvalid",
    E_SAVED_LIMIT: "savedLimit",
    E_WISHLIST_LIMIT: "wishlistLimit",
    E_WISHLIST_ITEMS_LIMIT: "wishlistItemsLimit",
    E_WISHLIST_NAME_TAKEN: "wishlistNameTaken",
    E_WISHLIST_DEFAULT: "wishlistDefault",
    E_ALERT_IN_STOCK: "alertInStock",
    E_ALERT_TARGET_NOT_LOWER: "alertTargetNotLower",
    E_ALERT_SIGN_IN_REQUIRED: "alertSignIn",
    E_ALERT_PHONE_REQUIRED: "alertPhoneRequired",
    E_ALERT_EMAIL_REQUIRED: "alertEmailRequired",
    E_DELIVERY_SLOT_REQUIRED: "deliverySlotRequired",
    E_DELIVERY_SLOT_UNAVAILABLE: "deliverySlotUnavailable",
    E_DELIVERY_SLOTS_DISABLED: "deliverySlotUnavailable",
    E_SHIPPING_RATE_REQUIRED: "shippingRateRequired",
    E_ADDRESS_LIMIT_REACHED: "addressLimitReached",
    E_ADDRESS_NOT_FOUND: "addressNotFound",
    E_SALES_INVOICE_NOT_FOUND: "salesInvoiceNotFound",
    E_SALES_INVOICE_PAID: "salesInvoicePaid",
    E_SALES_INVOICE_NOT_PAYABLE: "salesInvoiceNotPayable",
    E_SALES_INVOICE_EXPIRED: "salesInvoiceExpired",
    E_SALES_INVOICE_CHANGED: "salesInvoiceChanged",
    E_SALES_INVOICE_ADDRESS_REQUIRED: "salesInvoiceAddressRequired",
    E_SALES_INVOICE_ADDRESS_LOCKED: "salesInvoiceAddressLocked",
    E_SALES_INVOICE_PAYMENT_PENDING: "salesInvoicePaymentPending",
};

/** Every reason `POST /cart/coupons` / `DELETE /cart/coupons/{code}` can answer with. */
export const COUPON_REASONS = [
    "not_found",
    "not_applied",
    "disabled",
    "not_yet_active",
    "expired",
    "below_minimum",
    "above_maximum",
    "no_eligible_items",
    "only_sale_items",
    "individual_use_conflict",
    "email_not_allowed",
    "usage_limit_global_reached",
    "usage_limit_per_user_reached",
    "limit_exhausted",
] as const;

/** Where the failure happened — the same code reads differently on a cart line than at checkout. */
export type ErrorContext = "cart" | "coupon" | "checkout" | "payment" | "auth" | "account" | "generic";

/**
 * Resolve the message for a failure. `formatAmount` renders minor-unit amounts the API attaches
 * (a coupon's minimum spend) in the shop's currency.
 */
export function errorMessageFor(
    info: ApiErrorInfo,
    context: ErrorContext = "generic",
    formatAmount: (minor: number) => string = String,
): ErrorMessage {
    if (info.transport === "timeout") return { key: "timeout", retryable: true };
    if (info.transport === "network") return { key: "network", retryable: true };

    const code = info.code;
    if (code === "E_INSUFFICIENT_STOCK") {
        const available = Number(info.meta.available);
        return Number.isFinite(available) && available > 0
            ? { key: "insufficientStock", values: { available }, retryable: false }
            : { key: "outOfStock", retryable: false };
    }
    if (code === "E_DEAL_ORDER_LIMIT" || code === "E_DEAL_REMAINING") {
        const limit = Number(info.meta.limit);
        if (Number.isFinite(limit) && limit > 0) {
            return {
                key: code === "E_DEAL_ORDER_LIMIT" ? "dealOrderLimit" : "dealRemaining",
                values: { limit },
                retryable: false,
            };
        }
        return { key: "dealSoldOut", retryable: false };
    }
    if (code && (COUPON_REASONS as readonly string[]).includes(code)) {
        const amount = Number(info.meta.hint);
        if ((code === "below_minimum" || code === "above_maximum") && Number.isFinite(amount) && amount > 0) {
            return { key: `coupon_${code}_amount`, values: { amount: formatAmount(amount) }, retryable: false };
        }
        return { key: `coupon_${code}`, retryable: false };
    }
    if (code === "E_SAMPLE_PRODUCT") {
        return { key: "sampleProduct", values: { count: info.products?.length ?? 1 }, retryable: false };
    }
    if (code && CODE_KEYS[code]) return { key: CODE_KEYS[code]!, retryable: false };
    if (code === "E_NOT_FOUND" && context === "cart") return { key: "lineGone", retryable: false };

    if (info.status === 401) return { key: "sessionExpired", retryable: false };
    if (info.status === 404 && context === "coupon") return { key: "coupon_not_found", retryable: false };
    if (info.status === 404) return { key: "notFound", retryable: false };
    if (info.status === 409) return { key: "conflict", retryable: false };
    if (info.status === 429) return { key: "rateLimited", retryable: true };
    if (info.status === 422 && info.field) return { key: "invalidField", retryable: false };
    if (info.status !== null && info.status >= 500) return { key: "server", retryable: true };
    return { key: "generic", retryable: true };
}
