"use server";

import { refresh } from "next/cache";

import { type ActionResult, fail, ok } from "#/actions/result";
import { getCities, type Region } from "#/lib/data";
import { setDeliverTo } from "#/lib/session";

/** The cities of a province, for the smart address form and the deliver-to picker. */
export async function loadCities(regionId: number): Promise<ActionResult<Region[]>> {
    if (!Number.isSafeInteger(regionId) || regionId <= 0) return ok([]);
    try {
        return ok(await getCities(regionId));
    } catch (error) {
        return fail(error);
    }
}

/**
 * Remember where the shopper wants delivery: a saved address (signed in) or a province + city
 * (guest). The header bar, the product page's shipping line and checkout's preselection read it.
 */
export async function chooseDeliverTo(
    input: { addressId: string } | { regionId: number; cityId: number | null; cityName: string | null },
): Promise<ActionResult<null>> {
    if ("addressId" in input) {
        await setDeliverTo({ addressId: input.addressId, regionId: null, cityId: null, cityName: null });
    } else {
        await setDeliverTo({ addressId: null, regionId: input.regionId, cityId: input.cityId, cityName: input.cityName });
    }
    refresh();
    return ok(null);
}
