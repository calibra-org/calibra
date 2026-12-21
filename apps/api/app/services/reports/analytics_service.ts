/* oxlint-disable raayti/orders-listed-scope -- every report counts processing, completed and refunded orders only, which are always paid */
import { defaultLowStockThreshold, lowStockRowSql } from "#services/catalog/stock_availability";
import {
    fallbackLocale,
    LATEST_NAME_SNAPSHOT_SQL,
    LATEST_SKU_SNAPSHOT_SQL,
    PRODUCT_NAME_LATERAL_SQL,
    PRODUCT_NAME_SQL,
    PRODUCT_SKU_SQL,
} from "#services/reports/product_label";
import {
    foldIntoBuckets,
    type IntervalUnit,
    periodBounds,
    periodBuckets,
    REPORT_TZ,
    type ReportCalendar,
    type ReportPeriod,
} from "#services/reports/report_period";
import { currentTrx } from "#services/tenant_context";

/**
 * Analytics aggregation service — the single source of truth for the sales math behind every
 * `/api/v1/admin/reports/*` endpoint. Centralising the formulas here is the load-bearing
 * guarantee that the Overview tiles, the Revenue table, and the Orders chart can never disagree
 * about what "net sales" means.
 *
 * **Counted statuses.** Only orders the merchant actually billed contribute to sales figures:
 * `processing`, `completed`, and `refunded`. A refunded order still represents a sale that
 * happened — the money that came back is surfaced separately as `returns`, never by dropping the
 * order. Drafts, pending, on-hold, cancelled, and failed orders never count.
 *
 * **Sales definitions** (Rial minor units, integer end-to-end):
 * - `gross_sales`  = Σ line_item.subtotal              (price × qty, pre-coupon, pre-tax, pre-refund)
 * - `coupons`      = Σ order.discount_total            (coupon discount on goods)
 * - `returns`      = Σ refund.amount_minor             (bucketed by refund.processed_at, not order date)
 * - `taxes`        = Σ order.tax_total − Σ refund.tax_amount_minor
 * - `shipping`     = Σ order.shipping_total
 * - `total_sales`  = Σ order.grand_total − returns     (all-in revenue net of refunds)
 * - `net_sales`    = total_sales − taxes − shipping    (goods revenue; excludes tax + shipping)
 *
 * Sales metrics bucket by `orders.created_at`; refunds bucket by `order_refunds.processed_at`, so
 * a May refund of an April order lands in May's returns. This matches WooCommerce's revenue model.
 *
 * **Windows are shop days** (`#services/reports/report_period`): every compute filters with the
 * half-open UTC instants of the window's Tehran days (`created_at >= start AND created_at < end`),
 * so a one-day window is that whole Tehran day and an order at 01:00 Tehran never lands on the UTC
 * day before.
 */

/** Order statuses that contribute to every sales figure. */
export const REPORT_COUNTED_STATUSES = ["processing", "completed", "refunded"] as const;

/** Inlined SQL literal for the counted-status set. Values are compile-time constants, never user input. */
const COUNTED_SQL = "('processing','completed','refunded')";

export type { IntervalUnit } from "#services/reports/report_period";
export { resolveInterval } from "#services/reports/report_period";

export interface SalesTotals {
    gross_sales: number;
    net_sales: number;
    total_sales: number;
    coupons: number;
    returns: number;
    taxes: number;
    order_tax: number;
    shipping_tax: number;
    /** Tax handed back on refunds processed in the window; `taxes` is already net of it. */
    returns_tax: number;
    shipping: number;
    orders: number;
    items_sold: number;
    variations_sold: number;
    products_sold: number;
    avg_order_value: number;
    avg_items_per_order: number;
}

export interface SalesIntervalPoint {
    date: string;
    date_end: string;
    orders: number;
    gross_sales: number;
    net_sales: number;
    total_sales: number;
    taxes: number;
    shipping: number;
    coupons: number;
    returns: number;
    items_sold: number;
}

export interface SalesWindow {
    totals: SalesTotals;
    intervals: SalesIntervalPoint[];
}

interface RawSalesRow {
    orders: string | number;
    gross_sales: string | number;
    items_sold: string | number;
    variations_sold: string | number;
    coupons: string | number;
    returns_total: string | number;
    returns_tax: string | number;
    gross_taxes: string | number;
    shipping_tax: string | number;
    shipping: string | number;
    gross_grand: string | number;
}

const n = (v: string | number | null | undefined): number => Number(v ?? 0);

