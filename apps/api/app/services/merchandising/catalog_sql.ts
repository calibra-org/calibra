/**
 * SQL fragments the product listing and the collection rules share, so a filter, a sort and the
 * `effective_price` / `on_sale` / `deal` a card shows always agree with `resolvePrice()`.
 *
 * All of them correlate on `products.id` and read `deals` on the request transaction (RLS scopes
 * them to the shop). `now()` is the transaction's clock, the same instant for the whole query.
 */

/** A deal row `d` that prices right now: switched on, inside `[starts_at, ends_at)`, cap not used up. */
export const LIVE_DEAL_SQL =
    "d.product_id = products.id AND d.is_active AND d.starts_at <= now() AND d.ends_at > now() AND (d.quantity_cap IS NULL OR d.quantity_sold < d.quantity_cap)";

/** The product has a live deal (product-wide or on any variation). */
export const HAS_LIVE_DEAL_SQL = `EXISTS (SELECT 1 FROM deals d WHERE ${LIVE_DEAL_SQL})`;

/** The headline deal price — the product-wide deal first, else the cheapest variation deal (`pickDeal(…, "any")`). */
export const HEADLINE_DEAL_PRICE_SQL = `(SELECT d.deal_price FROM deals d WHERE ${LIVE_DEAL_SQL} ORDER BY (d.variation_id IS NOT NULL), d.deal_price, d.id LIMIT 1)`;

/** The admin's drag-and-drop rank of the product's live deal (the `/deals` default order). */
export const DEAL_POSITION_SQL = `(SELECT MIN(d.position) FROM deals d WHERE ${LIVE_DEAL_SQL})`;

/** When the product's live deal ends (the "ending soonest" sort). */
export const DEAL_ENDS_AT_SQL = `(SELECT MIN(d.ends_at) FROM deals d WHERE ${LIVE_DEAL_SQL})`;

/**
 * A product's sale is live: a sale price AND now inside its window (an open end counts as open) —
 * the same rule as `resolvePrice()`. A sale price whose window ended is not a sale.
 */
export const SALE_ACTIVE_SQL =
    "(products.sale_price IS NOT NULL AND (products.sale_starts_at IS NULL OR products.sale_starts_at <= now()) AND (products.sale_ends_at IS NULL OR products.sale_ends_at >= now()))";

/** On sale for the shopper: a live deal or a live sale price (a deal counts as a sale item). */
export const ON_SALE_SQL = `(${SALE_ACTIVE_SQL} OR ${HAS_LIVE_DEAL_SQL})`;

/** The price a shopper pays right now: live deal → live sale → regular. */
export const CURRENT_PRICE_SQL = `COALESCE(${HEADLINE_DEAL_PRICE_SQL}, CASE WHEN ${SALE_ACTIVE_SQL} THEN products.sale_price ELSE products.regular_price END)`;

/**
 * The denormalized current price (`products.current_price`, stamped by triggers on every price and
 * deal write and re-stamped each minute at time boundaries; migration `1750015000000`). Sorts and
 * range filters use it: an index instead of a correlated subquery per row, at the cost of being up to
 * a minute behind a sale or deal opening / closing on its own. Cards still price through
 * `resolvePrice()`.
 */
export const LISTED_PRICE_SQL = "products.current_price";

/** {@link DISCOUNT_PERCENT_SQL} on the denormalized price. */
export const LISTED_DISCOUNT_PERCENT_SQL = `(CASE WHEN products.regular_price > 0 THEN FLOOR((products.regular_price - ${LISTED_PRICE_SQL}) * 100.0 / products.regular_price) ELSE 0 END)`;

/** Whole-percent discount of the current price against the regular price (0 when not discounted). */
export const DISCOUNT_PERCENT_SQL = `(CASE WHEN products.regular_price > 0 THEN FLOOR((products.regular_price - ${CURRENT_PRICE_SQL}) * 100.0 / products.regular_price) ELSE 0 END)`;
