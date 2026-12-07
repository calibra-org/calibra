import { z } from "zod";

import { toolError } from "../../api/errors";
import { fitItems, NARROW_HINT } from "../../conventions/budget";
import {
    addDays,
    dateInput,
    dateOutput,
    type DayRange,
    dayOut,
    jalaliOf,
    maybeDateOut,
    parseDayInput,
    presetInput,
    previousPeriod,
    previousYear,
    rangeDays,
    rangeLabel,
    resolvePreset,
    zonedToUtc,
} from "../../conventions/dates";
import { type AdminPage, adminPath } from "../../conventions/links";
import { moneyOut } from "../../conventions/money";
import { cursorInput, encodeCursor, readCursor } from "../../conventions/pagination";
import { conventionsOf, ok, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

/**
 * `report_run` (`docs/mcp.md` §5.9): one tool over the dashboard's reports and insights. Periods are
 * presets or `{ from, to }` (ISO or Jalali), resolved to whole shop days in the shop zone; the
 * calendar defaults to Jalali (months and years); weeks start on Saturday. Money fields come back as
 * `{ rial, toman, display }`. Reports never pass `fresh` (the API's report cache is shared with the
 * dashboard), and the API's `mcp_reports` limiter applies per grant.
 */

export const REPORTS = [
    "sales",
    "revenue",
    "orders",
    "products",
    "categories",
    "coupons",
    "taxes",
    "stock",
    "top_products",
    "top_categories",
    "audience",
    "audience_sources",
    "audience_pages",
    "customers_insight",
    "provinces",
] as const;
export type ReportName = (typeof REPORTS)[number];

/** How a report takes its window. */
type WindowKind = "days" | "optional_days" | "instants" | "none";

interface ReportSpec {
    route: string;
    path: string;
    window: WindowKind;
    /** Server-side pages (`page` / `limit`). */
    paged: boolean;
    /** Takes `interval` and `calendar`. */
    chart: boolean;
    /** Answers `comparison` itself when given `compare_from` / `compare_to`. */
    nativeCompare: boolean;
    /** Takes a `limit` but no pages. */
    limited: boolean;
    admin: AdminPage;
}

const spec = (
    route: string,
    path: string,
    window: WindowKind,
    admin: AdminPage,
    flags: Partial<Pick<ReportSpec, "paged" | "chart" | "nativeCompare" | "limited">> = {},
): ReportSpec => ({
    route,
    path: `/api/v1/admin/${path}`,
    window,
    admin,
    paged: flags.paged ?? false,
    chart: flags.chart ?? false,
    nativeCompare: flags.nativeCompare ?? false,
    limited: flags.limited ?? false,
});

export const REPORT_SPECS: Readonly<Record<ReportName, ReportSpec>> = {
    sales: spec("admin.reports.sales_stats", "reports/sales-stats", "days", "analytics", { chart: true, nativeCompare: true }),
    revenue: spec("admin.reports.revenue", "reports/revenue", "days", "analyticsRevenue", { chart: true, paged: true }),
    orders: spec("admin.reports.orders", "reports/orders", "days", "analyticsOrders", { paged: true }),
    products: spec("admin.reports.products", "reports/products", "days", "analyticsProducts", { paged: true }),
    categories: spec("admin.reports.categories", "reports/categories", "days", "analyticsCategories", { paged: true }),
    coupons: spec("admin.reports.coupons", "reports/coupons", "days", "analyticsCoupons", { paged: true }),
    taxes: spec("admin.reports.taxes", "reports/taxes", "days", "analyticsTaxes", { paged: true }),
    stock: spec("admin.reports.stock", "reports/stock", "none", "analyticsStock", { paged: true }),
    top_products: spec("admin.reports.top_products", "reports/top-products", "optional_days", "analyticsProducts", {
        limited: true,
    }),
    top_categories: spec("admin.reports.top_categories", "reports/top-categories", "optional_days", "analyticsCategories", {
        limited: true,
    }),
    audience: spec("admin.reports.audience", "reports/audience", "days", "analyticsAudience", {
        chart: true,
        nativeCompare: true,
    }),
    audience_sources: spec("admin.reports.audience.sources", "reports/audience/sources", "days", "analyticsAudience", {
        paged: true,
    }),
    audience_pages: spec("admin.reports.audience.pages", "reports/audience/pages", "days", "analyticsAudience", { paged: true }),
    customers_insight: spec("admin.insights.customers", "insights/customers", "none", "customers"),
    provinces: spec("admin.insights.regional.provinces", "insights/regional/provinces", "instants", "analyticsMap"),
};

/** Fields that hold integer Rial in report rows and totals. */
const MONEY_FIELDS = new Set([
    "gross_sales",
    "net_sales",
    "total_sales",
    "coupons",
    "returns",
    "taxes",
    "order_tax",
    "shipping_tax",
    "returns_tax",
    "shipping",
    "avg_order_value",
    "amount",
    "total_tax",
    "revenue",
    "revenue_minor",
    "avg_lifetime_spend_minor",
    "avg_order_value_minor",
    "lifetime_spend_minor",
]);

/** Large chart arrays the model does not need (the dashboard draws them). */
const DROPPED_FIELDS = new Set(["sparklines", "series"]);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ROWS = 100;

const input = z
    .object({
        report: z.enum(REPORTS),
        period: z
            .union([presetInput, z.object({ from: dateInput, to: dateInput }).strict()])
            .describe(
                "A preset (today, last_30_days, this_month = Jalali month, …) or { from, to } (ISO or Jalali YYYY-MM-DD). Ignored by stock and customers_insight, which are as of now.",
            ),
        compare: z.enum(["previous_period", "previous_year", "none"]).optional(),
        interval: z.enum(["day", "week", "month"]).optional().describe("Chart buckets for sales, revenue and audience."),
        calendar: z
            .enum(["jalali", "gregorian"])
            .optional()
            .describe("Months and years for presets and buckets (default jalali)."),
        limit: z.number().int().min(1).max(MAX_ROWS).optional().describe("Rows per page (default 20, max 100)."),
        cursor: cursorInput,
    })
    .strict();

const row = z.record(z.string(), z.unknown());
const totals = z.record(z.string(), z.unknown());

const output = z.object({
    report: z.enum(REPORTS),
    period: z.object({ from: dateOutput, to: dateOutput, label: z.string() }).nullable(),
    totals: totals.nullable(),
    comparison: z
        .object({ period: z.object({ from: dateOutput, to: dateOutput, label: z.string() }), totals: totals.nullable() })
        .optional(),
    rows: z.array(row),
    total_rows: z.number().optional(),
    next_cursor: z.string().nullable(),
    generated_at: dateOutput.nullable(),
    admin_url: z.string(),
    truncated: z.boolean().optional(),
    hint: z.string().optional(),
});
type Output = z.infer<typeof output>;

type Args = z.infer<typeof input>;
type Query = Record<string, string | number | undefined>;

/** Money fields → `MoneyOut`, shop days gain their Jalali form, chart arrays and locale maps folded. */
export function shapeValue(key: string, value: unknown, context: ShopContext): unknown {
    if (MONEY_FIELDS.has(key)) {
        const amount = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
        if (typeof amount === "number" && Number.isFinite(amount)) return moneyOut(amount, context.money);
    }
    if (typeof value === "string" && DAY.test(value) && (key === "date" || key === "date_end")) {
        return { iso: value, jalali: jalaliOf(value) };
    }
    if (key === "name" && typeof value === "object" && value !== null && !Array.isArray(value)) {
        const names = value as Record<string, unknown>;
        return text(names.fa) ?? text(names.en) ?? null;
    }
    if (typeof value === "object" && value !== null && !Array.isArray(value))
        return shapeRecord(value as Record<string, unknown>, context);
    return value;
}

function shapeRecord(record: Record<string, unknown>, context: ShopContext): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
        if (DROPPED_FIELDS.has(key)) continue;
        out[key] = shapeValue(key, value, context);
    }
    return out;
}

