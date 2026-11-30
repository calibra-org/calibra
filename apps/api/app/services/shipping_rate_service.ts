import cache from "@adonisjs/cache/services/main";
import type { DateTime } from "luxon";

import Region from "#models/region";
import type ShippingZone from "#models/shipping_zone";
import { bucketMinor, CacheKeys, CacheTags } from "#services/cache_keys";
import { carrierDisplayName, type DeliveryMode, defaultMethodTitle, isDeliveryMode } from "#services/shipping/carriers";
import { computeDeliveryEstimate, type DeliveryEstimate, type ShopCalendar } from "#services/shipping/delivery_estimate";
import { matchShippingZone } from "#services/shipping_zone_match";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * Address keys that drive shipping-zone matching. `country` is the only required field; the rest
 * sharpen the match — specificity order is postcode > state > country > continent. The
 * `regionId` is the country-agnostic FK to `regions` — the service resolves it to its `code` for
 * the matcher.
 */
export interface ShippingRateAddress {
    country: string;
    regionId: number | null;
    postcode: string | null;
}

export interface ShippingRateOption {
    /** PK on `shipping_zone_methods` — the value `POST /cart/shipping-rate` accepts. */
    id: number;
    /** Stable code of the underlying registered method (`flat_rate`, `tipax`, …). */
    methodCode: string;
    /** PK on `shipping_methods` — the key delivery time slots are configured on. */
    methodId: number;
    /** Default-locale (fa) title — the zone override, else the method's fa title. See {@link presentRate} for a locale. */
    title: string;
    /** Locale → checkout title. A zone `title_override` applies to every locale. */
    titles: Record<string, string>;
    /** Locale → short description shown under the title (optional). */
    descriptions: Record<string, string>;
    deliveryMode: DeliveryMode;
    carrierCode: string | null;
    /** Free-text carrier name for `carrier_code = other`. */
    carrierName: string | null;
    handlingDays: number;
    dispatchCutoff: string | null;
    /** Transit range in business days — the zone's override when set, else the method's default. */
    transitMinDays: number | null;
    transitMaxDays: number | null;
    /** Final cost in minor units after eligibility checks (free_shipping → 0 when min_amount met). */
    cost: number;
    /** Tax behavior on the carrier line. `taxable=true` lets the tax pipeline pick this up. */
    taxable: boolean;
    /** `id` of the matched `shipping_zones` row. */
    zoneId: number;
}

/**
 * Cart subtotal bucket width (in minor units) used by the cache key for {@link enumerateShippingRates}.
 * Two carts whose subtotals share a bucket share a cache slot — the price the storefront shows
 * is identical between them. The cache wrap deliberately uses `grace: undefined` (no graced
 * stale serve) because shipping cost is checkout-critical: better to fail loudly than to charge
 * the wrong amount.
 *
 * **Threshold invariant**: `free_shipping.min_amount` MUST be a multiple of this bucket width.
 * The current configured `free_shipping` rows in the seed are configured per Iranian retail
 * convention (whole-Rial thresholds), so 10,000 minor units (≈100 Rial) is well below any
 * realistic free-shipping threshold and the floor-bucket can never drift the `itemsTotal < min`
 * decision. If a future operator sets `min_amount` to a non-multiple, the bucket can produce a
 * cart that sees free-shipping when it shouldn't; the {@link bucketShippingTotal} comment is the
 * place to revisit when that day comes.
 */
export const SHIPPING_TOTAL_BUCKET_MINOR = 10_000;

/**
 * Enumerate every shipping rate the storefront should show for `address`. Returns an empty array
 * when no matching zone (and no fallback) is configured — the controller should surface this as
 * "no shipping options available" rather than treating it as a system error.
 *
 * `itemsTotal` (cart subtotal in minor units, pre-discount) is required because `free_shipping`
 * eligibility checks against its `min_amount` setting; passing `0` is safe and matches the
 * "before any items are added" UX where free_shipping should not appear yet.
 *
 * Cached 5 minutes, tagged `shipping:zones`, **no grace** — see {@link SHIPPING_TOTAL_BUCKET_MINOR}
 * for why. Any shipping zone / method / rate write must `cache.deleteByTag({ tags: [shipping:zones] })`.
 */
