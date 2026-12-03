import {
    type ContentLocale,
    DEFAULT_MAIN_LOCALE,
    fromTranslations,
    type LocalizedText,
    readLocalized,
} from "#/components/localized/content-locale";
import type { AdminShippingCarrier, AdminShippingMethod, AdminShippingMethodInput, DeliveryMode } from "#/lib/queries/shipping";

/**
 * The `<ProviderLogo>` code for a method: its carrier's logo, else the shop's own courier (truck) or
 * pickup (store) icon from the registry.
 */
export function methodLogoCode(method: { delivery_mode: DeliveryMode; carrier_code: string | null }): string {
    if (method.carrier_code && method.carrier_code !== "other") return method.carrier_code;
    if (method.delivery_mode === "pickup") return "pickup";
    if (method.delivery_mode === "scheduled" && method.carrier_code === null) return "own_courier";
    return method.carrier_code ?? "own_courier";
}

/**
 * The editor's working copy of a method. Numbers stay `null` while a field is empty. The title and
 * description hold every stored language; the editor shows and writes one (`docs/localized-content.md`).
 */
export interface MethodDraft {
    mode: DeliveryMode;
    carrierCode: string | null;
    carrierName: string;
    title: LocalizedText;
    description: LocalizedText;
    handlingDays: number | null;
    cutoff: string | null;
    transitMin: number | null;
    transitMax: number | null;
    code: string;
}

type MethodTranslation = NonNullable<AdminShippingMethodInput["translations"]>[number];

/** The draft of a saved method (or a new one). A method with no main-language title starts from its default title. */
export function draftFromMethod(
    method: AdminShippingMethod | null,
    mainLocale: ContentLocale = DEFAULT_MAIN_LOCALE,
): MethodDraft {
    const title = fromTranslations(method?.translations, "title");
    if (readLocalized(title, mainLocale) === "") title[mainLocale] = method?.title_default ?? "";
    return {
        mode: method?.delivery_mode ?? "carrier",
        carrierCode: method?.carrier_code ?? (method === null ? "post_pishtaz" : null),
        carrierName: method?.carrier_name ?? "",
        title,
        description: fromTranslations(method?.translations, "description"),
        handlingDays: method?.handling_days ?? 1,
        cutoff: method?.dispatch_cutoff ?? (method === null ? "14:00" : null),
        transitMin: method?.transit_min_days ?? (method === null ? 2 : null),
        transitMax: method?.transit_max_days ?? (method === null ? 5 : null),
        code: method?.code ?? "",
    };
}

/** Default titles when the operator switches mode / carrier (they replace untouched titles only). */
export function suggestedTitles(
    mode: DeliveryMode,
    carrierCode: string | null,
    carrierName: string,
    carriers: AdminShippingCarrier[],
): { fa: string; en: string } {
    if (mode === "pickup") return { fa: "تحویل حضوری", en: "In-store pickup" };
    const carrier = carriers.find((row) => row.code === carrierCode);
    if (carrier) return { fa: carrier.default_title.fa, en: carrier.default_title.en };
    if (carrierCode === "other" && carrierName.trim()) return { fa: `ارسال با ${carrierName.trim()}`, en: carrierName.trim() };
    if (mode === "scheduled") return { fa: "پیک فروشگاه", en: "Shop courier" };
    return { fa: "ارسال عادی", en: "Standard delivery" };
}

/** Field errors of a draft, keyed by field. The title is required in the main language only. */
export function validateMethodDraft(
    draft: MethodDraft,
    locale: ContentLocale = DEFAULT_MAIN_LOCALE,
    mainLocale: ContentLocale = DEFAULT_MAIN_LOCALE,
): Partial<Record<"title" | "carrierName" | "transit", true>> {
    const errors: Partial<Record<"title" | "carrierName" | "transit", true>> = {};
    if (locale === mainLocale && readLocalized(draft.title, locale).trim().length === 0) errors.title = true;
    if (draft.mode !== "pickup" && draft.carrierCode === "other" && draft.carrierName.trim().length === 0)
        errors.carrierName = true;
    if (draft.transitMin !== null && draft.transitMax !== null && draft.transitMin > draft.transitMax) errors.transit = true;
    return errors;
}

/**
 * The PATCH / POST body for a draft. Pickup never names a carrier; only carriers carry a transit
 * range. Only the editing language's translation is sent: the API updates translations per
 * language, so every other stored language (English included) stays exactly as it is.
 */
export function draftToPayload(
    draft: MethodDraft,
    isNew: boolean,
    locale: ContentLocale = DEFAULT_MAIN_LOCALE,
): AdminShippingMethodInput {
    const carrierCode = (draft.mode === "pickup" ? null : draft.carrierCode) as AdminShippingMethodInput["carrier_code"];
    const title = readLocalized(draft.title, locale).trim();
    const translations: MethodTranslation[] =
        title === ""
            ? []
            : [
                  {
                      locale: locale as MethodTranslation["locale"],
                      title,
                      description: readLocalized(draft.description, locale).trim() || null,
                  },
              ];
    return {
        ...(isNew && draft.code.trim() ? { code: draft.code.trim().toLowerCase() } : {}),
        delivery_mode: draft.mode,
        carrier_code: carrierCode,
        carrier_name: carrierCode === "other" ? draft.carrierName.trim() : null,
        handling_days: draft.handlingDays ?? 0,
        dispatch_cutoff: draft.cutoff,
        transit_min_days: draft.mode === "carrier" ? draft.transitMin : null,
        transit_max_days: draft.mode === "carrier" ? draft.transitMax : null,
        translations,
    };
}
