import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { listCountiesForProvince, resolveCounty } from "#services/iran_county_resolver";
import { normalizeIranText } from "#services/iran_text_normalize";
import { ORDER_LISTED_O_SQL } from "#services/orders/listed_orders";
import { getOrSetReport } from "#services/reports/report_cache";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import {
    adminRegionalProvinceCodeValidator,
    adminRegionalProvincesValidator,
    adminRegionalProvinceValidator,
} from "#validators/admin/insights_regional_validator";

const DEFAULT_TRAILING_DAYS = 30;
const DEFAULT_TOP_PRODUCTS = 5;
const MAX_TOP_PRODUCT_ROWS = 10;

interface ProvinceAggregateRow {
    region_id: string | number;
    code: string;
    fa_name: string | null;
    en_name: string | null;
    orders_count: string | number;
    revenue_minor: string | number | null;
    customers_count: string | number;
}

interface CityAggregateRow {
    city_raw: string;
    orders_count: string | number;
    revenue_minor: string | number | null;
    customers_count: string | number;
}

interface TopProductRow {
    product_id: string | number;
    name: string | null;
    sku: string | null;
    units: string | number;
    revenue_minor: string | number;
    image_url: string | null;
}

interface NormalizedRange {
    from: Date;
    to: Date;
}

/**
 * Admin → Regional insights. Two read endpoints power the dashboard's Iran map widget:
 *
 *   - `provinces`  — country-mode roll-up. Always returns 31 rows (one per ISO-3166-2:IR
 *                    province), even when a province had no orders in the window. This is
 *                    load-bearing for the heatmap's "zero" category — the client distinguishes
 *                    "no orders" (gray-100) from "few orders" (lightest palette stop).
 *   - `province`   — province-mode drill-down. Carries `top_products`, `cities`, and the
 *                    same totals scoped to the selected `IR-NN` province.
 *
 * Aggregation join is **`orders → order_addresses (kind='shipping') → regions`** so the map
 * reflects WHERE the order shipped, not where the customer happens to live now (an order is a
 * snapshot at purchase time). Status filter mirrors `reports_controller.topProducts` —
 * `('processing','completed')`.
 */
export default class AdminInsightsRegionalController {
    /** GET /api/v1/admin/insights/regional/provinces — country-wide aggregation. */
    async provinces(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminRegionalProvincesValidator);
        const locale = ctx.i18n.locale;
        const range = this.resolveRange(payload.from, payload.to);

