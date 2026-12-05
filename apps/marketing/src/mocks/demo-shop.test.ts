import { describe, expect, it } from "vitest";

import { compactMillions, compactMillionsSteps, money, num, orderNo, shopTimeLabel, signedDelta } from "./dashboard-format";
import {
    deltaPercent,
    incomingOrder,
    kpis,
    linesTotal,
    order1046,
    order1046Refund,
    order1048,
    order1048Total,
    ordersList,
    orderTabs,
    processingChip,
    products,
    recentOrders,
    RIAL_PER_TOMAN,
    statuses,
    statusTotal,
    timeline,
} from "./demo-shop";

/** Any ASCII or Arabic-Indic digit: rendered figures must be Persian (U+06F0–06F9) only. */
const NON_PERSIAN_DIGIT = /[0-9٠-٩]/;

const statusCount = (key: (typeof statuses)[number]["key"]) => statuses.find((slice) => slice.key === key)?.count;

describe("demo shop arithmetic", () => {
    it("#1048 totals 21,900,000 + 1,400,000 = 23,300,000 Toman", () => {
        expect(order1048Total).toBe(23_300_000 * RIAL_PER_TOMAN);
        expect(products.phone.price).toBe(21_900_000 * RIAL_PER_TOMAN);
        expect(products.charger.price).toBe(1_400_000 * RIAL_PER_TOMAN);
        expect(money(order1048Total)).toBe("۲۳٬۳۰۰٬۰۰۰\u00a0تومان");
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
        expect(compactMillions(kpis.revenueToday.value.before).amount).toBe("۴۵۸٫۳");
        expect(compactMillions(kpis.revenueToday.value.after).amount).toBe("۴۸۱٫۶");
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

    it("the revenue sparkline covers 14 days, today lifted by #1048 alone", () => {
        const revenue = kpis.revenueToday.series;
        expect(revenue.before).toHaveLength(14);
        expect(revenue.before.at(-1)).toBe(kpis.revenueToday.value.before);
        expect(revenue.before.at(-2)).toBe(kpis.revenueToday.comparison);
        expect(revenue.after.at(-1)! - revenue.before.at(-1)!).toBe(order1048Total);
    });

    it("the new-customers sparkline is a slow climb: small steps, at most three turns", () => {
        const series = kpis.newCustomers.series.before;
        const range = Math.max(...series) - Math.min(...series);
        const moves = series
            .slice(1)
            .map((value, index) => value - series[index]!)
            .filter((step) => step !== 0);
        const turns = moves.filter((step, index) => index > 0 && Math.sign(step) !== Math.sign(moves[index - 1]!));
        for (const step of moves) expect(Math.abs(step)).toBeLessThanOrEqual(range * 0.3);
        expect(turns.length).toBeLessThanOrEqual(3);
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

describe("the revenue count (craft §3.4 S3)", () => {
    it("counts ۴۵۸٫۳ → ۴۸۱٫۶ in six one-decimal steps, each as wide as the figure", () => {
        const { before, after } = kpis.revenueToday.value;
        const steps = compactMillionsSteps(before, after, 6);
        expect(compactMillions(before).amount).toBe("۴۵۸٫۳");
        expect(steps).toEqual(["۴۶۲٫۲", "۴۶۶٫۱", "۴۷۰٫۰", "۴۷۳٫۸", "۴۷۷٫۷", "۴۸۱٫۶"]);
        expect(steps.at(-1)).toBe(compactMillions(after).amount);
        for (const step of steps) expect([...step]).toHaveLength([...compactMillions(after).amount].length);
    });
});

describe("chapter 2's orders list", () => {
    it("lists eight orders, newest first, with #1048 already shipped", () => {
        expect(ordersList.map((order) => order.number)).toEqual([1048, 1047, 1046, 1045, 1044, 1043, 1042, 1041]);
        expect(ordersList[0]).toMatchObject({ total: order1048Total, status: order1048.status.after });
    });

    it("agrees with the dashboard's recent orders on every shared row", () => {
        for (const recent of recentOrders) {
            expect(ordersList.find((order) => order.number === recent.number)).toMatchObject(recent);
        }
    });

    it("pays only through the live gateways or cash on delivery (analysis 08 §0.2)", () => {
        for (const { payment } of ordersList) expect(["zarinpal", "zibal", "cod"]).toContain(payment.method);
        expect(ordersList.find((order) => order.payment.method === "cod")?.payment.state).toBe("awaiting_collection");
    });

    it("#1046's lines plus shipping equal its total, and the refund is one pair of earbuds", () => {
        const total = recentOrders.find((order) => order.number === 1046)?.total;
        expect(linesTotal(order1046.lines) + order1046.shippingTotal).toBe(total);
        expect(order1046Refund).toBe(9_800_000 * RIAL_PER_TOMAN);
        expect(money(order1046Refund)).toBe("۹٬۸۰۰٬۰۰۰\u00a0تومان");
    });
});