export async function enumerateShippingRates(address: ShippingRateAddress, itemsTotal: number): Promise<ShippingRateOption[]> {
    const key = CacheKeys.shipping.rates(currentTenantId(), {
        country: address.country,
        regionId: address.regionId,
        postcode: address.postcode,
        itemsTotalBucket: bucketShippingTotal(itemsTotal),
    });
    return cache.getOrSet({
        key,
        ttl: "5m",
        grace: undefined,
        tags: [CacheTags.shippingZones(currentTenantId())],
        factory: async () => {
            const zone = await resolveZone(address);
            if (!zone) return [];

            const rows = await currentTrx()
                .from("shipping_zone_methods as szm")
                .innerJoin("shipping_methods as sm", "sm.id", "szm.method_id")
                .where("szm.zone_id", Number(zone.id))
                .where("szm.enabled", true)
                .select(
                    "szm.id as id",
                    "szm.title_override as title_override",
                    "szm.settings as settings",
                    "szm.ordering as ordering",
                    "sm.code as code",
                    "sm.id as method_id",
                    "sm.title_default as title_default",
                    "sm.delivery_mode as delivery_mode",
                    "sm.carrier_code as carrier_code",
                    "sm.carrier_name as carrier_name",
                    "sm.handling_days as handling_days",
                    "sm.dispatch_cutoff as dispatch_cutoff",
                    "sm.transit_min_days as method_transit_min",
                    "sm.transit_max_days as method_transit_max",
                    "szm.transit_min_days as zone_transit_min",
                    "szm.transit_max_days as zone_transit_max",
                )
                .orderBy("szm.ordering", "asc")
                .orderBy("szm.id", "asc");

            const methodIds = [...new Set(rows.map((row) => Number(row.method_id)))];
            const translations =
                methodIds.length === 0
                    ? []
                    : ((await currentTrx()
                          .from("shipping_method_translations")
                          .whereIn("shipping_method_id", methodIds)
                          .select("shipping_method_id", "locale", "title", "description")) as TranslationRow[]);

            const options: ShippingRateOption[] = [];
            for (const row of rows) {
                const settings = parseSettings(row.settings);
                const resolved = resolveMethodCost(row.code, settings, itemsTotal);
                if (!resolved) continue;
                const mode: DeliveryMode = isDeliveryMode(row.delivery_mode) ? row.delivery_mode : "carrier";
                const text = localizedTexts(row, mode, translations);
                const zoneHasTransit = row.zone_transit_min !== null || row.zone_transit_max !== null;
                options.push({
                    id: Number(row.id),
                    methodCode: row.code,
                    methodId: Number(row.method_id),
                    title: text.titles.fa ?? (row.title_default as string),
                    titles: text.titles,
                    descriptions: text.descriptions,
                    deliveryMode: mode,
                    carrierCode: row.carrier_code ?? null,
                    carrierName: row.carrier_name ?? null,
                    handlingDays: Number(row.handling_days ?? 0),
                    dispatchCutoff: row.dispatch_cutoff ?? null,
                    transitMinDays: toNullableInt(zoneHasTransit ? row.zone_transit_min : row.method_transit_min),
                    transitMaxDays: toNullableInt(zoneHasTransit ? row.zone_transit_max : row.method_transit_max),
                    cost: resolved.cost,
                    taxable: resolved.taxable,
                    zoneId: Number(zone.id),
                });
            }
            return options;
        },
    });
}

interface TranslationRow {
    shipping_method_id: number | string;
    locale: string;
    title: string;
    description: string | null;
}

/**
 * Titles + descriptions per locale for one zone-method row: the registry default for its mode /
 * carrier (so a method never shows a raw type like "Flat rate"), overlaid by the merchant's
 * translations, overlaid by the zone's `title_override` (which applies to every locale).
 */
function localizedTexts(
    row: {
        method_id: number | string;
        code: string;
        carrier_code: string | null;
        carrier_name: string | null;
        title_override: string | null;
        title_default: string | null;
    },
    mode: DeliveryMode,
    translations: TranslationRow[],
): { titles: Record<string, string>; descriptions: Record<string, string> } {
    const fallback = defaultMethodTitle({ code: row.code, mode, carrierCode: row.carrier_code, carrierName: row.carrier_name });
    const titles: Record<string, string> = { fa: legacyTitle(row.title_default) ?? fallback.fa, en: fallback.en };
    const descriptions: Record<string, string> = {};
    for (const translation of translations) {
        if (Number(translation.shipping_method_id) !== Number(row.method_id)) continue;
        if (translation.title?.trim()) titles[translation.locale] = translation.title;
        if (translation.description?.trim()) descriptions[translation.locale] = translation.description;
    }
    const override = typeof row.title_override === "string" && row.title_override.trim() ? row.title_override : null;
    if (override) for (const locale of Object.keys(titles)) titles[locale] = override;
    return { titles, descriptions };
}

/** A pre-translation `title_default`, unless it is a raw method type such as "Flat rate". */
export function legacyTitle(value: string | null | undefined): string | null {
    const title = value?.trim();
    if (!title) return null;
    return RAW_METHOD_TITLES.has(title.toLowerCase()) ? null : title;
}

