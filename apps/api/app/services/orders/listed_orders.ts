/**
 * Which orders count as orders (`docs/invoices.md` §4.2): every order except one made from a sales
 * invoice that is not paid yet. The pay click builds that order so the payment engine has something
 * to pay against, but until the money arrives it is an offer, not a sale, and no list, count or
 * summary may show it. `orders` must be the table's name (or alias) in the query.
 */
export const ORDER_LISTED_SQL = "NOT (orders.created_via = 'sales_invoice' AND orders.date_paid_at IS NULL)";