/** The report window in shop days, or `null` for reports without one. */
function windowOf(args: Args, context: ShopContext, calendar: "jalali" | "gregorian"): DayRange {
    if (typeof args.period === "string") {
        const range = resolvePreset(args.period, context.now, context.timezone);
        if (
            calendar === "gregorian" &&
            (args.period === "this_month" ||
                args.period === "last_month" ||
                args.period === "this_year" ||
                args.period === "last_year")
        ) {
            return gregorianPreset(args.period, context);
        }
        return range;
    }
    const from = parseDayInput(args.period.from, context.timezone);
    const to = parseDayInput(args.period.to, context.timezone);
    if (from > to) throw toolError("INVALID_INPUT", "The period ends before it starts.", { field: "period" });
    return { from, to };
}

function gregorianPreset(preset: "this_month" | "last_month" | "this_year" | "last_year", context: ShopContext): DayRange {
    const today = resolvePreset("today", context.now, context.timezone).from;
    const [y, m] = today.split("-").map(Number) as [number, number];
    const pad = (n: number) => String(n).padStart(2, "0");
    const monthStart = `${y}-${pad(m)}-01`;
    if (preset === "this_month") return { from: monthStart, to: today };
    if (preset === "last_month") {
        const end = addDays(monthStart, -1);
        return { from: `${end.slice(0, 7)}-01`, to: end };
    }
    if (preset === "this_year") return { from: `${y}-01-01`, to: today };
    return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
}

