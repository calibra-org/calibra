import { describe, expect, it } from "vitest";

import { compactMillions, money, num, orderNo, shopTimeLabel, signedDelta } from "./dashboard-format";
import {
    deltaPercent,
    incomingOrder,
    kpis,
    order1048,
    order1048Total,
    orderTabs,
    processingChip,
    products,
    recentOrders,
    RIAL_PER_TOMAN,
    statuses,
    statusTotal,
    timeline,
    trend,
    trendTotals,
} from "./demo-shop";

/** Any ASCII or Arabic-Indic digit: rendered figures must be Persian (U+06F0–06F9) only. */
const NON_PERSIAN_DIGIT = /[0-9٠-٩]/;

const statusCount = (key: (typeof statuses)[number]["key"]) => statuses.find((slice) => slice.key === key)?.count;

describe("demo shop arithmetic", () => {
    it("#1048 totals 2 × 560,000 + 720,000 = 1,840,000 Toman", () => {
        expect(order1048Total).toBe(1_840_000 * RIAL_PER_TOMAN);
        expect(products.coffee.price).toBe(560_000 * RIAL_PER_TOMAN);
        expect(products.frenchPress.price).toBe(720_000 * RIAL_PER_TOMAN);
        expect(money(order1048Total)).toBe("۱٬۸۴۰٬۰۰۰\u00a0تومان");
    });

    it("the donut adds up to 67 and agrees with chapter 2's status tabs", () => {
        expect(statusTotal).toBe(67);
        expect(statusCount("completed")).toBe(orderTabs.completed);
        expect(statusCount("processing")).toBe(orderTabs.processing);
        expect(statusCount("pending")).toBe(orderTabs.pending);
        expect(orderTabs).toEqual({ all: 78, pending: 6, processing: 11, onHold: 2, completed: 48 });
        expect(orderTabs.all).toBeGreaterThanOrEqual(
            orderTabs.pending + orderTabs.processing + orderTabs.onHold + orderTabs.completed,
        );
    });

    it("the order moves today's KPIs by exactly itself", () => {
        expect(kpis.ordersToday.value.after - kpis.ordersToday.value.before).toBe(1);
        expect(kpis.revenueToday.value.after - kpis.revenueToday.value.before).toBe(order1048Total);
        expect(compactMillions(kpis.revenueToday.value.before).amount).toBe("۴۵٫۸");
        expect(compactMillions(kpis.revenueToday.value.after).amount).toBe("۴۷٫۶");
        expect(kpis.awaitingShipment.peak).toBe(kpis.awaitingShipment.value.before + 1);
        expect(kpis.awaitingShipment.value.after).toBe(kpis.awaitingShipment.value.before);
    });

    it("every delta is derived from its comparison figure and grows with the order", () => {
        const orders = kpis.ordersToday;
        const revenue = kpis.revenueToday;
        expect(signedDelta(deltaPercent(orders.value.before, orders.comparison))).toContain("۱۵٫۶");
        expect(signedDelta(deltaPercent(orders.value.after, orders.comparison))).toContain("۱۸٫۸");
        expect(deltaPercent(revenue.value.after, revenue.comparison)).toBeGreaterThan(
            deltaPercent(revenue.value.before, revenue.comparison),
        );
        expect(orders.series.before.at(-1)).toBe(orders.value.before);
        expect(orders.series.after.at(-1)).toBe(orders.value.after);
        expect(orders.series.before.at(-2)).toBe(orders.comparison);
        expect(revenue.series.after.at(-1)).toBe(revenue.value.after);
    });

    it("the trend's today is the KPI's revenue, and the series cover 14 days", () => {
        expect(trend.days).toHaveLength(14);
        expect(trend.days.at(-1)).toBe(14);
        expect(trend.current.before.at(-1)).toBe(kpis.revenueToday.value.before);
        expect(trend.current.after.at(-1)).toBe(kpis.revenueToday.value.after);
        expect(trend.current.before.at(-2)).toBe(kpis.revenueToday.comparison);
        expect(trend.previous).toHaveLength(14);
        expect(trendTotals.current.after - trendTotals.current.before).toBe(order1048Total);
    });

    it("the sidebar chip follows the processing queue: 11 → 12 → 11", () => {
        expect(processingChip).toEqual({ before: 11, peak: 12, after: 11 });
        expect(processingChip.before).toBe(orderTabs.processing);
    });

    it("#1048 lands on top of the recent orders, newer than every listed row", () => {
        expect(incomingOrder.number).toBe(recentOrders[0]!.number + 1);
        expect(recentOrders.map((order) => order.number)).toEqual([1047, 1046, 1045, 1044, 1043]);
        expect(incomingOrder.total).toBe(order1048Total);
        expect(timeline.added.time > timeline.before[0]!.time).toBe(true);
    });

    it("renders every figure in Persian digits", () => {
        const rendered = [
            ...recentOrders.flatMap((order) => [orderNo(order.number), money(order.total), shopTimeLabel(order.placed)]),
            orderNo(order1048.number),
            num(kpis.ordersToday.value.after),
            compactMillions(kpis.revenueToday.value.after).amount,
            signedDelta(deltaPercent(kpis.revenueToday.value.after, kpis.revenueToday.comparison)),
            num(statusTotal),
            order1048.phone,
            order1048.shipping.estimate,
        ];
        for (const text of rendered) expect(text).not.toMatch(NON_PERSIAN_DIGIT);
    });

    it("keeps every product name short enough to show whole in the sheet and top products", () => {
        for (const product of Object.values(products)) expect([...product.name].length).toBeLessThanOrEqual(22);
    });
});
