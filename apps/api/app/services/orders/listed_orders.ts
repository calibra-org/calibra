/**
 * Which orders count as orders (`docs/invoices.md` §4.2): every order except one made from a sales
 * invoice that is not paid yet. The pay click builds that order so the payment engine has something
 * to pay against, but until the money arrives it is an offer, not a sale, and no list, count or
 * summary may show it.
 *
 * Every query that lists, counts or summarises orders carries the predicate:
 * `Order.query().apply(listedOrders)` for Lucid, {@link ORDER_LISTED_SQL} (or {@link orderListedSql}
 * for an aliased table) for SQL text and knex builders. The lint rule `raayti/orders-listed-scope`
 * fails a controller or service that reads `orders` without it.
 */
export function orderListedSql(alias: string): string {
    return `NOT (${alias}.created_via = 'sales_invoice' AND ${alias}.date_paid_at IS NULL)`;
}

/** The predicate for a query whose table is named `orders`. */
export const ORDER_LISTED_SQL = orderListedSql("orders");

/** The predicate for `orders o`, the alias most reports use. */
export const ORDER_LISTED_O_SQL = orderListedSql("o");

/** Lucid form: `Order.query().apply(listedOrders)` (the `listed` scope of the `Order` model). */
export function listedOrders(scopes: { listed: () => unknown }): void {
    scopes.listed();
}
