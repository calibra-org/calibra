import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import { CacheKeys, CacheTags } from "#services/cache_keys";
import {
    computeCategoriesTable,
    computeCouponsTable,
    computeCouponsWindow,
    computeOrdersTable,
    computeProductsTable,
    computeSalesWindow,
    computeStockCounts,
    computeStockTable,
    STOCK_TABLE_DEFAULT_SORT,
    computeTaxesTable,
    computeTopCategories,
    type LeaderboardWindow,
    type PaginatedRows,
    type StockStatusFilter,
} from "#services/reports/analytics_service";
import { computeDashboardSummary, type DashboardRange, dashboardWindow } from "#services/reports/dashboard_service";
import { getOrSetReport } from "#services/reports/report_cache";
import {
    type IntervalUnit,
    parseComparePeriod,
    parseReportPeriod,
    periodBounds,
    periodInfo,
    REPORT_TZ,
    type ReportCalendar,
    type ReportPeriod,
    resolveInterval,
} from "#services/reports/report_period";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import {
    adminReportStatsValidator,
    adminDashboardValidator,
    adminReportTableValidator,
    adminStockReportValidator,
    adminTopCategoriesValidator,
    adminTopProductsValidator,
} from "#validators/admin/report_validator";

const DEFAULT_DAYS = 30;
const DEFAULT_LIMIT = 5;
const TABLE_PAGE_LIMIT = 25;
const CSV_ROW_CAP = 10_000;

interface TopProductRow {
    product_id: string | number;
    name: string;
    sku: string | null;
    units: string | number;
    revenue: string | number;
}

/**
 * Admin reports — narrow, dashboard-shaped aggregations powering the `/analytics` section. These do
 * not replace a full BI surface; they exist so the React Query hooks hit dedicated cached endpoints
 * instead of reaggregating raw order lists in the browser.
 *
 * Sales math lives in {@link "#services/reports/analytics_service"} so every report agrees on what
 * gross / net / total sales mean. Every window is a range of shop days, both ends inclusive, read in
 * Tehran time ({@link "#services/reports/report_period"}); cache keys carry the normalized days, the
 * interval and the calendar, so two spellings of one window share a slot and two windows never do. Numeric returns are coerced into JS `number`s because pg's bigint
 * stringifies by default; the dashboard's revenue / unit numbers live well below 2^53.
 *
 * Every cached read goes through {@link getOrSetReport}: `?fresh=1` recomputes and replaces the
 * entry, at most once per key every ten seconds (the Analytics refresh button).
 */
export default class AdminReportsController {
    /**
     * The dashboard's numbers in one read: today's KPIs with their deltas and sparklines, the sales
     * trend against the previous period, the status mix, the fulfilment metrics and the top products
     * (see {@link computeDashboardSummary}). Short-lived cache: "today" must feel live, so one minute
     * and a short grace; the key carries the shop day, so midnight starts a fresh slot.
     */
    async dashboard(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminDashboardValidator);
        const days = (payload.days ?? 14) as DashboardRange;
        const locale = ctx.i18n.locale;
        const tenantId = currentTenantId();
        const today = dashboardWindow(days).today.toISODate();