/** Derive the published totals from one raw aggregate row (totals or a single interval bucket). */
function deriveTotals(row: RawSalesRow): SalesTotals {
    const grossSales = n(row.gross_sales);
    const coupons = n(row.coupons);
    const returns = n(row.returns_total);
    const returnsTax = n(row.returns_tax);
    const taxes = n(row.gross_taxes) - returnsTax;
    const shippingTax = n(row.shipping_tax);
    const shipping = n(row.shipping);
    const totalSales = n(row.gross_grand) - returns;
    const netSales = totalSales - taxes - shipping;
    const orders = n(row.orders);
    const itemsSold = n(row.items_sold);
    return {
        gross_sales: grossSales,
        net_sales: netSales,
        total_sales: totalSales,
        coupons,
        returns,
        taxes,
        order_tax: taxes - shippingTax,
        shipping_tax: shippingTax,
        returns_tax: returnsTax,
        shipping,
        orders,
        items_sold: itemsSold,
        variations_sold: n(row.variations_sold),
        products_sold: itemsSold,
        avg_order_value: orders > 0 ? Math.round(netSales / orders) : 0,
        avg_items_per_order: orders > 0 ? Math.round((itemsSold / orders) * 100) / 100 : 0,
    };
}

/** Every raw sales sum, zeroed: the fold's starting row for a bucket or the window. */
function zeroSales(): RawSalesRow {
    return {
        orders: 0,
        gross_sales: 0,
        items_sold: 0,
        variations_sold: 0,
        coupons: 0,
        returns_total: 0,
        returns_tax: 0,
        gross_taxes: 0,
        shipping_tax: 0,
        shipping: 0,
        gross_grand: 0,
    };
}

function addSales(into: RawSalesRow, day: RawSalesRow): void {
    for (const key of Object.keys(into) as (keyof RawSalesRow)[]) into[key] = n(into[key]) + n(day[key]);
}

/**
 * The window's raw sales sums per shop day. Orders count on the Tehran day they were placed
 * (`created_at`); refunds on the Tehran day they were processed. Only days with activity come back.
 */
async function dailySales(period: ReportPeriod): Promise<Map<string, RawSalesRow>> {
    const { start, end } = periodBounds(period);
    const { rows } = await currentTrx().rawQuery<{ rows: (RawSalesRow & { day: string })[] }>(
        `
        WITH ord AS (
            SELECT (created_at AT TIME ZONE :tz)::date AS day,
                   COUNT(*) AS orders,
                   COALESCE(SUM(grand_total), 0) AS gross_grand,
                   COALESCE(SUM(tax_total), 0) AS gross_taxes,
                   COALESCE(SUM(shipping_tax_total), 0) AS shipping_tax,
                   COALESCE(SUM(shipping_total), 0) AS shipping,
                   COALESCE(SUM(discount_total), 0) AS coupons
            FROM orders
            WHERE deleted_at IS NULL AND NOT placed_by_staff AND status IN ${COUNTED_SQL}
              AND created_at >= :start AND created_at < :end
            GROUP BY 1
        ),
        li AS (
            SELECT (o.created_at AT TIME ZONE :tz)::date AS day,
                   COALESCE(SUM(l.subtotal), 0) AS gross_sales,
                   COALESCE(SUM(l.quantity), 0) AS items_sold,
                   COALESCE(SUM(l.quantity) FILTER (WHERE l.variation_id IS NOT NULL), 0) AS variations_sold
            FROM order_line_items l
            INNER JOIN orders o ON o.id = l.order_id
            WHERE o.deleted_at IS NULL AND NOT o.placed_by_staff AND o.status IN ${COUNTED_SQL}
              AND o.created_at >= :start AND o.created_at < :end
            GROUP BY 1
        ),
        ref AS (
            SELECT (r.processed_at AT TIME ZONE :tz)::date AS day,
                   COALESCE(SUM(r.amount_minor), 0) AS returns_total,
                   COALESCE(SUM(r.tax_amount_minor), 0) AS returns_tax
            FROM order_refunds r
            INNER JOIN orders o ON o.id = r.order_id
            WHERE o.deleted_at IS NULL AND NOT o.placed_by_staff AND r.processed_at >= :start AND r.processed_at < :end
            GROUP BY 1
        ),
        days AS (SELECT day FROM ord UNION SELECT day FROM li UNION SELECT day FROM ref)
        SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
            COALESCE(ord.orders, 0) AS orders,
            COALESCE(li.gross_sales, 0) AS gross_sales,
            COALESCE(li.items_sold, 0) AS items_sold,
            COALESCE(li.variations_sold, 0) AS variations_sold,
            COALESCE(ord.coupons, 0) AS coupons,
            COALESCE(ref.returns_total, 0) AS returns_total,
            COALESCE(ref.returns_tax, 0) AS returns_tax,
            COALESCE(ord.gross_taxes, 0) AS gross_taxes,
            COALESCE(ord.shipping_tax, 0) AS shipping_tax,
            COALESCE(ord.shipping, 0) AS shipping,
            COALESCE(ord.gross_grand, 0) AS gross_grand
        FROM days d
        LEFT JOIN ord ON ord.day = d.day
        LEFT JOIN li ON li.day = d.day
        LEFT JOIN ref ON ref.day = d.day
        `,
        { tz: REPORT_TZ, start, end },
    );
    return new Map(rows.map(({ day, ...row }) => [day, row]));
}

