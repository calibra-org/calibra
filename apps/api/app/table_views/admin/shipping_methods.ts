import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import ShippingMethod from "#models/shipping_method";

/** Admin shipping-method catalog. Tiny per-tenant dataset; sorted by title for the picker. */
export const adminShippingMethodsView = createTableView({
    model: ShippingMethod,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        code: { type: "string", filterable: true, orderable: true },
        title_default: { type: "string", filterable: true, orderable: true },
    },
    defaultSort: [
        ["title_default", "asc"],
        ["id", "asc"],
    ],
});

export type AdminShippingMethodsViewQuery = InferTableViewQuery<typeof adminShippingMethodsView>;
