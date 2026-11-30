import { DateTime } from "luxon";

import Deal from "#models/deal";
import type Product from "#models/product";

let position = 0;

/**
 * Create a deal row directly (no admin validation): live now for a day by default, uncapped, no
 * per-order limit. Override any column; pass `variationId` for a variation deal.
 */
export async function createDeal(
    product: Product | { id: bigint | number },
    overrides: Partial<{
        variationId: number | null;
        dealPrice: number;
        startsAt: DateTime;
        endsAt: DateTime;
        quantityCap: number | null;
        quantitySold: number;
        perOrderLimit: number | null;
        isActive: boolean;
        position: number;
    }> = {},
): Promise<Deal> {
    position += 1;
    return Deal.create({
        productId: product.id,
        variationId: overrides.variationId ?? null,
        dealPrice: overrides.dealPrice ?? 500_000,
        startsAt: overrides.startsAt ?? DateTime.utc().minus({ hours: 1 }),
        endsAt: overrides.endsAt ?? DateTime.utc().plus({ days: 1 }),
        quantityCap: overrides.quantityCap ?? null,
        quantitySold: overrides.quantitySold ?? 0,
        perOrderLimit: overrides.perOrderLimit ?? null,
        isActive: overrides.isActive ?? true,
        position: overrides.position ?? position,
    });
}
