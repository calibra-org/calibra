"use server";

import { refresh } from "next/cache";

import { type ActionResult, ok } from "#/actions/result";
import { type DeliverTo, serializeDeliverTo } from "#/lib/deliver-to";
import { deliverTo, setDeliverTo } from "#/lib/session";

/**
 * Remember where the shopper wants delivery: a saved address (signed in) or a province + city
 * (guest). The header bar, the product page's shipping line and checkout's preselection read it,
 * so a change re-renders the page. Choosing what is already remembered (checkout re-picking the
 * preselected address) writes nothing and re-renders nothing. Cities are read through
 * `GET /api/regions/{id}/cities`, not an action.
 */
export async function chooseDeliverTo(
    input: { addressId: string } | { regionId: number; cityId: number | null; cityName: string | null },
): Promise<ActionResult<null>> {
    const next: DeliverTo =
        "addressId" in input
            ? { addressId: input.addressId, regionId: null, cityId: null, cityName: null }
            : { addressId: null, regionId: input.regionId, cityId: input.cityId, cityName: input.cityName };
    if (serializeDeliverTo(next) === serializeDeliverTo(await deliverTo())) return ok(null);
    await setDeliverTo(next);
    refresh();
    return ok(null);
}