        const data = await getOrSetReport(ctx, {
            key: CacheKeys.admin.report(tenantId, "dashboard", { days, today }, locale),
            ttl: "1m",
            grace: "30s",
            tags: [CacheTags.adminReports(tenantId), CacheTags.adminCustomers(tenantId), CacheTags.catalogProducts(tenantId)],
            factory: () => computeDashboardSummary(days, locale),
        });
        return { data };
    }

    /**
     * Ranks products by gross revenue over the report window (`date_from` / `date_to`), or the trailing
     * `days` shop days ending today when no window is sent. Only counts orders the merchant has
     * actually fulfilled or is fulfilling (`processing` + `completed`); refunded / cancelled /
     * failed / draft orders are excluded so the chart matches what hit the bank account.
     *
     * Name is resolved from `product_translations` for the request's locale, falling back to the
     * snapshot the order was placed with (so historical bestsellers still render even after the
     * product is renamed or deleted).
     */
    async topProducts(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminTopProductsValidator);
        const window = this.leaderboardWindow(payload);
        const limit = payload.limit ?? DEFAULT_LIMIT;
        const locale = ctx.i18n.locale;

        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(currentTenantId(), "top-products", { ...window.range, limit }, locale),
            ttl: "5m",
            grace: "1h",
            tags: [CacheTags.adminReports(currentTenantId()), CacheTags.catalogProducts(currentTenantId())],
            factory: () => this.computeTopProducts(window, limit, locale),
        });
    }

    /** Top categories by units sold over a trailing window — the Overview leaderboard sibling of {@link topProducts}. */
    async topCategories(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminTopCategoriesValidator);
        const window = this.leaderboardWindow(payload);
        const limit = payload.limit ?? DEFAULT_LIMIT;
        const locale = ctx.i18n.locale;

        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(currentTenantId(), "top-categories", { ...window.range, limit }, locale),
            ttl: "5m",
            grace: "1h",
            tags: [
                CacheTags.adminReports(currentTenantId()),
                CacheTags.catalogProducts(currentTenantId()),
                CacheTags.catalogCategories(currentTenantId()),
            ],
            factory: () => computeTopCategories(window, limit, locale),
        });
    }

    /**
     * Windowed sales statistics — totals + a zero-filled interval series + an optional comparison
     * window. One endpoint backs the Overview, Revenue, Orders, Products, Categories, and Taxes
     * report tiles + charts: they all read the same overall-sales numbers, just different fields.
     */
    async salesStats(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminReportStatsValidator);
        const { period, compare, unit, calendar } = this.statsWindow(payload);
        const locale = ctx.i18n.locale;

        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(
                currentTenantId(),
                "sales-stats",
                this.statsKeyParams(period, compare, unit, calendar),
                locale,
            ),
            ttl: "5m",
            grace: "1h",
            tags: [CacheTags.adminReports(currentTenantId())],
            factory: async () => {
                const current = await computeSalesWindow(period, unit, calendar);
                const comparison = compare ? await computeSalesWindow(compare, unit, calendar) : null;
                return {
                    totals: current.totals,
                    intervals: current.intervals,
                    comparison: comparison ? { totals: comparison.totals, intervals: comparison.intervals } : null,
                    period: periodInfo(period, unit, calendar, compare),
                    generated_at: DateTime.utc().toISO(),
                };
            },
        });
    }

    /** Coupon-usage statistics (discounted orders + amount) for the Coupons report tiles + chart. */
    async couponsStats(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminReportStatsValidator);
        const { period, compare, unit, calendar } = this.statsWindow(payload);
        const locale = ctx.i18n.locale;

        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(
                currentTenantId(),
                "coupons-stats",
                this.statsKeyParams(period, compare, unit, calendar),
                locale,
            ),
            ttl: "5m",
            grace: "1h",
            tags: [CacheTags.adminReports(currentTenantId())],
            factory: async () => {
                const current = await computeCouponsWindow(period, unit, calendar);
                const comparison = compare ? await computeCouponsWindow(compare, unit, calendar) : null;
                return {
                    totals: current.totals,
                    intervals: current.intervals,
                    comparison: comparison ? { totals: comparison.totals, intervals: comparison.intervals } : null,
                    period: periodInfo(period, unit, calendar, compare),
                    generated_at: DateTime.utc().toISO(),
                };
            },
        });
    }

    /** Revenue table — one row per interval bucket, with a window totals footer. */
    async revenueTable(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminReportTableValidator);
        const period = parseReportPeriod(payload.date_from, payload.date_to);
        const unit = resolveInterval(period.days, payload.interval ?? null);
        const calendar = payload.calendar ?? "jalali";
        const locale = ctx.i18n.locale;

        const compute = async () => {
            const win = await computeSalesWindow(period, unit, calendar);
            const rows = win.intervals.map((p) => ({
                date: p.date,
                date_end: p.date_end,
                orders: p.orders,
                gross_sales: p.gross_sales,
                returns: p.returns,
                coupons: p.coupons,
                net_sales: p.net_sales,
                taxes: p.taxes,
                shipping: p.shipping,
                total_sales: p.total_sales,
            }));
            return { rows, totals: win.totals };
        };

        if (payload.format === "csv") {
            const { rows } = await compute();
            return this.csv(ctx, "revenue-report", rows);
        }

        const result = await getOrSetReport(ctx, {
            key: CacheKeys.admin.report(
                currentTenantId(),
                "revenue-table",
                this.tableKeyParams(payload, period, { unit, calendar }),
                locale,
            ),
            ttl: "5m",
            grace: "1h",
            tags: [CacheTags.adminReports(currentTenantId())],
            factory: compute,
        });

        const page = payload.page ?? 1;
        const limit = payload.limit ?? TABLE_PAGE_LIMIT;
        const total = result.rows.length;
        const start = (page - 1) * limit;
        return {
            data: result.rows.slice(start, start + limit),
            meta: { page, limit, total, lastPage: Math.max(1, Math.ceil(total / limit)) },
            totals: result.totals,
        };
    }

    /** Orders table — one row per order (net of its refunds), classified new / returning / guest. */
    async ordersTable(ctx: HttpContext) {
        return this.runTable(ctx, "orders-table", ["date", "items_sold", "net_sales"], "date", (from, to, opts) =>
            computeOrdersTable(
                from,
                to,
                opts.orderBy as "date" | "items_sold" | "net_sales",
                opts.orderDir,
                opts.page,
                opts.limit,
            ),
        );
    }

    /** Products table — per-product units / net sales / orders, with category + stock context. */
    async productsTable(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminReportTableValidator);
        const period = parseReportPeriod(payload.date_from, payload.date_to);
        const { start: from, end: to } = periodBounds(period);
        const locale = ctx.i18n.locale;
        const orderBy = this.pickSort(payload.order_by, ["items_sold", "net_sales", "orders"], "items_sold");
        const orderDir = payload.order_dir ?? "desc";

        const compute = (page: number, limit: number) =>
            computeProductsTable(from, to, {
                q: payload.q,
                categoryId: payload.category_id,
                orderBy: orderBy as "items_sold" | "net_sales" | "orders",
                orderDir,
                page,
                limit,
                locale,
            });

        if (payload.format === "csv") {
            const result = await compute(1, CSV_ROW_CAP);
            return this.csv(ctx, "products-report", result.data as unknown as Record<string, unknown>[]);
        }
        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(
                currentTenantId(),
                "products-table",
                this.tableKeyParams(payload, period, { orderBy, orderDir }),
                locale,
            ),
            ttl: "5m",
            grace: "1h",
            tags: [CacheTags.adminReports(currentTenantId()), CacheTags.catalogProducts(currentTenantId())],
            factory: () => compute(payload.page ?? 1, payload.limit ?? TABLE_PAGE_LIMIT),
        });
    }

    /** Categories table — units / net sales / product count / orders rolled up through the category pivot. */
    async categoriesTable(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminReportTableValidator);
        const period = parseReportPeriod(payload.date_from, payload.date_to);
        const { start: from, end: to } = periodBounds(period);
        const locale = ctx.i18n.locale;
        const orderBy = this.pickSort(payload.order_by, ["items_sold", "net_sales", "orders"], "items_sold");
        const orderDir = payload.order_dir ?? "desc";

        const compute = (page: number, limit: number) =>
            computeCategoriesTable(from, to, {
                orderBy: orderBy as "items_sold" | "net_sales" | "orders",
                orderDir,
                page,
                limit,
                locale,
            });

        if (payload.format === "csv") {
            const result = await compute(1, CSV_ROW_CAP);
            return this.csv(ctx, "categories-report", result.data as unknown as Record<string, unknown>[]);
        }
        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(
                currentTenantId(),
                "categories-table",
                this.tableKeyParams(payload, period, { orderBy, orderDir }),
                locale,
            ),
            ttl: "5m",
            grace: "1h",
            tags: [
                CacheTags.adminReports(currentTenantId()),
                CacheTags.catalogProducts(currentTenantId()),
                CacheTags.catalogCategories(currentTenantId()),
            ],
            factory: () => compute(payload.page ?? 1, payload.limit ?? TABLE_PAGE_LIMIT),
        });
    }

    /** Coupons table — per-coupon order count + amount discounted, with created / expires / type. */
    async couponsTable(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminReportTableValidator);
        const period = parseReportPeriod(payload.date_from, payload.date_to);
        const { start: from, end: to } = periodBounds(period);
        const locale = ctx.i18n.locale;
        const orderBy = this.pickSort(payload.order_by, ["orders", "amount", "code"], "amount");
        const orderDir = payload.order_dir ?? "desc";

        const compute = (page: number, limit: number) =>
            computeCouponsTable(from, to, { orderBy: orderBy as "orders" | "amount" | "code", orderDir, page, limit });

        if (payload.format === "csv") {
            const result = await compute(1, CSV_ROW_CAP);
            return this.csv(ctx, "coupons-report", result.data as unknown as Record<string, unknown>[]);
        }
        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(
                currentTenantId(),
                "coupons-table",
                this.tableKeyParams(payload, period, { orderBy, orderDir }),
                locale,
            ),
            ttl: "5m",
            grace: "1h",
            tags: [CacheTags.adminReports(currentTenantId())],
            factory: () => compute(payload.page ?? 1, payload.limit ?? TABLE_PAGE_LIMIT),
        });
    }

    /** Taxes table — per-rate total / order / shipping tax and the orders that contributed. */
    async taxesTable(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminReportTableValidator);
        const period = parseReportPeriod(payload.date_from, payload.date_to);
        const { start: from, end: to } = periodBounds(period);
        const locale = ctx.i18n.locale;
        const orderBy = this.pickSort(payload.order_by, ["total_tax", "orders", "code"], "total_tax");
        const orderDir = payload.order_dir ?? "desc";

        const compute = (page: number, limit: number) =>
            computeTaxesTable(from, to, { orderBy: orderBy as "total_tax" | "orders" | "code", orderDir, page, limit });

        if (payload.format === "csv") {
            const result = await compute(1, CSV_ROW_CAP);
            return this.csv(ctx, "taxes-report", result.data as unknown as Record<string, unknown>[]);
        }
        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(
                currentTenantId(),
                "taxes-table",
                this.tableKeyParams(payload, period, { orderBy, orderDir }),
                locale,
            ),
            ttl: "5m",
            grace: "1h",
            tags: [CacheTags.adminReports(currentTenantId())],
            factory: () => compute(payload.page ?? 1, payload.limit ?? TABLE_PAGE_LIMIT),
        });
    }

    /**
     * Stock report — current snapshot (no date dimension) of every inventory item with a footer
     * count breakdown. Short TTL because operators expect near-live stock; never used as a checkout
     * stock check (that path is uncached).
     */
    async stockReport(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminStockReportValidator);
        const locale = ctx.i18n.locale;
        const status = this.parseStockStatus(payload.status);
        const orderBy = this.pickSort(payload.order_by, ["stock", "status", "name"], STOCK_TABLE_DEFAULT_SORT.orderBy);
        const orderDir = payload.order_dir ?? STOCK_TABLE_DEFAULT_SORT.orderDir;

        const compute = (page: number, limit: number) =>
            computeStockTable({
                status,
                q: payload.q,
                orderBy: orderBy as "stock" | "status" | "name",
                orderDir,
                page,
                limit,
                locale,
            });

        if (payload.format === "csv") {
            const result = await compute(1, CSV_ROW_CAP);
            return this.csv(ctx, "stock-report", result.data as unknown as Record<string, unknown>[]);
        }
        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(
                currentTenantId(),
                "stock-table",
                {
                    status,
                    q: payload.q ?? null,
                    orderBy,
                    orderDir,
                    page: payload.page ?? 1,
                    limit: payload.limit ?? TABLE_PAGE_LIMIT,
                },
                locale,
            ),
            ttl: "1m",
            grace: "30s",
            tags: [CacheTags.adminReports(currentTenantId()), CacheTags.catalogProducts(currentTenantId())],
            factory: async () => {
                const result = await compute(payload.page ?? 1, payload.limit ?? TABLE_PAGE_LIMIT);
                const counts = await computeStockCounts();
                return { data: result.data, meta: result.meta, counts };
            },
        });
    }

    /* ----------------------------- private helpers ----------------------------- */

    private async runTable(
        ctx: HttpContext,
        scope: string,
        sortable: string[],
        defaultSort: string,
        runner: (
            from: Date,
            to: Date,
            opts: { orderBy: string; orderDir: "asc" | "desc"; page: number; limit: number },
        ) => Promise<PaginatedRows<unknown>>,
    ) {
        const payload = await ctx.request.validateUsing(adminReportTableValidator);
        const period = parseReportPeriod(payload.date_from, payload.date_to);
        const { start: from, end: to } = periodBounds(period);
        const locale = ctx.i18n.locale;
        const orderBy = this.pickSort(payload.order_by, sortable, defaultSort);
        const orderDir = payload.order_dir ?? "desc";

        if (payload.format === "csv") {
            const result = await runner(from, to, { orderBy, orderDir, page: 1, limit: CSV_ROW_CAP });
            return this.csv(ctx, scope, result.data as Record<string, unknown>[]);
        }
        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(
                currentTenantId(),
                scope,
                this.tableKeyParams(payload, period, { orderBy, orderDir }),
                locale,
            ),
            ttl: "5m",
            grace: "1h",
            tags: [CacheTags.adminReports(currentTenantId())],
            factory: () =>
                runner(from, to, { orderBy, orderDir, page: payload.page ?? 1, limit: payload.limit ?? TABLE_PAGE_LIMIT }),
        });
    }

    /** The stats window: the period, its optional comparison, the bucket unit and the calendar months follow. */
    private statsWindow(payload: {
        date_from: string;
        date_to: string;
        interval?: IntervalUnit;
        calendar?: ReportCalendar;
        compare_from?: string;
        compare_to?: string;
    }) {
        const period = parseReportPeriod(payload.date_from, payload.date_to);
        const compare = parseComparePeriod(payload.compare_from, payload.compare_to);
        const unit = resolveInterval(period.days, payload.interval ?? null);
        const calendar: ReportCalendar = payload.calendar ?? "jalali";
        return { period, compare, unit, calendar };
    }

    /**
     * A leaderboard's window: the report window when `date_from` / `date_to` are sent, else the
     * trailing `days` shop days ending today (Tehran), so "30 days" is thirty whole calendar days.
     */
    private leaderboardWindow(payload: { days?: number; date_from?: string; date_to?: string }): LeaderboardWindow {
        let period: ReportPeriod;
        if (payload.date_from !== undefined || payload.date_to !== undefined) {
            period = parseReportPeriod(payload.date_from ?? "", payload.date_to ?? "");
        } else {
            const days = payload.days ?? DEFAULT_DAYS;
            const today = DateTime.now().setZone(REPORT_TZ).startOf("day");
            period = { from: today.minus({ days: days - 1 }).toISODate()!, to: today.toISODate()!, days };
        }
        const { start, end } = periodBounds(period);
        return { start, end, range: { start_date: period.from, end_date: period.to, days: period.days } };
    }

    private parseStockStatus(value: unknown): StockStatusFilter {
        const allowed: StockStatusFilter[] = ["all", "instock", "outofstock", "onbackorder", "lowstock"];
        return allowed.includes(value as StockStatusFilter) ? (value as StockStatusFilter) : "all";
    }

    private pickSort(value: string | undefined, allowed: string[], fallback: string): string {
        return value !== undefined && allowed.includes(value) ? value : fallback;
    }

    private statsKeyParams(period: ReportPeriod, compare: ReportPeriod | null, unit: IntervalUnit, calendar: ReportCalendar) {
        return {
            from: period.from,
            to: period.to,
            interval: unit,
            calendar,
            cf: compare?.from ?? null,
            ct: compare?.to ?? null,
        };
    }

    private tableKeyParams(
        payload: { page?: number; limit?: number; q?: string; category_id?: number },
        period: ReportPeriod,
        extra: Record<string, unknown>,
    ) {
        return {
            from: period.from,
            to: period.to,
            page: payload.page ?? 1,
            limit: payload.limit ?? TABLE_PAGE_LIMIT,
            q: payload.q ?? null,
            categoryId: payload.category_id ?? null,
            ...extra,
        };
    }

    /** Serialize report rows to a CSV download. Array columns are joined with `;`; headers are the row keys. */
    private csv(ctx: HttpContext, filename: string, rows: Record<string, unknown>[]) {
        const headers = rows.length > 0 ? Object.keys(rows[0]!) : [];
        const escapeCell = (value: unknown): string => {
            const cell = Array.isArray(value) ? value.join("; ") : value === null || value === undefined ? "" : String(value);
            return /[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
        };
        const lines = [headers.join(","), ...rows.map((row) => headers.map((h) => escapeCell(row[h])).join(","))];
        const body = `﻿${lines.join("\n")}`;
        ctx.response.header("Content-Type", "text/csv; charset=utf-8");
        ctx.response.header("Content-Disposition", `attachment; filename="${filename}.csv"`);
        return body;
    }

    private async computeTopProducts(window: LeaderboardWindow, limit: number, locale: string) {
        const { rows } = await currentTrx().rawQuery<{ rows: TopProductRow[] }>(
            `
            WITH agg AS (
                SELECT
                    li.product_id,
                    SUM(li.quantity)::int AS units,
                    SUM(li.total)::bigint AS revenue,
                    MAX(li.name_snapshot) AS snapshot_name,
                    MAX(li.sku_snapshot) AS sku
                FROM order_line_items li
                INNER JOIN orders o ON o.id = li.order_id
                WHERE o.deleted_at IS NULL
                    AND o.status IN ('processing', 'completed')
                    AND o.created_at >= :start AND o.created_at < :end
                    AND li.product_id IS NOT NULL
                GROUP BY li.product_id
            )
            SELECT
                agg.product_id,
                COALESCE(pt.name, agg.snapshot_name) AS name,
                agg.sku,
                agg.units,
                agg.revenue
            FROM agg
            LEFT JOIN product_translations pt
                ON pt.product_id = agg.product_id AND pt.locale = :locale
            ORDER BY agg.revenue DESC, agg.product_id ASC
            LIMIT :limit
            `,
            { start: window.start, end: window.end, locale, limit },
        );

        return {
            data: rows.map((row) => ({
                product_id: Number(row.product_id),
                name: row.name ?? "",
                sku: row.sku,
                units: Number(row.units),
                revenue: Number(row.revenue),
            })),
            range: window.range,
        };
    }
}