/**
 * Compute the full sales picture for a window: a totals row plus a zero-filled interval series.
 * Every overall report (performance, revenue, orders, products/categories stats) reads its slice
 * of fields off this one result, so they cannot drift apart. The totals are the sum of the same
 * per-day rows the buckets fold, so the chart and the tiles always add up.
 */
export async function computeSalesWindow(
    period: ReportPeriod,
    unit: IntervalUnit,
    calendar: ReportCalendar,
): Promise<SalesWindow> {
    const daily = await dailySales(period);
    const all = zeroSales();
    for (const row of daily.values()) addSales(all, row);

    const intervals: SalesIntervalPoint[] = foldIntoBuckets(
        periodBuckets(period, unit, calendar),
        daily,
        zeroSales,
        addSales,
    ).map(({ bucket, value }) => {
        const t = deriveTotals(value);
        return {
            date: bucket.start,
            date_end: bucket.end,
            orders: t.orders,
            gross_sales: t.gross_sales,
            net_sales: t.net_sales,
            total_sales: t.total_sales,
            taxes: t.taxes,
            shipping: t.shipping,
            coupons: t.coupons,
            returns: t.returns,
            items_sold: t.items_sold,
        };
    });

    return { totals: deriveTotals(all), intervals };
}

export interface CouponsTotals {
    discounted_orders: number;
    amount: number;
}

export interface CouponsIntervalPoint {
    date: string;
    date_end: string;
    discounted_orders: number;
    amount: number;
}

export interface CouponsWindow {
    totals: CouponsTotals;
    intervals: CouponsIntervalPoint[];
}

/**
 * Coupon usage for a window: count of orders carrying ≥1 coupon and the total discount applied, on
 * the Tehran day the order was placed. An order lands on exactly one day, so the per-day distinct
 * counts add up to the window's. Only `kind = 'coupon'` lines count: a sales invoice's document
 * discount is a `manual` line (`docs/invoices.md` §4.3) and is not a coupon.
 */
export async function computeCouponsWindow(
    period: ReportPeriod,
    unit: IntervalUnit,
    calendar: ReportCalendar,
): Promise<CouponsWindow> {
    const { start, end } = periodBounds(period);
    const { rows } = await currentTrx().rawQuery<{
        rows: { day: string; discounted_orders: string | number; amount: string | number }[];
    }>(
        `
        SELECT to_char((o.created_at AT TIME ZONE :tz)::date, 'YYYY-MM-DD') AS day,
            COUNT(DISTINCT o.id) AS discounted_orders,
            COALESCE(SUM(cl.discount), 0) AS amount
        FROM order_coupon_lines cl
        INNER JOIN orders o ON o.id = cl.order_id
        WHERE cl.kind = 'coupon' AND o.deleted_at IS NULL AND NOT o.placed_by_staff AND o.status IN ${COUNTED_SQL}
          AND o.created_at >= :start AND o.created_at < :end
        GROUP BY 1
        `,
        { tz: REPORT_TZ, start, end },
    );
    const daily = new Map(rows.map((row) => [row.day, { discounted_orders: n(row.discounted_orders), amount: n(row.amount) }]));
    const zero = () => ({ discounted_orders: 0, amount: 0 });
    const add = (into: CouponsTotals, day: CouponsTotals) => {
        into.discounted_orders += day.discounted_orders;
        into.amount += day.amount;
    };
    const totals = zero();
    for (const row of daily.values()) add(totals, row);

    return {
        totals,
        intervals: foldIntoBuckets(periodBuckets(period, unit, calendar), daily, zero, add).map(({ bucket, value }) => ({
            date: bucket.start,
            date_end: bucket.end,
            ...value,
        })),
    };
}

/* ----------------------------- table (detail row) computes ----------------------------- */

export interface PaginatedRows<T> {
    data: T[];
    meta: { page: number; limit: number; total: number; lastPage: number };
}

function paginate<T>(rows: T[], page: number, limit: number): PaginatedRows<T> {
    const total = rows.length;
    const lastPage = Math.max(1, Math.ceil(total / limit));
    const start = (page - 1) * limit;
    return { data: rows.slice(start, start + limit), meta: { page, limit, total, lastPage } };
}

export interface OrdersReportRow {
    order_id: number;
    order_number: number;
    date: string;
    status: string;
    customer: string | null;
    customer_type: "new" | "returning" | "guest";
    products: string[];
    items_sold: number;
    coupons: string[];
    net_sales: number;
    is_refunded: boolean;
}

