import { Exception } from "@adonisjs/core/exceptions";
import { ExceptionHandler, type HttpContext } from "@adonisjs/core/http";
import app from "@adonisjs/core/services/app";

/**
 * Map of domain error codes → i18n keys, looked up by `ctx.i18n.t()`. Adding a translation entry
 * + a code here is the only step needed to localize a new error — the throw site keeps its
 * English-default message as a fallback for environments where translations are missing.
 */
const LOCALIZED_ORDER_CODES: Record<string, string> = {
    E_ILLEGAL_ORDER_TRANSITION: "messages.errors.orders.illegal_transition",
    E_ORDER_NOT_DRAFT: "messages.errors.orders.not_draft",
    E_BILLING_REQUIRED: "messages.errors.orders.billing_required",
    E_PAYMENT_REQUIRED: "messages.errors.orders.payment_required",
    E_ORDER_EMPTY: "messages.errors.orders.empty",
    E_PRICE_CHANGED: "messages.errors.orders.price_changed",
    E_SAMPLE_ORDER: "messages.errors.orders.sample_order",
    E_SAMPLE_PRODUCT: "messages.errors.orders.sample_product",
    E_EMAIL_TAKEN: "messages.errors.account.email_taken",
    E_ALREADY_SIGNED_IN: "messages.errors.account.already_signed_in",
    E_GUEST_ACCOUNT_DISABLED: "messages.errors.account.guest_account_disabled",
    E_PHONE_INVALID: "messages.errors.account.phone_invalid",
    E_EMAIL_ALREADY_VERIFIED: "messages.errors.account.email_already_verified",
    E_EMAIL_VERIFY_THROTTLED: "messages.errors.account.email_verify_throttled",
    E_EMAIL_TOKEN_INVALID: "messages.errors.account.email_token_invalid",
    E_ORDER_NOT_CANCELLABLE: "messages.errors.account.order_not_cancellable",
    E_INVOICE_UNAVAILABLE: "messages.errors.account.invoice_unavailable",
    E_REVIEW_NOT_EDITABLE: "messages.errors.account.review_not_editable",
    E_REVIEW_DUPLICATE: "messages.errors.account.review_duplicate",
    E_REVIEWS_DISABLED: "messages.errors.account.reviews_disabled",
    E_REVIEW_NOT_FOUND: "messages.errors.account.review_not_found",
    E_REVIEW_VOTE_OWN: "messages.errors.account.review_vote_own",
    E_RETURNS_DISABLED: "messages.errors.returns.disabled",
    E_RETURN_NOT_DELIVERED: "messages.errors.returns.not_delivered",
    E_RETURN_WINDOW_EXPIRED: "messages.errors.returns.window_expired",
    E_RETURN_NOTHING_LEFT: "messages.errors.returns.nothing_left",
    E_RETURN_LINE_INVALID: "messages.errors.returns.line_invalid",
    E_RETURN_QUANTITY_EXCEEDS: "messages.errors.returns.quantity_exceeds",
    E_RETURN_ILLEGAL_TRANSITION: "messages.errors.returns.illegal_transition",
    E_RETURN_PHOTO_INVALID: "messages.errors.returns.photo_invalid",
    E_LEAD_PHONE_INVALID: "messages.errors.lead.phone_invalid",
    E_PHONE_TAKEN: "messages.errors.staff.phone_taken",
    E_CONTACT_UNCHANGED: "messages.errors.staff.contact_unchanged",
    E_CURRENT_PASSWORD_INVALID: "messages.errors.staff.current_password_invalid",
    E_PASSWORD_UNCHANGED: "messages.errors.staff.password_unchanged",
    E_STAFF_RESET_INVALID: "messages.errors.staff.reset_token_invalid",
    E_ACCOUNT_CODE_INVALID: "messages.errors.staff.invalid_code",
    E_ACCOUNT_CODE_UNAVAILABLE: "messages.errors.staff.code_unavailable",
    E_STAFF_PHONE_INVALID: "messages.errors.staff.phone_invalid",
};

/**
 * Global HTTP exception handler. Adds a localization shim on top of the framework default — every
 * domain code declared in {@link LOCALIZED_ORDER_CODES} is rendered through the active i18n
 * catalog (selected from `Accept-Language` by `@adonisjs/i18n`) before the framework serializes
 * the error body. Codes without an entry pass through unchanged.
 */
export default class HttpExceptionHandler extends ExceptionHandler {
    /** Verbose stack traces are emitted outside production only. */
    protected debug = !app.inProduction;

    async handle(error: unknown, ctx: HttpContext) {
        if (error instanceof Exception) {
            const e = error as Exception & { code?: string; message: string };
            const key = e.code ? LOCALIZED_ORDER_CODES[e.code] : undefined;
            if (key && ctx.i18n) {
                const localized = ctx.i18n.t(key, this.extractInterpolation(e), e.message);
                if (localized) {
                    Object.defineProperty(e, "message", { value: localized, configurable: true });
                }
            }
        }
        return super.handle(error, ctx);
    }

    async report(error: unknown, ctx: HttpContext) {
        return super.report(error, ctx);
    }

    private extractInterpolation(error: unknown): Record<string, unknown> {
        const transition = (error as { transition?: { from: string; to: string } }).transition;
        if (transition) return transition;
        const message = (error as Error).message ?? "";
        const match = /transition:\s*(\w+)\s*→\s*(\w+)/.exec(message);
        if (match) return { from: match[1], to: match[2] };
        return {};
    }
}
