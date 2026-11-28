import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import ShippingZone from "#models/shipping_zone";

/**
 * Admin shipping-zones list. The fallback zone sorts last (it only catches addresses no other zone
 * matches), the rest by name.
 */
export const adminShippingZonesView = createTableView({
    model: ShippingZone,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        name: { type: "string", filterable: true, orderable: true },
        is_fallback: { type: "boolean", filterable: true, orderable: true },
    },
    defaultSort: [
        ["is_fallback", "asc"],
        ["name", "asc"],
        ["id", "asc"],
    ],
});

export type AdminShippingZonesViewQuery = InferTableViewQuery<typeof adminShippingZonesView>;