interface RawOrderRow {
    order_id: string | number;
    order_number: string | number;
    created_at: string | Date;
    status: string;
    customer_id: string | number | null;
    billing_email: string | null;
    items_total: string | number;
    refund_goods: string | number;
    items_sold: string | number;
    products: string[] | null;
    coupons: string[] | null;
    is_first_order: boolean;
}

/** One row per order in the window, net of that order's refunds, with new/returning classification. */
export async function computeOrdersTable(
    from: Date,
    to: Date,
    orderBy: "date" | "items_sold" | "net_sales",
    orderDir: "asc" | "desc",
    page: number,
    limit: number,
): Promise<PaginatedRows<OrdersReportRow>> {
    const { rows } = await currentTrx().rawQuery<{ rows: RawOrderRow[] }>(
        `
        SELECT
            o.id AS order_id,
            o.order_number,
            o.created_at,
            o.status,
            o.customer_id,
            o.billing_email,
            o.items_total,
            COALESCE((SELECT SUM(r.amount_minor - r.tax_amount_minor) FROM order_refunds r WHERE r.order_id = o.id), 0) AS refund_goods,
            COALESCE((SELECT SUM(l.quantity) FROM order_line_items l WHERE l.order_id = o.id), 0) AS items_sold,
            (SELECT array_agg(l.name_snapshot ORDER BY l.id) FROM order_line_items l WHERE l.order_id = o.id) AS products,
            (SELECT array_agg(cl.code_snapshot ORDER BY cl.id) FROM order_coupon_lines cl WHERE cl.order_id = o.id AND cl.kind = 'coupon') AS coupons,
            (o.customer_id IS NULL OR o.created_at = (
                SELECT MIN(o2.created_at) FROM orders o2
                WHERE o2.customer_id = o.customer_id AND o2.deleted_at IS NULL AND NOT o2.placed_by_staff AND o2.status IN ${COUNTED_SQL}
            )) AS is_first_order
        FROM orders o
        WHERE o.deleted_at IS NULL AND NOT o.placed_by_staff AND o.status IN ${COUNTED_SQL}
          AND o.created_at >= :from AND o.created_at < :to
        `,
        { from, to },
    );

    const mapped: OrdersReportRow[] = rows.map((row) => {
        const netSales = n(row.items_total) - n(row.refund_goods);
        const customerType: OrdersReportRow["customer_type"] =
            row.customer_id === null ? "guest" : row.is_first_order ? "new" : "returning";
        return {
            order_id: Number(row.order_id),
            order_number: Number(row.order_number),
            date: toIso(row.created_at),
            status: row.status,
            customer: row.billing_email,
            customer_type: customerType,
            products: row.products ?? [],
            items_sold: n(row.items_sold),
            coupons: row.coupons ?? [],
            net_sales: netSales,
            is_refunded: row.status === "refunded" || n(row.refund_goods) > 0,
        };
    });

    sortRows(mapped, orderBy === "date" ? "date" : orderBy, orderDir, "order_id");
    return paginate(mapped, page, limit);
}

export interface ProductsReportRow {
    product_id: number;
    name: string;
    sku: string | null;
    items_sold: number;
    net_sales: number;
    orders: number;
    categories: string[];
    variations: number;
    status: string | null;
    stock: number | null;
}

