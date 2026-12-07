import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";

import type Order from "#models/order";
import Region from "#models/region";
import { foldSearchText } from "#services/search/text";

/**
 * The `province` filter of the admin orders list: which provinces a value names, and the orders whose
 * ship-to address (the shipping address, else the billing one, as the list row shows it) lies in one.
 *
 * A value is a region id, a region code (`IR-24`) or a province name in any language (Persian or
 * English, folded, with or without «استان»). Only top-level regions are provinces.
 */

const PROVINCE_PREFIX = /^(استان|province of)\s+/;

function foldName(value: string): string {
    return foldSearchText(value)
        .replace(PROVINCE_PREFIX, "")
        .replace(/\s+province$/, "");
}

/** The ids of the provinces `value` names; empty when it names none. */
export async function resolveProvinceIds(value: string): Promise<number[]> {
    const raw = value.trim();
    if (raw.length === 0) return [];
    const regions = await Region.query().whereNull("parent_id").preload("translations");
    const asId = /^\d+$/.test(raw) ? Number(raw) : null;
    const code = raw.toUpperCase();
    const name = foldName(raw);
    const ids = new Set<number>();
    for (const region of regions) {
        const id = Number(region.id);
        if (asId === id || region.code.toUpperCase() === code) ids.add(id);
        else if (region.translations.some((translation) => foldName(translation.name) === name)) ids.add(id);
    }
    return [...ids];
}

/** Narrow `builder` to orders shipped to one of `regionIds` (none → no orders). */
export function whereShipToProvince(builder: ModelQueryBuilderContract<typeof Order>, regionIds: number[]): void {
    if (regionIds.length === 0) {
        builder.whereRaw("false");
        return;
    }
    builder.whereIn("orders.id", (sub) =>
        sub
            .select("a.order_id")
            .from("order_addresses as a")
            .whereIn("a.region_id", regionIds)
            .where((kind) =>
                kind
                    .where("a.kind", "shipping")
                    .orWhere((billing) =>
                        billing
                            .where("a.kind", "billing")
                            .whereNotExists((shipping) =>
                                shipping
                                    .select(1)
                                    .from("order_addresses as s")
                                    .whereRaw("s.order_id = a.order_id")
                                    .where("s.kind", "shipping"),
                            ),
                    ),
            ),
    );
}
