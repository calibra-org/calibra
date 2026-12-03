import { test } from "@japa/runner";

import { applyTableView, buildFieldIndex } from "#lib/table_view/runtime";
import type { ParsedTableViewQuery, TableView } from "#lib/table_view/types";
import { accountOrderNotesView } from "#table_views/account/order_notes";
import { accountOrdersView } from "#table_views/account/orders";
import { accountReturnsView } from "#table_views/account/returns";
import { accountReviewsView } from "#table_views/account/reviews";
import { adminMessageDeliveriesView } from "#table_views/admin/message_deliveries";
import { adminOrderNotesView } from "#table_views/admin/order_notes";
import { adminPaymentAttemptsView } from "#table_views/admin/payment_attempts";
import { adminProductsView } from "#table_views/admin/products";
import { adminRefundsView } from "#table_views/admin/refunds";
import { adminReturnsView } from "#table_views/admin/returns";
import { adminReviewsView } from "#table_views/admin/reviews";

/**
 * The ORDER BY a request without `sort[]` gets, for every list whose default moved off the bare id
 * (imported rows carry their real dates, so id order is not date order) plus the reviews list the
 * owner caught shuffling. Each ends on the primary key, so tied dates keep one order.
 */
const EMPTY: ParsedTableViewQuery = { page: 1, limit: 20, filter: {}, filterOr: {}, sort: {} };

// oxlint-disable-next-line typescript/no-explicit-any -- each view is typed by its own model; the spec only reads its SQL
function orderByOf(view: TableView<any, any>): string {
    const config = view.config;
    const builder = applyTableView(config, buildFieldIndex(config), config.model.query(), EMPTY);
    const sql = builder.toSQL().sql;
    return sql.slice(sql.toLowerCase().indexOf("order by"));
}

const CASES = [
    { name: "admin products", view: adminProductsView, expected: 'order by "products"."created_at" desc, "products"."id" desc' },
    {
        name: "admin reviews",
        view: adminReviewsView,
        expected: 'order by "product_reviews"."created_at" desc, "product_reviews"."id" desc',
    },
    {
        name: "admin returns",
        view: adminReturnsView,
        expected: 'order by "return_requests"."requested_at" desc, "return_requests"."id" desc',
    },
    {
        name: "admin refunds",
        view: adminRefundsView,
        expected: 'order by "order_refunds"."created_at" desc, "order_refunds"."id" desc',
    },
    {
        name: "admin payment attempts",
        view: adminPaymentAttemptsView,
        expected: 'order by "payment_attempts"."created_at" desc, "payment_attempts"."id" desc',
    },
    {
        name: "admin sent messages",
        view: adminMessageDeliveriesView,
        expected: 'order by "message_deliveries"."created_at" desc, "message_deliveries"."id" desc',
    },
    {
        name: "admin order notes",
        view: adminOrderNotesView,
        expected: 'order by "order_notes"."created_at" desc, "order_notes"."id" desc',
    },
    { name: "account orders", view: accountOrdersView, expected: 'order by "orders"."created_at" desc, "orders"."id" desc' },
    {
        name: "account returns",
        view: accountReturnsView,
        expected: 'order by "return_requests"."requested_at" desc, "return_requests"."id" desc',
    },
    {
        name: "account order notes",
        view: accountOrderNotesView,
        expected: 'order by "order_notes"."created_at" desc, "order_notes"."id" desc',
    },
    {
        name: "account reviews",
        view: accountReviewsView,
        expected: 'order by "product_reviews"."created_at" desc, "product_reviews"."id" desc',
    },
];

test.group("TableView | default sorts", () => {
    for (const { name, view, expected } of CASES) {
        test(`${name}: newest first, then the primary key`, ({ assert }) => {
            assert.equal(orderByOf(view), expected);
        });
    }
});