export async function computeProductsTable(
    from: Date,
    to: Date,
    opts: {
        q?: string;
        categoryId?: number;
        orderBy: "items_sold" | "net_sales" | "orders";
        orderDir: "asc" | "desc";
        page: number;
        limit: number;
        locale: string;
    },
): Promise<PaginatedRows<ProductsReportRow>> {
    const { rows } = await currentTrx().rawQuery<{ rows: Record<string, unknown>[] }>(
        `
        WITH agg AS (
            SELECT li.product_id,
                   SUM(li.quantity)::bigint AS items_sold,
                   SUM(li.total)::bigint AS net_sales,
                   COUNT(DISTINCT li.order_id)::bigint AS orders,
                   MAX(li.name_snapshot) AS snapshot_name
            FROM order_line_items li
            INNER JOIN orders o ON o.id = li.order_id
            WHERE o.deleted_at IS NULL AND NOT o.placed_by_staff AND o.status IN ${COUNTED_SQL}
              AND o.created_at >= :from AND o.created_at < :to
              AND li.product_id IS NOT NULL
            GROUP BY li.product_id
        )
        SELECT
            agg.product_id,
            COALESCE(pt.name, agg.snapshot_name) AS name,
            p.sku,
            p.status,
            agg.items_sold,
            agg.net_sales,
            agg.orders,
            COALESCE((SELECT array_agg(COALESCE(ct.name, '')) FROM product_category_links pcl
                JOIN product_categories pc ON pc.id = pcl.category_id
                LEFT JOIN product_category_translations ct ON ct.category_id = pc.id AND ct.locale = :locale
                WHERE pcl.product_id = agg.product_id), ARRAY[]::text[]) AS categories,
            COALESCE((SELECT COUNT(*) FROM product_variations v WHERE v.product_id = agg.product_id), 0) AS variations,
            (SELECT COALESCE(SUM(stock_quantity), 0) FROM inventory_items ii WHERE ii.product_id = agg.product_id) AS stock,
            EXISTS (SELECT 1 FROM product_category_links pcl2 WHERE pcl2.product_id = agg.product_id AND (:categoryId::bigint = 0 OR pcl2.category_id = :categoryId)) AS in_category
        FROM agg
        LEFT JOIN products p ON p.id = agg.product_id
        LEFT JOIN product_translations pt ON pt.product_id = agg.product_id AND pt.locale = :locale
        WHERE (NULLIF(:q::text, '') IS NULL OR COALESCE(pt.name, agg.snapshot_name) ILIKE :qlike OR p.sku ILIKE :qlike)
          AND (:categoryId::bigint = 0 OR EXISTS (
              SELECT 1 FROM product_category_links pcl3 WHERE pcl3.product_id = agg.product_id AND pcl3.category_id = :categoryId
          ))
        `,
        {
            from,
            to,
            locale: opts.locale,
            q: opts.q ?? "",
            qlike: opts.q ? `%${opts.q}%` : "%",
            categoryId: opts.categoryId ?? 0,
        },
    );

    const mapped: ProductsReportRow[] = rows.map((row) => ({
        product_id: Number(row.product_id),
        name: (row.name as string) ?? "",
        sku: (row.sku as string | null) ?? null,
        items_sold: n(row.items_sold as number),
        net_sales: n(row.net_sales as number),
        orders: n(row.orders as number),
        categories: ((row.categories as string[] | null) ?? []).filter((c) => c.length > 0),
        variations: n(row.variations as number),
        status: (row.status as string | null) ?? null,
        stock: row.stock === null ? null : n(row.stock as number),
    }));

    sortRows(mapped, opts.orderBy, opts.orderDir, "product_id");
    return paginate(mapped, opts.page, opts.limit);
}

export interface CategoriesReportRow {
    category_id: number;
    name: string;
    items_sold: number;
    net_sales: number;
    products: number;
    orders: number;
}

export async function computeCategoriesTable(
    from: Date,
    to: Date,
    opts: {
        orderBy: "items_sold" | "net_sales" | "orders";
        orderDir: "asc" | "desc";
        page: number;
        limit: number;
        locale: string;
    },
): Promise<PaginatedRows<CategoriesReportRow>> {
    const { rows } = await currentTrx().rawQuery<{ rows: Record<string, unknown>[] }>(
        `
        SELECT
            pc.id AS category_id,
            COALESCE(ct.name, '') AS name,
            COALESCE(SUM(li.quantity), 0) AS items_sold,
            COALESCE(SUM(li.total), 0) AS net_sales,
            COUNT(DISTINCT li.product_id) AS products,
            COUNT(DISTINCT li.order_id) AS orders
        FROM product_categories pc
        LEFT JOIN product_category_translations ct ON ct.category_id = pc.id AND ct.locale = :locale
        INNER JOIN product_category_links pcl ON pcl.category_id = pc.id
        INNER JOIN order_line_items li ON li.product_id = pcl.product_id
        INNER JOIN orders o ON o.id = li.order_id
        WHERE o.deleted_at IS NULL AND NOT o.placed_by_staff AND o.status IN ${COUNTED_SQL}
          AND o.created_at >= :from AND o.created_at < :to
        GROUP BY pc.id, ct.name
        `,
        { from, to, locale: opts.locale },
    );

    const mapped: CategoriesReportRow[] = rows.map((row) => ({
        category_id: Number(row.category_id),
        name: (row.name as string) ?? "",
        items_sold: n(row.items_sold as number),
        net_sales: n(row.net_sales as number),
        products: n(row.products as number),
        orders: n(row.orders as number),
    }));

    sortRows(mapped, opts.orderBy, opts.orderDir, "category_id");
    return paginate(mapped, opts.page, opts.limit);
}

export interface CouponsReportRow {
    coupon_id: number | null;
    code: string;
    orders: number;
    amount: number;
    created_at: string | null;
    expires_at: string | null;
    type: string | null;
}

