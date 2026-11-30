import type PaymentGateway from "#models/payment_gateway";
import type Region from "#models/region";
import type { PaymentAdapter } from "#services/adapters/base_redirect_gateway";
import type { RatePresentation, ShippingRateOption } from "#services/shipping_rate_service";
import { pickTranslation } from "#transformers/i18n_helpers";
import { serializeRatePresentation } from "#transformers/shipping_rate_presentation";

/** Display names for the offline (non-PSP) methods, which carry no provider metadata of their own. */
const OFFLINE_METHOD_NAMES: Record<string, { fa: string; en: string }> = {
    cod: { fa: "پرداخت در محل", en: "Cash on delivery" },
    bank_transfer: { fa: "کارت‌به‌کارت / واریز بانکی", en: "Bank transfer" },
};

/** Bank-transfer settings a shopper needs to pay; every other gateway setting stays private. */
interface BankTransferSettings {
    iban?: string;
    account_name?: string;
    bank_name?: string;
    notes?: string;
}

function pickLocale(text: { fa: string; en: string }, locale: string): string {
    return locale === "en" ? text.en : text.fa;
}

function trimmed(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/**
 * Shapes one enabled payment gateway for the storefront checkout (`GET /storefront/payment-methods`).
 * Credentials never leave the server: only the public bank-transfer instructions (IBAN, account
 * holder, bank, free-text notes) are echoed, because the shopper needs them to pay.
 */
export function toStorefrontPaymentMethod(gateway: PaymentGateway, adapter: PaymentAdapter, locale: string) {
    const meta = adapter.provider;
    const offlineName = OFFLINE_METHOD_NAMES[gateway.code];
    const name = meta ? pickLocale(meta.displayName, locale) : offlineName ? pickLocale(offlineName, locale) : gateway.code;
    const settings = (gateway.settings as BankTransferSettings | null) ?? {};
    const instructions =
        gateway.code === "bank_transfer"
            ? {
                  iban: trimmed(settings.iban),
                  account_name: trimmed(settings.account_name),
                  bank_name: trimmed(settings.bank_name),
                  notes: trimmed(settings.notes),
              }
            : null;
    return {
        id: Number(gateway.id),
        code: gateway.code,
        name,
        kind: adapter.capabilities.redirect ? ("redirect" as const) : ("offline" as const),
        test_mode: meta?.devOnly ?? false,
        instructions,
    };
}

/** Shapes one country region (province / state) with its name in the active locale. */
export function toStorefrontRegion(region: Region, locale: string) {
    return {
        id: Number(region.id),
        country_code: region.countryCode,
        code: region.code,
        name: pickTranslation(region.translations, locale)?.name ?? region.code,
    };
}

/**
 * One method of `GET /storefront/shipping-estimate`: its price for the asked amount (minor units)
 * and, when it books delivery time slots, the earliest bookable one (Tehran date + window).
 */
export function toShippingEstimateRate(
    rate: ShippingRateOption,
    presentation: RatePresentation,
    hasSlots: boolean,
    earliest: { date: string; startsAt: string; endsAt: string } | null,
) {
    return {
        id: rate.id,
        method_code: rate.methodCode,
        ...serializeRatePresentation(presentation),
        cost: rate.cost,
        has_delivery_slots: hasSlots,
        earliest_slot: earliest === null ? null : { date: earliest.date, starts_at: earliest.startsAt, ends_at: earliest.endsAt },
    };
}