function windowQuery(kind: WindowKind, range: DayRange, timezone: string): Query {
    if (kind === "days" || kind === "optional_days") return { date_from: range.from, date_to: range.to };
    if (kind === "instants") {
        const [fy, fm, fd] = range.from.split("-").map(Number) as [number, number, number];
        const [ty, tm, td] = addDays(range.to, 1).split("-").map(Number) as [number, number, number];
        return {
            from: zonedToUtc({ y: fy, m: fm, d: fd }, { h: 0, mi: 0, s: 0 }, timezone).toISOString(),
            to: new Date(zonedToUtc({ y: ty, m: tm, d: td }, { h: 0, mi: 0, s: 0 }, timezone).getTime() - 1).toISOString(),
        };
    }
    return {};
}

function periodOut(range: DayRange, timezone: string) {
    return { from: dayOut(range.from, timezone), to: dayOut(range.to, timezone), label: rangeLabel(range) };
}

interface Fetched {
    totals: Record<string, unknown> | null;
    rows: Array<Record<string, unknown>>;
    totalRows?: number;
    lastPage?: number;
    comparisonTotals?: Record<string, unknown> | null;
    generatedAt: string | null;
}

/** Read any report body into totals + rows. */
export function readReport(body: unknown): Fetched {
    const record = (body ?? {}) as Record<string, unknown>;
    const generatedAt = text(record.generated_at) ?? text((record.data as Record<string, unknown> | undefined)?.generated_at);
    if (Array.isArray(record.data)) {
        const page = readPage<Record<string, unknown>>(record);
        return {
            totals: (record.totals as Record<string, unknown> | undefined) ?? null,
            rows: page.rows,
            totalRows: page.meta.total,
            lastPage: page.meta.lastPage,
            generatedAt,
        };
    }
    if (record.totals !== undefined) {
        const comparison = record.comparison as { totals?: Record<string, unknown> } | null | undefined;
        return {
            totals: record.totals as Record<string, unknown>,
            rows: Array.isArray(record.intervals) ? (record.intervals as Array<Record<string, unknown>>) : [],
            comparisonTotals: comparison === undefined ? undefined : (comparison?.totals ?? null),
            generatedAt,
        };
    }
    if (typeof record.data === "object" && record.data !== null) {
        return { totals: record.data as Record<string, unknown>, rows: [], generatedAt };
    }
    return { totals: null, rows: [], generatedAt };
}

async function fetchReport(ctx: ToolContext, report: ReportSpec, query: Query): Promise<Fetched> {
    const response = await ctx.api.request({ route: report.route, method: "GET", path: report.path, query });
    return readReport(response.data);
}

function summaryText(name: ReportName, structured: Output): string {
    const parts = [`Report ${name}${structured.period ? ` for ${structured.period.label} (Jalali)` : ""}.`];
    if (structured.totals !== null) {
        const pairs = Object.entries(structured.totals)
            .filter(
                ([, value]) => typeof value === "number" || (typeof value === "object" && value !== null && "display" in value),
            )
            .slice(0, 10)
            .map(([key, value]) => `${key} ${typeof value === "number" ? value : (value as { display: string }).display}`);
        if (pairs.length > 0) parts.push(`Totals: ${pairs.join(", ")}.`);
    }
    if (structured.comparison?.totals) parts.push(`Comparison period ${structured.comparison.period.label} included.`);
    parts.push(`${structured.rows.length} row(s)${structured.next_cursor ? "; more with next_cursor" : ""}.`);
    return parts.join(" ");
}