/** One row per coupon code; `manual` lines (a sales invoice's document discount) are left out. */
export async function computeCouponsTable(
    from: Date,
    to: Date,
    opts: { orderBy: "orders" | "amount" | "code"; orderDir: "asc" | "desc"; page: number; limit: number },
): Promise<PaginatedRows<CouponsReportRow>> {
    const { rows } = await currentTrx().rawQuery<{ rows: Record<string, unknown>[] }>(
        `
        SELECT
            cl.code_snapshot AS code,
            MAX(cl.coupon_id) AS coupon_id,
            COUNT(DISTINCT cl.order_id) AS orders,
            COALESCE(SUM(cl.discount), 0) AS amount,
            MAX(c.created_at) AS created_at,
            MAX(c.expires_at) AS expires_at,
            MAX(c.discount_type) AS type
        FROM order_coupon_lines cl
        INNER JOIN orders o ON o.id = cl.order_id
        LEFT JOIN coupons c ON c.id = cl.coupon_id
        WHERE cl.kind = 'coupon' AND o.deleted_at IS NULL AND NOT o.placed_by_staff AND o.status IN ${COUNTED_SQL}
          AND o.created_at >= :from AND o.created_at < :to
        GROUP BY cl.code_snapshot
        `,
        { from, to },
    );

    const mapped: CouponsReportRow[] = rows.map((row) => ({
        coupon_id: row.coupon_id === null ? null : Number(row.coupon_id),
        code: (row.code as string) ?? "",
        orders: n(row.orders as number),
        amount: n(row.amount as number),
        created_at: row.created_at ? toIso(row.created_at as string | Date) : null,
        expires_at: row.expires_at ? toIso(row.expires_at as string | Date) : null,
        type: (row.type as string | null) ?? null,
    }));

    sortRows(mapped, opts.orderBy === "code" ? "code" : opts.orderBy, opts.orderDir, "code");
    return paginate(mapped, opts.page, opts.limit);
}

export interface TaxesReportRow {
    code: string;
    rate: number;
    orders: number;
    total_tax: number;
    order_tax: number;
    shipping_tax: number;
}

export async function computeTaxesTable(
    from: Date,
    to: Date,
    opts: { orderBy: "total_tax" | "orders" | "code"; orderDir: "asc" | "desc"; page: number; limit: number },
): Promise<PaginatedRows<TaxesReportRow>> {
    const { rows } = await currentTrx().rawQuery<{ rows: Record<string, unknown>[] }>(
        `
        SELECT
            tl.rate_code_snapshot AS code,
            MAX(tl.rate_percent_snapshot) AS rate,
            COUNT(DISTINCT tl.order_id) AS orders,
            COALESCE(SUM(tl.tax_total + tl.shipping_tax_total), 0) AS total_tax,
            COALESCE(SUM(tl.tax_total), 0) AS order_tax,
            COALESCE(SUM(tl.shipping_tax_total), 0) AS shipping_tax
        FROM order_tax_lines tl
        INNER JOIN orders o ON o.id = tl.order_id
        WHERE o.deleted_at IS NULL AND NOT o.placed_by_staff AND o.status IN ${COUNTED_SQL}
          AND o.created_at >= :from AND o.created_at < :to
        GROUP BY tl.rate_code_snapshot
        `,
        { from, to },
    );

    const mapped: TaxesReportRow[] = rows.map((row) => ({
        code: (row.code as string) ?? "",
        rate: Number(row.rate ?? 0),
        orders: n(row.orders as number),
        total_tax: n(row.total_tax as number),
        order_tax: n(row.order_tax as number),
        shipping_tax: n(row.shipping_tax as number),
    }));

    sortRows(mapped, opts.orderBy === "code" ? "code" : opts.orderBy, opts.orderDir, "code");
    return paginate(mapped, opts.page, opts.limit);
}

export interface TopCategoryRow {
    category_id: number;
    name: string;
    units: number;
    net_sales: number;
}

/** A leaderboard's window: the UTC instants SQL filters with, and the shop days it echoes. */
export interface LeaderboardWindow {
    start: Date;
    end: Date;
    range: { start_date: string; end_date: string; days: number };
}

/** Top categories by units sold over the report window (the Overview leaderboard sibling of top-products). */
export async function computeTopCategories(
    window: LeaderboardWindow,
    limit: number,
    locale: string,
): Promise<{ data: TopCategoryRow[]; range: LeaderboardWindow["range"] }> {
    const { rows } = await currentTrx().rawQuery<{ rows: Record<string, unknown>[] }>(
        `
        SELECT
            pc.id AS category_id,
            COALESCE(ct.name, '') AS name,
            COALESCE(SUM(li.quantity), 0) AS units,
            COALESCE(SUM(li.total), 0) AS net_sales
        FROM product_categories pc
        LEFT JOIN product_category_translations ct ON ct.category_id = pc.id AND ct.locale = :locale
        INNER JOIN product_category_links pcl ON pcl.category_id = pc.id
        INNER JOIN order_line_items li ON li.product_id = pcl.product_id
        INNER JOIN orders o ON o.id = li.order_id
        WHERE o.deleted_at IS NULL AND NOT o.placed_by_staff AND o.status IN ${COUNTED_SQL}
          AND o.created_at >= :start AND o.created_at < :end
        GROUP BY pc.id, ct.name
        ORDER BY units DESC, pc.id ASC
        LIMIT :limit
        `,
        { start: window.start, end: window.end, locale, limit },
    );

    return {
        data: rows.map((row) => ({
            category_id: Number(row.category_id),
            name: (row.name as string) ?? "",
            units: n(row.units as number),
            net_sales: n(row.net_sales as number),
        })),
        range: window.range,
    };
}

