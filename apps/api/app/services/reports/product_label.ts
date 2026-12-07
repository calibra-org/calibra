import i18nManager from "@adonisjs/i18n/services/main";

/**
 * How a report row names a product it aggregates from order lines, so every leaderboard agrees and
 * no row ever goes out without a name.
 *
 * The name is the product's translation in the request locale, else its translation in the shop's
 * default locale (Persian), else any non-blank translation, else the name snapshot of the most
 * recent order line (a product whose translations are all gone still sold under that name), else
 * `#<product_id>`. Blank strings count as missing at every step.
 *
 * The SKU is the product's current SKU, else the SKU snapshot of the most recent line that carried
 * one. It stays null only when neither the product nor any of its lines ever had a SKU.
 *
 * The aggregate expressions belong in a `GROUP BY li.product_id` over `order_line_items li` joined
 * to `orders o`; the lateral join and the select expressions read the aggregate as `agg`, with the
 * `:locale` and `:fallbackLocale` bindings.
 */

/** Latest non-blank name snapshot across the grouped lines. */
export const LATEST_NAME_SNAPSHOT_SQL = `(ARRAY_AGG(li.name_snapshot ORDER BY o.created_at DESC, li.id DESC)
    FILTER (WHERE btrim(li.name_snapshot) <> ''))[1]`;

/** Latest non-blank SKU snapshot across the grouped lines. */
export const LATEST_SKU_SNAPSHOT_SQL = `(ARRAY_AGG(li.sku_snapshot ORDER BY o.created_at DESC, li.id DESC)
    FILTER (WHERE li.sku_snapshot IS NOT NULL AND btrim(li.sku_snapshot) <> ''))[1]`;

/** Lateral join `tr(name)`: the best non-blank translation of `agg.product_id`. */
export const PRODUCT_NAME_LATERAL_SQL = `LEFT JOIN LATERAL (
    SELECT pt.name
    FROM product_translations pt
    WHERE pt.product_id = agg.product_id AND btrim(pt.name) <> ''
    ORDER BY (pt.locale = :locale) DESC, (pt.locale = :fallbackLocale) DESC, pt.locale ASC
    LIMIT 1
) tr ON true`;

/** The row's name, given `tr` from {@link PRODUCT_NAME_LATERAL_SQL} and `agg.snapshot_name`. */
export const PRODUCT_NAME_SQL = `COALESCE(tr.name, agg.snapshot_name, '#' || agg.product_id::text)`;

/** The row's SKU, given a `products p` join and `agg.snapshot_sku`. */
export const PRODUCT_SKU_SQL = `COALESCE(NULLIF(btrim(p.sku), ''), agg.snapshot_sku)`;

/** The shop's default content locale, the second choice for a product name. */
export function fallbackLocale(): string {
    return i18nManager.defaultLocale;
}
