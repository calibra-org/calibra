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

/** The editor's working copy of a method. Numbers stay `null` while a field is empty. */
export interface MethodDraft {
    mode: DeliveryMode;
    carrierCode: string | null;
    carrierName: string;
    titleFa: string;
    titleEn: string;
    descriptionFa: string;
    descriptionEn: string;
    handlingDays: number | null;
    cutoff: string | null;
    transitMin: number | null;
    transitMax: number | null;
    code: string;
}

export function draftFromMethod(method: AdminShippingMethod | null): MethodDraft {
    const translation = (locale: string) => method?.translations.find((row) => row.locale === locale);
    return {
        mode: method?.delivery_mode ?? "carrier",
        carrierCode: method?.carrier_code ?? (method === null ? "post_pishtaz" : null),
        carrierName: method?.carrier_name ?? "",
        titleFa: translation("fa")?.title ?? method?.title_default ?? "",
        titleEn: translation("en")?.title ?? "",
        descriptionFa: translation("fa")?.description ?? "",
        descriptionEn: translation("en")?.description ?? "",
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

/** Field errors of a draft, keyed by field. */
export function validateMethodDraft(draft: MethodDraft): Partial<Record<"titleFa" | "carrierName" | "transit", true>> {
    const errors: Partial<Record<"titleFa" | "carrierName" | "transit", true>> = {};
    if (draft.titleFa.trim().length === 0) errors.titleFa = true;
    if (draft.mode !== "pickup" && draft.carrierCode === "other" && draft.carrierName.trim().length === 0)
        errors.carrierName = true;
    if (draft.transitMin !== null && draft.transitMax !== null && draft.transitMin > draft.transitMax) errors.transit = true;
    return errors;
}

/** The PATCH / POST body for a draft. Pickup never names a carrier; only carriers carry a transit range. */
export function draftToPayload(draft: MethodDraft, isNew: boolean): AdminShippingMethodInput {
    const carrierCode = (draft.mode === "pickup" ? null : draft.carrierCode) as AdminShippingMethodInput["carrier_code"];
    const translations = [
        { locale: "fa" as const, title: draft.titleFa.trim(), description: draft.descriptionFa.trim() || null },
        ...(draft.titleEn.trim()
            ? [{ locale: "en" as const, title: draft.titleEn.trim(), description: draft.descriptionEn.trim() || null }]
            : []),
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
