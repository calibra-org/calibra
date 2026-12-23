import { getLocale, getTranslations } from "next-intl/server";

import { type ErrorContext, errorMessageFor } from "#/lib/error-messages";
import { apiError, type RefusedProduct } from "#/lib/errors";
import { formatPrice } from "#/lib/format";

/** A shopper-facing failure: a translated message plus what the UI needs to react to it. */
export interface ActionFailure {
    ok: false;
    error: string;
    code: string | null;
    field: string | null;
    /** Whether retrying the same action can succeed (network / server trouble). */
    retryable: boolean;
    /** The number of units still available, for `E_INSUFFICIENT_STOCK`. */
    available?: number;
    /** The products the refusal is about (`E_SAMPLE_PRODUCT`). */
    products?: RefusedProduct[];
}

/** What every storefront server action returns: success with an optional payload, or a shopper-facing error. */
export type ActionResult<T = undefined> = { ok: true; data: T } | ActionFailure;

/** Wrap a successful payload. */
export function ok<T>(data: T): ActionResult<T> {
    return { ok: true, data };
}

/** A failure the action itself detected (bad input), already translated. */
export function invalid(error: string, field: string | null = null, code: string | null = null): ActionFailure {
    return { ok: false, error, code, field, retryable: false };
}

/**
 * Convert any thrown value into an {@link ActionFailure}. The code is mapped to a message in the
 * shopper's language (`errors.*`); the API's own message is only used when the code is unknown and
 * the API localized it. Never leaks a stack or a developer message. Route handlers (outside the
 * proxy, so there is no request locale) pass the shopper's `locale` explicitly.
 */
export async function fail(error: unknown, context: ErrorContext = "generic", forLocale?: string): Promise<ActionFailure> {
    const info = apiError(error);
    const locale = forLocale ?? (await getLocale());
    const t = await getTranslations({ locale, namespace: "errors" });
    let format: (minor: number) => string = String;
    if (context === "coupon") {
        const { getMoneyConfig } = await import("#/lib/data");
        const money = await getMoneyConfig();
        format = (minor) => formatPrice(minor, money, locale);
    }
    const message = errorMessageFor(info, context, format);
    const known = message.key !== "generic" && message.key !== "invalidField";
    const apiText = info.message && (locale === "en" || /[؀-ۿ]/.test(info.message)) ? info.message : null;
    const text = known || !apiText ? t(message.key, message.values) : apiText;
    const available = Number(info.meta.available);
    return {
        ok: false,
        error: text,
        code: info.code ?? (info.transport ? `E_${info.transport.toUpperCase()}` : info.status === 401 ? "E_UNAUTHORIZED" : null),
        field: info.field,
        retryable: message.retryable,
        ...(Number.isFinite(available) ? { available } : {}),
        ...(info.products ? { products: info.products } : {}),
    };
}