export interface TopProductRow {
    product_id: number;
    name: string;
    sku: string | null;
    units: number;
    revenue: number;
}

export interface TopProductsTotals {
    /** Distinct products sold in the window: every product that could rank, not just the returned rows. */
    products: number;
    units: number;
    revenue: number;
}

/**
 * Products ranked by gross revenue over the report window, with the window's totals across every
 * product that could rank. Only `processing` and `completed` orders count (refunded orders are
 * left out so the ranking matches money the shop kept) and staff-placed orders are skipped, like
 * every other report. Lines whose product was permanently deleted carry no product id and are not
 * attributable, so they rank nowhere and are not in the totals.
 *
 * Names and SKUs follow {@link "#services/reports/product_label"}: a row always has a name, and a
 * trashed product keeps its name and SKU.
 */
export async function computeTopProducts(
    window: LeaderboardWindow,
    limit: number,
    locale: string,
): Promise<{ data: TopProductRow[]; totals: TopProductsTotals; range: LeaderboardWindow["range"] }> {
    const { rows } = await currentTrx().rawQuery<{ rows: Record<string, unknown>[] }>(
        `
        WITH agg AS (
            SELECT
                li.product_id,
                SUM(li.quantity)::bigint AS units,
                SUM(li.total)::bigint AS revenue,
                ${LATEST_NAME_SNAPSHOT_SQL} AS snapshot_name,
                ${LATEST_SKU_SNAPSHOT_SQL} AS snapshot_sku
            FROM order_line_items li
            INNER JOIN orders o ON o.id = li.order_id
            WHERE o.deleted_at IS NULL AND NOT o.placed_by_staff
              AND o.status IN ('processing', 'completed')
              AND o.created_at >= :start AND o.created_at < :end
              AND li.product_id IS NOT NULL
            GROUP BY li.product_id
        ),
        ranked AS (
            SELECT
                agg.*,
                COUNT(*) OVER () AS total_products,
                SUM(agg.units) OVER () AS total_units,
                SUM(agg.revenue) OVER () AS total_revenue
            FROM agg
            ORDER BY agg.revenue DESC, agg.product_id ASC
            LIMIT :limit
        )
        SELECT
            agg.product_id,
            ${PRODUCT_NAME_SQL} AS name,
            ${PRODUCT_SKU_SQL} AS sku,
            agg.units,
            agg.revenue,
            agg.total_products,
            agg.total_units,
            agg.total_revenue
        FROM ranked agg
        LEFT JOIN products p ON p.id = agg.product_id
        ${PRODUCT_NAME_LATERAL_SQL}
        ORDER BY agg.revenue DESC, agg.product_id ASC
        `,
        { start: window.start, end: window.end, locale, fallbackLocale: fallbackLocale(), limit },
    );

    const first = rows[0];
    return {
        data: rows.map((row) => ({
            product_id: n(row.product_id as number),
            name: row.name as string,
            sku: (row.sku as string | null) ?? null,
            units: n(row.units as number),
            revenue: n(row.revenue as number),
        })),
        totals: {
            products: n(first?.total_products as number | undefined),
            units: n(first?.total_units as number | undefined),
            revenue: n(first?.total_revenue as number | undefined),
        },
        range: window.range,
    };
}

export type StockStatusFilter = "all" | "instock" | "outofstock" | "onbackorder" | "lowstock";

export interface StockReportRow {
    inventory_id: number;
    product_id: number;
    variation_id: number | null;
    name: string;
    sku: string | null;
    status: string;
    stock: number | null;
    manage_stock: boolean;
}

export interface StockReportCounts {
    total: number;
    instock: number;
    lowstock: number;
    outofstock: number;
    onbackorder: number;
}

/**
 * SQL predicate for the stock status filter, over inventory rows (whose status the database derives
 * from quantity and backorders). `lowstock` is the shared low-stock rule (`lowStockRowSql`: the row's
 * threshold, else the shop default bound as `:low_threshold`), not a column value.
 */
function stockStatusPredicate(status: StockStatusFilter): string {
    if (status === "lowstock") return lowStockRowSql("ii", ":low_threshold");
    if (status === "all") return "TRUE";
    return "ii.stock_status = :status";
}

/** What the stock report lists first when the request names no order: the lowest stock (untracked items last), the rows to restock. */
export const STOCK_TABLE_DEFAULT_SORT = { orderBy: "stock", orderDir: "asc" } as const;

