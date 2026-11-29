import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import ProductAlert, { PRODUCT_ALERT_STATUSES, PRODUCT_ALERT_TYPES } from "#models/product_alert";

/** Alert subscriptions on one product (admin product page). The product scope is pre-applied in the controller. */
export const adminProductAlertsView = createTableView({
    model: ProductAlert,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        variation_id: { type: "bigint", filterable: true, orderable: false },
        type: { type: "enum", values: PRODUCT_ALERT_TYPES, filterable: true, orderable: false },
        status: { type: "enum", values: PRODUCT_ALERT_STATUSES, filterable: true, orderable: false },
        created_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [
        ["created_at", "desc"],
        ["id", "desc"],
    ],
});

export type AdminProductAlertsViewQuery = InferTableViewQuery<typeof adminProductAlertsView>;