export const reportRun: ToolDefinition<typeof input, typeof output> = {
    name: "report_run",
    title: "Run a report",
    description:
        "Run a report / گزارش: sales, revenue, orders, products, categories, coupons, taxes, stock, top products or categories, audience (visitors, sources, pages), customer insight or provinces, for a preset or Jalali/ISO period, optionally compared with the previous period or year. Money as {rial, toman, display}.",
    toolset: "analytics",
    access: "read",
    capability: "analytics.view",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: [...new Set(Object.values(REPORT_SPECS).map((entry) => entry.route))],
    async handler(args, ctx) {
        const { cursor, limit, ...filters } = args;
        const page = readCursor(cursor, limit, filters);
        const context = await conventionsOf(ctx);
        const calendar = args.calendar ?? "jalali";
        const report = REPORT_SPECS[args.report];
        const hasWindow = report.window !== "none";
        const range = hasWindow ? windowOf(args, context, calendar) : null;
        if (range !== null && rangeDays(range) > 1_096) {
            throw toolError("INVALID_INPUT", "A report covers at most three years.", { field: "period" });
        }
        const compare = args.compare ?? "none";
        const compareRange =
            range === null || compare === "none"
                ? null
                : compare === "previous_period"
                  ? previousPeriod(range)
                  : previousYear(range, calendar);

        const query: Query = range === null ? {} : windowQuery(report.window, range, context.timezone);
        if (report.chart) {
            query.calendar = calendar;
            if (args.interval !== undefined) query.interval = args.interval;
        }
        if (report.nativeCompare && compareRange !== null) {
            query.compare_from = compareRange.from;
            query.compare_to = compareRange.to;
        }
        if (report.paged) {
            query.page = page.page;
            query.limit = page.limit;
        }
        if (report.limited) query.limit = Math.min(page.limit, 50);

        const [main, compared] = await Promise.all([
            fetchReport(ctx, report, query),
            compareRange !== null && !report.nativeCompare && report.window !== "none"
                ? fetchReport(ctx, report, {
                      ...query,
                      ...windowQuery(report.window, compareRange, context.timezone),
                      page: 1,
                      limit: 1,
                  })
                : Promise.resolve(null),
        ]);

        let rows = main.rows;
        let nextCursorValue: string | null = null;
        let totalRows = main.totalRows;
        if (report.paged) {
            nextCursorValue = (main.lastPage ?? 1) > page.page ? encodeCursor(page.page + 1, page.limit, filters) : null;
        } else if (!report.limited) {
            totalRows = rows.length;
            const start = (page.page - 1) * page.limit;
            nextCursorValue = rows.length > start + page.limit ? encodeCursor(page.page + 1, page.limit, filters) : null;
            rows = rows.slice(start, start + page.limit);
        }

        const comparisonTotals = report.nativeCompare ? main.comparisonTotals : compared?.totals;
        const shapedRows = rows.map((entry) => shapeRecord(entry, context));
        const build = (kept: readonly Record<string, unknown>[]): Output => {
            const result: Output = {
                report: args.report,
                period: range === null ? null : periodOut(range, context.timezone),
                totals: main.totals === null ? null : shapeRecord(main.totals, context),
                rows: [...kept],
                next_cursor: nextCursorValue,
                generated_at: maybeDateOut(main.generatedAt, context.timezone),
                admin_url: ctx.adminUrl(adminPath(report.admin)),
            };
            if (totalRows !== undefined) result.total_rows = totalRows;
            if (compareRange !== null && comparisonTotals !== undefined) {
                result.comparison = {
                    period: periodOut(compareRange, context.timezone),
                    totals: comparisonTotals === null ? null : shapeRecord(comparisonTotals, context),
                };
            }
            return result;
        };
        const fitted = fitItems(shapedRows, build);
        const structured = fitted.truncated ? { ...build(fitted.kept), truncated: true, hint: NARROW_HINT } : build(fitted.kept);
        return ok(structured, summaryText(args.report, structured));
    },
};