/**
 * Current stock snapshot — one row per inventory item (product or variation), joined to the product
 * for name/SKU. No date dimension: stock is a now-state, not a windowed aggregate. The list is a
 * report view, not a checkout stock check, so a short cache TTL is acceptable.
 */
export async function computeStockTable(opts: {
    status: StockStatusFilter;
    q?: string;
    orderBy: "stock" | "status" | "name";
    orderDir: "asc" | "desc";
    page: number;
    limit: number;
    locale: string;
}): Promise<PaginatedRows<StockReportRow>> {
    const predicate = stockStatusPredicate(opts.status);
    const { rows } = await currentTrx().rawQuery<{ rows: Record<string, unknown>[] }>(
        `
        SELECT
            ii.id AS inventory_id,
            ii.product_id,
            ii.variation_id,
            ii.stock_quantity AS stock,
            ii.manage_stock,
            ii.stock_status AS status,
            COALESCE(pt.name, '') AS name,
            COALESCE(v.sku, p.sku) AS sku
        FROM inventory_items ii
        INNER JOIN products p ON p.id = ii.product_id AND p.deleted_at IS NULL
        LEFT JOIN product_translations pt ON pt.product_id = p.id AND pt.locale = :locale
        LEFT JOIN product_variations v ON v.id = ii.variation_id
        WHERE ${predicate}
          AND (NULLIF(:q::text, '') IS NULL OR COALESCE(pt.name, '') ILIKE :qlike OR COALESCE(v.sku, p.sku) ILIKE :qlike)
        `,
        {
            locale: opts.locale,
            q: opts.q ?? "",
            qlike: opts.q ? `%${opts.q}%` : "%",
            status: opts.status,
            low_threshold: await defaultLowStockThreshold(),
        },
    );

    const mapped: StockReportRow[] = rows.map((row) => ({
        inventory_id: Number(row.inventory_id),
        product_id: Number(row.product_id),
        variation_id: row.variation_id === null ? null : Number(row.variation_id),
        name: (row.name as string) ?? "",
        sku: (row.sku as string | null) ?? null,
        status: (row.status as string) ?? "instock",
        stock: (row.manage_stock as boolean) ? n(row.stock as number) : null,
        manage_stock: Boolean(row.manage_stock),
    }));

    sortRows(mapped, opts.orderBy === "status" ? "status" : opts.orderBy, opts.orderDir, "inventory_id");
    return paginate(mapped, opts.page, opts.limit);
}

/** Footer counts for the stock report — total rows plus a breakdown by status (low stock derived). */
export async function computeStockCounts(): Promise<StockReportCounts> {
    const { rows } = await currentTrx().rawQuery<{ rows: Record<string, unknown>[] }>(
        `
        SELECT
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE ii.stock_status = 'instock') AS instock,
            COUNT(*) FILTER (WHERE ii.stock_status = 'outofstock') AS outofstock,
            COUNT(*) FILTER (WHERE ii.stock_status = 'onbackorder') AS onbackorder,
            COUNT(*) FILTER (WHERE ${lowStockRowSql("ii", ":low_threshold")}) AS lowstock
        FROM inventory_items ii
        INNER JOIN products p ON p.id = ii.product_id AND p.deleted_at IS NULL
        `,
        { low_threshold: await defaultLowStockThreshold() },
    );
    const row = rows[0] ?? {};
    return {
        total: n(row.total as number),
        instock: n(row.instock as number),
        lowstock: n(row.lowstock as number),
        outofstock: n(row.outofstock as number),
        onbackorder: n(row.onbackorder as number),
    };
}

/* ----------------------------- helpers ----------------------------- */

function toIso(value: string | Date): string {
    return (value instanceof Date ? value : new Date(value)).toISOString();
}

/**
 * Order report rows in place by `key`, then by the row's unique `tiebreak` field ascending, so rows
 * that tie on the sorted value (two products with the same sales, two items with the same stock)
 * keep one order and a page never repeats or skips a row. Missing values (`null`, e.g. untracked
 * stock) sort last in either direction.
 */
export function sortRows<T>(rows: T[], key: string, dir: "asc" | "desc", tiebreak: keyof T & string): void {
    const factor = dir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
        const av = (a as Record<string, unknown>)[key];
        const bv = (b as Record<string, unknown>)[key];
        const aMissing = av === null || av === undefined;
        const bMissing = bv === null || bv === undefined;
        if (aMissing !== bMissing) return aMissing ? 1 : -1;
        const byValue = aMissing ? 0 : compareReportValues(av, bv) * factor;
        if (byValue !== 0) return byValue;
        return compareReportValues(a[tiebreak], b[tiebreak]);
    });
}

function compareReportValues(av: unknown, bv: unknown): number {
    if (typeof av === "number" && typeof bv === "number") return av - bv;
    return String(av ?? "").localeCompare(String(bv ?? ""));
}
