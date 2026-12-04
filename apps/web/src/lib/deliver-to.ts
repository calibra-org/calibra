import { shopCookieName } from "#/lib/cookie-names";

/**
 * The header's "deliver to" choice, kept in the `raayti_deliver_to` cookie so the server can render
 * the bar, preselect the checkout address and price shipping on the product page without a client
 * round trip. A signed-in shopper picks a saved address (`addressId`); a guest picks a province and
 * a city. Only ids and the city's display name are stored — no street address in a cookie.
 */
export interface DeliverTo {
    addressId: string | null;
    regionId: number | null;
    cityId: number | null;
    cityName: string | null;
}

export const DELIVER_TO_COOKIE = shopCookieName("raayti_deliver_to");

const EMPTY: DeliverTo = { addressId: null, regionId: null, cityId: null, cityName: null };

function positiveInt(value: unknown): number | null {
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Parse the cookie value; anything malformed reads as "nothing chosen". */
export function parseDeliverTo(raw: string | null | undefined): DeliverTo {
    if (!raw) return EMPTY;
    try {
        const data = JSON.parse(decodeURIComponent(raw)) as Record<string, unknown>;
        const addressId = data.a === undefined || data.a === null ? null : String(data.a).slice(0, 24);
        const cityName = typeof data.n === "string" ? data.n.slice(0, 80) : null;
        return {
            addressId: addressId && /^\d+$/.test(addressId) ? addressId : null,
            regionId: positiveInt(data.r),
            cityId: positiveInt(data.c),
            cityName: cityName && cityName.trim() !== "" ? cityName : null,
        };
    } catch {
        return EMPTY;
    }
}

/** Serialize for the cookie (compact keys). */
export function serializeDeliverTo(value: DeliverTo): string {
    return encodeURIComponent(
        JSON.stringify({
            ...(value.addressId ? { a: value.addressId } : {}),
            ...(value.regionId ? { r: value.regionId } : {}),
            ...(value.cityId ? { c: value.cityId } : {}),
            ...(value.cityName ? { n: value.cityName } : {}),
        }),
    );
}

/** True when the shopper has chosen anything at all. */
export function hasDeliverTo(value: DeliverTo): boolean {
    return value.addressId !== null || value.regionId !== null;
}