        return getOrSetReport(ctx, {
            key: CacheKeys.admin.regionalProvinces(
                currentTenantId(),
                { from: range.from.toISOString(), to: range.to.toISOString(), metric: payload.metric ?? "orders" },
                locale,
            ),
            ttl: "2m",
            grace: "30s",
            tags: [CacheTags.regionalProvinces(currentTenantId())],
            factory: () => this.computeCountry(range, locale),
        });
    }

    /** GET /api/v1/admin/insights/regional/provinces/:code — per-province detail. */
    async province(ctx: HttpContext) {
        const params = await adminRegionalProvinceCodeValidator.validate(ctx.params);
        const payload = await ctx.request.validateUsing(adminRegionalProvinceValidator);
        const locale = ctx.i18n.locale;
        const range = this.resolveRange(payload.from, payload.to);
        const topProductsLimit = payload.top_products ?? DEFAULT_TOP_PRODUCTS;

        const province = await this.findProvinceOr404(params.code);

        return getOrSetReport(ctx, {
            key: CacheKeys.admin.regionalProvinceDetail(
                currentTenantId(),
                params.code,
                {
                    from: range.from.toISOString(),
                    to: range.to.toISOString(),
                    top_products: topProductsLimit,
                },
                locale,
            ),
            ttl: "2m",
            grace: "30s",
            tags: [CacheTags.regionalProvinces(currentTenantId()), CacheTags.regionalProvince(currentTenantId(), params.code)],
            factory: () => this.computeProvince(province, range, locale, topProductsLimit),
        });
    }

    /**
     * Resolve the active window. Both endpoints accept optional ISO `from` / `to` query params;
     * when either is missing the controller defaults to a trailing 30-day Gregorian window so
     * dashboards always have a sensible baseline.
     */
    private resolveRange(rawFrom: Date | undefined, rawTo: Date | undefined): NormalizedRange {
        const now = DateTime.utc();
        const to = rawTo ? DateTime.fromJSDate(rawTo).toUTC() : now;
        const from = rawFrom ? DateTime.fromJSDate(rawFrom).toUTC() : to.minus({ days: DEFAULT_TRAILING_DAYS });
        return { from: from.toJSDate(), to: to.toJSDate() };
    }

    private async findProvinceOr404(code: string): Promise<{ id: bigint | number; code: string }> {
        const { rows } = await currentTrx().rawQuery<{ rows: Array<{ id: string | number; code: string }> }>(
            `SELECT id, code FROM regions WHERE country_code = 'IR' AND parent_id IS NULL AND code = :code LIMIT 1`,
            { code },
        );
        const province = rows[0];
        if (!province) {
            throw new ResourceNotFoundException("region not found", { resource: "regions", code });
        }
        return { id: typeof province.id === "string" ? BigInt(province.id) : province.id, code: province.code };
    }

    private async computeCountry(range: NormalizedRange, locale: string) {
        const { rows } = await currentTrx().rawQuery<{ rows: ProvinceAggregateRow[] }>(
            `
            SELECT
                r.id AS region_id,
                r.code,
                t_fa.name AS fa_name,
                t_en.name AS en_name,
                COALESCE(SUM(CASE WHEN o.status IN ('processing','completed')
                                  AND o.created_at >= :from AND o.created_at < :to
                                  AND o.deleted_at IS NULL AND ${ORDER_LISTED_O_SQL}
                                  THEN 1 ELSE 0 END), 0)::bigint AS orders_count,
                COALESCE(SUM(CASE WHEN o.status IN ('processing','completed')
                                  AND o.created_at >= :from AND o.created_at < :to
                                  AND o.deleted_at IS NULL AND ${ORDER_LISTED_O_SQL}
                                  THEN o.grand_total ELSE 0 END), 0)::bigint AS revenue_minor,
                COUNT(DISTINCT CASE WHEN o.status IN ('processing','completed')
                                    AND o.created_at >= :from AND o.created_at < :to
                                    AND o.deleted_at IS NULL AND ${ORDER_LISTED_O_SQL}
                                    THEN o.customer_id END)::bigint AS customers_count
            FROM regions r
            LEFT JOIN region_translations t_fa ON t_fa.region_id = r.id AND t_fa.locale = 'fa'
            LEFT JOIN region_translations t_en ON t_en.region_id = r.id AND t_en.locale = 'en'
            LEFT JOIN order_addresses oa ON oa.region_id = r.id AND oa.kind = 'shipping'
            LEFT JOIN orders o ON o.id = oa.order_id
            WHERE r.country_code = 'IR' AND r.parent_id IS NULL
            GROUP BY r.id, r.code, t_fa.name, t_en.name
            ORDER BY r.code ASC
            `,
            { from: range.from, to: range.to },
        );

        let totalOrders = 0n;
        let totalRevenue = 0n;
        const data = rows.map((row) => {
            const orders = BigInt(row.orders_count);
            const revenue = BigInt(row.revenue_minor ?? 0);
            const customers = Number(row.customers_count);
            totalOrders += orders;
            totalRevenue += revenue;
            return {
                region_id: Number(row.region_id),
                code: row.code,
                name: { fa: row.fa_name ?? row.code, en: row.en_name ?? row.code },
                orders_count: Number(orders),
                revenue_minor: revenue.toString(),
                customers_count: customers,
            };
        });

        const totalCustomers = await this.fetchDistinctCustomerCount(range);

        return {
            data,
            meta: {
                range: this.serializeRange(range),
                totals: {
                    orders_count: Number(totalOrders),
                    revenue_minor: totalRevenue.toString(),
                    customers_count: totalCustomers,
                },
                locale,
            },
        };
    }

    /**
     * Country-wide `COUNT(DISTINCT customer_id)` for the totals tile. We can't sum the per-province
     * row values — the same customer can ship to two provinces, and naive summing would double-count
     * them — so the totals figure runs a single global aggregate scoped to the same window/status.
     */
    private async fetchDistinctCustomerCount(range: NormalizedRange): Promise<number> {
        const { rows } = await currentTrx().rawQuery<{ rows: Array<{ customers_count: string | number }> }>(
            `
            SELECT COUNT(DISTINCT o.customer_id)::bigint AS customers_count
            FROM orders o
            INNER JOIN order_addresses oa ON oa.order_id = o.id AND oa.kind = 'shipping'
            INNER JOIN regions r ON r.id = oa.region_id AND r.country_code = 'IR' AND r.parent_id IS NULL
            WHERE o.status IN ('processing','completed')
                AND o.created_at >= :from AND o.created_at < :to
                AND o.deleted_at IS NULL AND ${ORDER_LISTED_O_SQL}
                AND o.customer_id IS NOT NULL
            `,
            { from: range.from, to: range.to },
        );
        return Number(rows[0]?.customers_count ?? 0);
    }

    private async computeProvince(
        province: { id: bigint | number; code: string },
        range: NormalizedRange,
        locale: string,
        topProductsLimit: number,
    ) {
        const provinceRow = await this.fetchProvinceRow(province, range);
        const topProducts = await this.fetchTopProductsForProvince(province, range, locale, topProductsLimit);
        const counties = await this.fetchCountiesForProvince(province, range);

        return {
            data: {
                region_id: Number(provinceRow.region_id),
                code: provinceRow.code,
                name: { fa: provinceRow.fa_name ?? provinceRow.code, en: provinceRow.en_name ?? provinceRow.code },
                orders_count: Number(BigInt(provinceRow.orders_count)),
                revenue_minor: BigInt(provinceRow.revenue_minor ?? 0).toString(),
                customers_count: Number(provinceRow.customers_count),
                top_products: topProducts,
                counties,
            },
            meta: {
                range: this.serializeRange(range),
                locale,
            },
        };
    }

    private async fetchProvinceRow(
        province: { id: bigint | number; code: string },
        range: NormalizedRange,
    ): Promise<ProvinceAggregateRow> {
        const { rows } = await currentTrx().rawQuery<{ rows: ProvinceAggregateRow[] }>(
            `
            SELECT
                r.id AS region_id,
                r.code,
                t_fa.name AS fa_name,
                t_en.name AS en_name,
                COALESCE(SUM(CASE WHEN o.status IN ('processing','completed')
                                  AND o.created_at >= :from AND o.created_at < :to
                                  AND o.deleted_at IS NULL AND ${ORDER_LISTED_O_SQL}
                                  THEN 1 ELSE 0 END), 0)::bigint AS orders_count,
                COALESCE(SUM(CASE WHEN o.status IN ('processing','completed')
                                  AND o.created_at >= :from AND o.created_at < :to
                                  AND o.deleted_at IS NULL AND ${ORDER_LISTED_O_SQL}
                                  THEN o.grand_total ELSE 0 END), 0)::bigint AS revenue_minor,
                COUNT(DISTINCT CASE WHEN o.status IN ('processing','completed')
                                    AND o.created_at >= :from AND o.created_at < :to
                                    AND o.deleted_at IS NULL AND ${ORDER_LISTED_O_SQL}
                                    THEN o.customer_id END)::bigint AS customers_count
            FROM regions r
            LEFT JOIN region_translations t_fa ON t_fa.region_id = r.id AND t_fa.locale = 'fa'
            LEFT JOIN region_translations t_en ON t_en.region_id = r.id AND t_en.locale = 'en'
            LEFT JOIN order_addresses oa ON oa.region_id = r.id AND oa.kind = 'shipping'
            LEFT JOIN orders o ON o.id = oa.order_id
            WHERE r.id = :provinceId
            GROUP BY r.id, r.code, t_fa.name, t_en.name
            `,
            { from: range.from, to: range.to, provinceId: province.id.toString() },
        );

        const row = rows[0];
        if (!row) {
            throw new ResourceNotFoundException("region not found", { resource: "regions", code: province.code });
        }
        return row;
    }

    private async fetchTopProductsForProvince(
        province: { id: bigint | number; code: string },
        range: NormalizedRange,
        locale: string,
        limit: number,
    ): Promise<
        Array<{
            product_id: number;
            name: string;
            sku: string | null;
            units: number;
            revenue_minor: string;
            image_url: string | null;
        }>
    > {
        const { rows } = await currentTrx().rawQuery<{ rows: TopProductRow[] }>(
            `
            WITH agg AS (
                SELECT
                    li.product_id,
                    SUM(li.quantity)::int AS units,
                    SUM(li.total)::bigint AS revenue_minor,
                    MAX(li.name_snapshot) AS snapshot_name,
                    MAX(li.sku_snapshot) AS sku
                FROM order_line_items li
                INNER JOIN orders o ON o.id = li.order_id
                INNER JOIN order_addresses oa ON oa.order_id = o.id AND oa.kind = 'shipping'
                WHERE o.deleted_at IS NULL AND ${ORDER_LISTED_O_SQL}
                    AND o.status IN ('processing','completed')
                    AND o.created_at >= :from AND o.created_at < :to
                    AND oa.region_id = :provinceId
                    AND li.product_id IS NOT NULL
                GROUP BY li.product_id
            ),
            primary_image AS (
                SELECT DISTINCT ON (pi.product_id)
                    pi.product_id,
                    COALESCE(m.attributes->'variants'->'thumbnail'->>'url', m.url) AS image_url
                FROM product_images pi
                INNER JOIN media m ON m.id = pi.media_id
                ORDER BY pi.product_id, pi.position ASC, pi.id ASC
            )
            SELECT
                agg.product_id,
                COALESCE(pt.name, agg.snapshot_name) AS name,
                agg.sku,
                agg.units,
                agg.revenue_minor,
                pi.image_url
            FROM agg
            LEFT JOIN product_translations pt
                ON pt.product_id = agg.product_id AND pt.locale = :locale
            LEFT JOIN primary_image pi
                ON pi.product_id = agg.product_id
            ORDER BY agg.revenue_minor DESC, agg.product_id ASC
            LIMIT :limit
            `,
            {
                from: range.from,
                to: range.to,
                provinceId: province.id.toString(),
                locale,
                limit: Math.min(limit, MAX_TOP_PRODUCT_ROWS),
            },
        );

        return rows.map((row) => ({
            product_id: Number(row.product_id),
            name: row.name ?? "",
            sku: row.sku,
            units: Number(row.units),
            revenue_minor: BigInt(row.revenue_minor).toString(),
            image_url: row.image_url,
        }));
    }

    /**
     * Emits one row per sajaddp county in the province plus any unrecognised snapshot rows.
     * Each known county gets its order/revenue totals (zero when no orders fell into it) so
     * the sidebar can render the full scrollable list — same shape as the country view's
     * "always 31 rows" guarantee. Unknown snapshot text appended at the end as
     * `matched: false` for data-hygiene visibility.
     *
     * `MAX_COUNTY_ROWS` is intentionally NOT applied — the operator scrolls the whole list.
     */
    private async fetchCountiesForProvince(
        province: { id: bigint | number; code: string },
        range: NormalizedRange,
    ): Promise<
        Array<{
            name: { fa: string; en: string | null };
            orders_count: number;
            revenue_minor: string;
            customers_count: number;
            matched: boolean;
        }>
    > {
        const rawCities = await this.fetchRawCityAggregates(province, range);

        type MergedCounty = {
            name: { fa: string; en: string | null };
            orders_count: number;
            revenue_minor: bigint;
            customers_count: number;
            matched: boolean;
        };
        /** Pre-seed every county with zeroed totals so the response always lists every county. */
        const merged = new Map<string, MergedCounty>();
        for (const county of listCountiesForProvince(province.code)) {
            merged.set(`county:${county.fa}`, {
                name: { fa: county.fa, en: null },
                orders_count: 0,
                revenue_minor: 0n,
                customers_count: 0,
                matched: true,
            });
        }

        for (const row of rawCities) {
            const orders = Number(row.orders_count);
            const revenue = BigInt(row.revenue_minor ?? 0);
            const customers = Number(row.customers_count);
            const resolved = resolveCounty(row.city_raw);
            const slot = resolved ? `county:${resolved.countyFa}` : `raw:${normalizeIranText(row.city_raw) || row.city_raw}`;
            const existing = merged.get(slot);
            if (existing) {
                existing.orders_count += orders;
                existing.revenue_minor += revenue;
                /**
                 * Two raw-city aggregate rows that resolve to the same county can share a
                 * customer (one shipped a parcel to City A and another to City B inside the
                 * same county). The per-row `COUNT(DISTINCT)` runs at city granularity, so
                 * summing here is an upper bound, not exact — but order-of-magnitude tells the
                 * operator what they need without a second roundtrip per province.
                 */
                existing.customers_count += customers;
                continue;
            }
            if (resolved) {
                merged.set(slot, {
                    name: { fa: resolved.countyFa, en: null },
                    orders_count: orders,
                    revenue_minor: revenue,
                    customers_count: customers,
                    matched: true,
                });
            } else {
                merged.set(slot, {
                    name: { fa: row.city_raw, en: null },
                    orders_count: orders,
                    revenue_minor: revenue,
                    customers_count: customers,
                    matched: false,
                });
            }
        }

        return [...merged.values()]
            .sort((a, b) => {
                /** Non-zero rows first, then matched zeros, then unmatched fallbacks. */
                const aValue = a.orders_count;
                const bValue = b.orders_count;
                if (aValue !== bValue) return bValue - aValue;
                if (a.matched !== b.matched) return a.matched ? -1 : 1;
                return a.name.fa.localeCompare(b.name.fa, "fa");
            })
            .map((row) => ({
                name: row.name,
                orders_count: row.orders_count,
                revenue_minor: row.revenue_minor.toString(),
                customers_count: row.customers_count,
                matched: row.matched,
            }));
    }

    private async fetchRawCityAggregates(
        province: { id: bigint | number; code: string },
        range: NormalizedRange,
    ): Promise<CityAggregateRow[]> {
        const { rows } = await currentTrx().rawQuery<{ rows: CityAggregateRow[] }>(
            `
            SELECT
                MIN(oa.city) AS city_raw,
                COUNT(o.id)::bigint AS orders_count,
                COALESCE(SUM(o.grand_total), 0)::bigint AS revenue_minor,
                COUNT(DISTINCT o.customer_id)::bigint AS customers_count
            FROM order_addresses oa
            INNER JOIN orders o ON o.id = oa.order_id
            WHERE oa.kind = 'shipping'
                AND oa.region_id = :provinceId
                AND o.status IN ('processing','completed')
                AND o.created_at >= :from AND o.created_at < :to
                AND o.deleted_at IS NULL AND ${ORDER_LISTED_O_SQL}
                AND length(trim(coalesce(oa.city, ''))) > 0
            GROUP BY lower(trim(oa.city))
            ORDER BY orders_count DESC
            LIMIT 50
            `,
            { from: range.from, to: range.to, provinceId: province.id.toString() },
        );

        return rows;
    }

    private serializeRange(range: NormalizedRange): { from: string; to: string } {
        return { from: range.from.toISOString(), to: range.to.toISOString() };
    }
}