const RAW_METHOD_TITLES = new Set(["flat rate", "flat_rate", "free shipping", "free_shipping", "local pickup", "local_pickup"]);

function toNullableInt(value: unknown): number | null {
    if (value === null || value === undefined) return null;
    const n = Number(value);
    return Number.isFinite(n) ? Math.trunc(n) : null;
}

/** A rate as a shopper sees it in one locale: localized title + description, who delivers, when it arrives. */
export interface RatePresentation {
    title: string;
    description: string | null;
    deliveryMode: DeliveryMode;
    carrier: { code: string; name: string } | null;
    estimate: DeliveryEstimate | null;
}

/** The text of a locale map: `locale`, then fa, then en, then anything. */
function pickLocale(map: Record<string, string>, locale: string): string | null {
    return map[locale] ?? map.fa ?? map.en ?? Object.values(map)[0] ?? null;
}

/**
 * Present an enumerated rate for `locale` at `now` against the shop's dispatch calendar. Not cached:
 * the estimate moves with the clock (cutoff, day change), while the enumeration itself is cached.
 */
export function presentRate(option: ShippingRateOption, locale: string, calendar: ShopCalendar, now: DateTime): RatePresentation {
    const mode = option.deliveryMode ?? "carrier";
    const carrierName = carrierDisplayName(option.carrierCode ?? null, option.carrierName ?? null, locale);
    return {
        title: pickLocale(option.titles ?? {}, locale) ?? option.title,
        description: pickLocale(option.descriptions ?? {}, locale),
        deliveryMode: mode,
        carrier: option.carrierCode && carrierName ? { code: option.carrierCode, name: carrierName } : null,
        estimate: computeDeliveryEstimate(
            {
                mode,
                handlingDays: option.handlingDays ?? 0,
                dispatchCutoff: option.dispatchCutoff ?? null,
                transitMinDays: option.transitMinDays ?? null,
                transitMaxDays: option.transitMaxDays ?? null,
            },
            calendar,
            now,
        ),
    };
}

function bucketShippingTotal(itemsTotal: number): string {
    return bucketMinor(itemsTotal, SHIPPING_TOTAL_BUCKET_MINOR);
}

/**
 * Look up a single rate by id and confirm it's eligible for `address` + `itemsTotal`. Used by
 * `POST /cart/shipping-rate` to validate the selection before saving it on the cart. Returns the
 * option when valid; returns `null` when the rate is disabled, belongs to a different zone, or
 * fails its min-amount check.
 */
export async function findEligibleRate(
    address: ShippingRateAddress,
    shippingZoneMethodId: number,
    itemsTotal: number,
): Promise<ShippingRateOption | null> {
    const eligible = await enumerateShippingRates(address, itemsTotal);
    return eligible.find((option) => option.id === shippingZoneMethodId) ?? null;
}

async function resolveZone(address: ShippingRateAddress): Promise<ShippingZone | null> {
    const regionCode = address.regionId === null ? null : await loadRegionCode(address.regionId);
    return matchShippingZone({
        country: address.country.toUpperCase(),
        regionCode,
        postcode: address.postcode,
        continent: null,
    });
}

async function loadRegionCode(regionId: number): Promise<string | null> {
    const region = await Region.find(regionId);
    return region?.code ?? null;
}

interface ResolvedMethodCost {
    cost: number;
    taxable: boolean;
}

/**
 * Translate a method's settings JSONB into a final delivered cost given the cart's running items
 * total. Returns `null` when the method is conditionally unavailable (e.g. `free_shipping` whose
 * `min_amount` is not met) so the enumerator filters it out cleanly. The default `taxable=true`
 * matches the Woo convention — operators flip it off through `taxable: false` in the settings
 * blob; the cart respects the shipping tax line only when `tax_rates.applies_to_shipping=true`.
 */
function resolveMethodCost(code: string, settings: Record<string, unknown>, itemsTotal: number): ResolvedMethodCost | null {
    const taxable = settings.taxable === undefined ? true : Boolean(settings.taxable);
    if (code === "free_shipping") {
        const minAmount = toNumber(settings.min_amount, 0);
        if (itemsTotal < minAmount) return null;
        return { cost: 0, taxable };
    }
    const cost = toNumber(settings.cost, 0);
    return { cost, taxable };
}

function parseSettings(raw: unknown): Record<string, unknown> {
    if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
    if (typeof raw === "string") {
        try {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
        } catch {
            return {};
        }
    }
    return {};
}

function toNumber(value: unknown, fallback: number): number {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string") {
        const parsed = Number.parseFloat(value);
        if (Number.isFinite(parsed)) return parsed;
    }
    return fallback;
}
