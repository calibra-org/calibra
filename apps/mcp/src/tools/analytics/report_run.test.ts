import { describe, expect, it } from "vitest";

import { ToolError } from "../../api/errors";
import { jalaliOf } from "../../conventions/dates";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { readReport, REPORT_SPECS, reportRun } from "./report_run";

const SALES = {
    totals: { orders_count: 12, gross_sales: 45_000_000, net_sales: 40_000_000, avg_order_value: "3750000" },
    intervals: [
        { date: "2026-12-06", date_end: "2026-12-06", orders_count: 5, net_sales: 20_000_000 },
        { date: "2026-12-07", date_end: "2026-12-07", orders_count: 7, net_sales: 20_000_000 },
    ],
    comparison: { totals: { orders_count: 8, net_sales: 30_000_000 } },
    period: {},
    generated_at: "2026-12-07T06:00:00.000Z",
};

describe("report_run", () => {
    it("runs sales for a Jalali-month preset with the previous period compared natively", async () => {
        const api = stubApi({ "admin.reports.sales_stats": SALES });
        const out = await runOk(
            reportRun,
            { report: "sales", period: "this_month", compare: "previous_period", interval: "day" },
            makeCtx(api),
        );
        expect(api.calls).toHaveLength(1);
        expect(api.calls[0]).toMatchObject({
            path: "/api/v1/admin/reports/sales-stats",
            query: {
                date_from: "2026-11-22",
                date_to: "2026-12-07",
                calendar: "jalali",
                interval: "day",
                compare_from: "2026-11-06",
                compare_to: "2026-11-21",
            },
        });
        expect(api.calls[0]!.query).not.toHaveProperty("fresh");
        expect(out.period).toMatchObject({
            from: { iso: "2026-11-22", jalali: "1405-09-01" },
            to: { jalali: "1405-09-16" },
            label: "1405-09-01 – 1405-09-16",
        });
        expect(out.totals.net_sales).toMatchObject({ rial: 40_000_000, toman: 4_000_000 });
        expect(out.totals.avg_order_value.rial).toBe(3_750_000);
        expect(out.totals.orders_count).toBe(12);
        expect(out.rows[0]).toMatchObject({ date: { iso: "2026-12-06", jalali: "1405-09-15" }, orders_count: 5 });
        expect(out.comparison).toMatchObject({ period: { label: "1405-08-15 – 1405-08-30" }, totals: { orders_count: 8 } });
        expect(out.admin_url).toBe("https://dashboard.raayti.test/volta/analytics");
        expect(out.generated_at.iso).toBe("2026-12-07T06:00:00Z");
    });

    it("pages a table report with the server's page and limit", async () => {
        const api = stubApi({
            "admin.reports.products": {
                data: [{ product_id: 1, name: { fa: "کیف", en: "Bag" }, net_sales: 10_000_000, items_sold: 3 }],
                meta: { total: 30, lastPage: 3 },
            },
        });
        const first = await runOk(
            reportRun,
            { report: "products", period: { from: "1405-09-01", to: "1405-09-16" }, limit: 10 },
            makeCtx(api),
        );
        expect(api.calls[0]!.query).toMatchObject({ date_from: "2026-11-22", date_to: "2026-12-07", page: 1, limit: 10 });
        expect(first.rows[0]).toEqual({
            product_id: 1,
            name: "کیف",
            net_sales: expect.objectContaining({ rial: 10_000_000 }),
            items_sold: 3,
        });
        expect(first.total_rows).toBe(30);
        await runOk(
            reportRun,
            { report: "products", period: { from: "1405-09-01", to: "1405-09-16" }, cursor: first.next_cursor },
            makeCtx(api),
        );
        expect(api.calls[1]!.query).toMatchObject({ page: 2, limit: 10 });
    });

    it("compares a table report by fetching the earlier window's totals", async () => {
        const api = stubApi({
            "admin.reports.coupons": (request: ApiRequest) => ({
                data: [],
                meta: { total: 0 },
                totals: { amount: request.query?.date_from === "2026-12-07" ? 5_000_000 : 1_000_000 },
            }),
        });
        const out = await runOk(reportRun, { report: "coupons", period: "today", compare: "previous_period" }, makeCtx(api));
        expect(api.calls.map((call) => call.query?.date_from)).toEqual(["2026-12-07", "2026-12-06"]);
        expect(out.totals.amount.rial).toBe(5_000_000);
        expect(out.comparison.totals.amount.rial).toBe(1_000_000);
    });

    it("sends no window for stock and answers period null", async () => {
        const api = stubApi({ "admin.reports.stock": { data: [{ id: 1, name: "کیف", stock_quantity: 2 }], meta: { total: 1 } } });
        const out = await runOk(reportRun, { report: "stock", period: "today" }, makeCtx(api));
        expect(api.calls[0]!.query).toEqual({ page: 1, limit: 20 });
        expect(out.period).toBeNull();
    });

    it("reads the customer insight object as totals", async () => {
        const api = stubApi({
            "admin.insights.customers": { data: { total_customers: 120, avg_lifetime_spend_minor: 9_000_000 } },
        });
        const out = await runOk(reportRun, { report: "customers_insight", period: "last_30_days" }, makeCtx(api));
        expect(out.totals).toMatchObject({ total_customers: 120, avg_lifetime_spend_minor: { rial: 9_000_000 } });
        expect(out.rows).toEqual([]);
    });

    it("sends provinces ISO instants for whole shop days and reads string money", async () => {
        const api = stubApi({
            "admin.insights.regional.provinces": { data: [{ code: "THR", orders: 4, revenue_minor: "12000000" }] },
        });
        const out = await runOk(reportRun, { report: "provinces", period: "today" }, makeCtx(api));
        expect(api.calls[0]!.query).toEqual({ from: "2026-12-06T20:30:00.000Z", to: "2026-12-07T20:29:59.999Z" });
        expect(out.rows[0].revenue_minor.rial).toBe(12_000_000);
    });

    it("uses Gregorian months when asked and compares with the previous Gregorian year", async () => {
        const api = stubApi({ "admin.reports.sales_stats": SALES });
        await runOk(
            reportRun,
            { report: "sales", period: "this_month", calendar: "gregorian", compare: "previous_year" },
            makeCtx(api),
        );
        expect(api.calls[0]!.query).toMatchObject({
            date_from: "2026-12-01",
            date_to: "2026-12-07",
            calendar: "gregorian",
            compare_from: "2025-12-01",
            compare_to: "2025-12-07",
        });
    });

    it("compares with the previous Jalali year by default", async () => {
        const api = stubApi({ "admin.reports.audience": { ...SALES, totals: { visitors: 10 } } });
        await runOk(reportRun, { report: "audience", period: "this_month", compare: "previous_year" }, makeCtx(api));
        expect(jalaliOf(String(api.calls[0]!.query?.compare_from))).toBe("1404-09-01");
    });

    it("refuses a reversed or over-long period", async () => {
        const api = stubApi({});
        const run = (period: unknown) => reportRun.handler(reportRun.input.parse({ report: "sales", period }), makeCtx(api));
        await expect(run({ from: "2026-12-07", to: "2026-12-01" })).rejects.toThrow(ToolError);
        await expect(run({ from: "2020-01-01", to: "2026-12-01" })).rejects.toThrow(ToolError);
        expect(api.calls).toEqual([]);
    });

    it("maps every report to a route and an analytics page", () => {
        for (const [name, spec] of Object.entries(REPORT_SPECS)) {
            expect(spec.path, name).toMatch(/^\/api\/v1\/admin\/(reports|insights)\//);
        }
        expect(reportRun.apiRoutes).toHaveLength(15);
    });

    it("reads the three body shapes", () => {
        expect(readReport({ data: [{ a: 1 }], meta: { total: 1 } }).rows).toEqual([{ a: 1 }]);
        expect(readReport(SALES).comparisonTotals).toEqual({ orders_count: 8, net_sales: 30_000_000 });
        expect(readReport({ data: { x: 1 } }).totals).toEqual({ x: 1 });
        expect(readReport(null)).toEqual({ totals: null, rows: [], generatedAt: null });
    });
});
