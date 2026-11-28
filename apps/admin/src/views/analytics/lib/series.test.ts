import { describe, expect, it } from "vitest";

import type { ReportCouponsStats, ReportSalesStats } from "#/lib/queries/analytics";

import { couponsSeries, salesSeries } from "./series";

function salesStats(orders: number[], compareOrders?: number[]): ReportSalesStats {
    return {
        intervals: orders.map((value, index) => ({ date: `2026-11-0${index + 1}`, orders: value, net_sales: value * 10 })),
        comparison:
            compareOrders === undefined
                ? null
                : {
                      intervals: compareOrders.map((value, index) => ({
                          date: `2026-10-0${index + 1}`,
                          orders: value,
                          net_sales: value,
                      })),
                  },
    } as unknown as ReportSalesStats;
}

describe("salesSeries", () => {
    it("projects one metric and merges the comparison window by index", () => {
        expect(salesSeries(salesStats([3, 5], [1]), "orders")).toEqual([
            { date: "2026-11-01", value: 3, compare: 1 },
            { date: "2026-11-02", value: 5, compare: undefined },
        ]);
    });

    it("returns the same array for the same payload and metric", () => {
        const stats = salesStats([1, 2, 3]);
        expect(salesSeries(stats, "orders")).toBe(salesSeries(stats, "orders"));
    });

    it("keeps metrics of one payload apart", () => {
        const stats = salesStats([1, 2]);
        const orders = salesSeries(stats, "orders");
        const net = salesSeries(stats, "net_sales");
        expect(net).not.toBe(orders);
        expect(net.map((p) => p.value)).toEqual([10, 20]);
        expect(orders.map((p) => p.value)).toEqual([1, 2]);
    });

    it("recomputes for a new payload with equal content", () => {
        const first = salesSeries(salesStats([1, 2]), "orders");
        const second = salesSeries(salesStats([1, 4]), "orders");
        expect(second).not.toBe(first);
        expect(second.map((p) => p.value)).toEqual([1, 4]);
    });

    it("hands back one shared empty array while stats are loading", () => {
        expect(salesSeries(undefined, "orders")).toEqual([]);
        expect(salesSeries(undefined, "orders")).toBe(salesSeries(undefined, "net_sales"));
    });
});

describe("couponsSeries", () => {
    it("memoises per payload like salesSeries", () => {
        const stats = {
            intervals: [{ date: "2026-11-01", amount: 7, orders_count: 2 }],
            comparison: null,
        } as unknown as ReportCouponsStats;
        const series = couponsSeries(stats, "amount" as keyof ReportCouponsStats["intervals"][number]);
        expect(series).toEqual([{ date: "2026-11-01", value: 7, compare: undefined }]);
        expect(couponsSeries(stats, "amount" as keyof ReportCouponsStats["intervals"][number])).toBe(series);
    });
});
