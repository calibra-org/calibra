import "server-only";
import { preselectAddress } from "#/lib/address";
import { type CustomerAddress, getAddresses, getMe, getRegions, getShippingEstimate } from "#/lib/data";
import { fastestEstimate } from "#/lib/delivery-estimate";
import { deliverTo } from "#/lib/session";

/** The earliest bookable delivery window of any rate. */
export interface EarliestSlot {
    date: string;
    starts_at: string;
    ends_at: string;
}

/**
 * The product page's delivery estimate, template-agnostic:
 * - `choose`: no destination yet (ask for the deliver-to choice);
 * - `unavailable`: the shop doesn't deliver there right now;
 * - `ok`: the cheapest rate for an order of `amount` (0 = free) and the earliest slot, if any.
 */
export type ShippingEstimateModel =
    | { kind: "choose" }
    | { kind: "unavailable"; place: string }
    | {
          kind: "ok";
          place: string;
          minCost: number;
          earliest: EarliestSlot | null;
          /** The quickest carrier delivery estimate (`YYYY-MM-DD` Tehran days) and who delivers it. */
          fastest: { from: string; to: string; carrier: { code: string; name: string } | null } | null;
      };

/**
 * Price delivery of one product (`amount` in minor units) to the shopper's deliver-to choice: a
 * signed-in shopper's preselected address, else a guest's province/city cookie. Same rules as the
 * default template's delivery line; any failure degrades to `null` (the row is hidden).
 */
export async function loadShippingEstimate(amount: number): Promise<ShippingEstimateModel | null> {
    const [me, chosen, regions] = await Promise.all([getMe(), deliverTo(), getRegions()]);
    let addresses: CustomerAddress[] = [];
    if (me) {
        try {
            addresses = await getAddresses();
        } catch {
            addresses = [];
        }
    }
    const address = me ? preselectAddress(addresses, chosen.addressId) : null;
    const regionId = address?.region_id ?? chosen.regionId;
    if (!regionId) return { kind: "choose" };
    const estimate = await getShippingEstimate(regionId, amount);
    if (!estimate) return null;
    const place = address?.city || chosen.cityName || regions.find((r) => r.id === regionId)?.name || "";
    if (!estimate.available || estimate.min_cost === null) return { kind: "unavailable", place };
    const earliest =
        estimate.rates
            .map((rate) => rate.earliest_slot)
            .filter((slot): slot is NonNullable<typeof slot> => slot !== null && slot !== undefined)
            .sort((a, b) => `${a.date}${a.starts_at}`.localeCompare(`${b.date}${b.starts_at}`))[0] ?? null;
    return {
        kind: "ok",
        place,
        minCost: estimate.min_cost,
        earliest: earliest ? { date: earliest.date, starts_at: earliest.starts_at, ends_at: earliest.ends_at } : null,
        fastest: fastestEstimate(estimate.rates),
    };
}
