import { describe, expect, it } from "vitest";

import type { RecsMaturity, RecsWidgetRow } from "#/lib/queries/recommendations";

import { fillDaily, maturityLines, percentOf, sortWidgets } from "./recs-page-lib";

const maturity = (overrides: Partial<RecsMaturity>): RecsMaturity => ({
    tier: 0,
    last_run_at: null,
    ranked_by: "engagement",
    views_90d: 400,
    sellable: 12,
    orders_90d: 5,
    best_seller_items: 1,
    products_with_lists: 0,
    pairs: { co_view: 0, co_cart: 0, co_buy: 0 },
    next_tier: { tier: 1, views_needed: 600, sellable_needed: 18 },
    best_sellers: { orders_needed: 15, items_needed: 3 },
    ...overrides,
});

describe("Analytics → Recommendations (pure)", () => {
    it("rates become percent units; a missing rate stays missing", () => {
        expect(percentOf(0.125)).toBe(12.5);
        expect(percentOf(null)).toBeNull();
    });

    it("fills every day of the window, zero where there were no rows", () => {
        expect(
            fillDaily({ from: "2026-12-01", to: "2026-12-03" }, [{ day: "2026-12-02", clicks: 4 }], (row) => row.clicks),
        ).toEqual([
            { date: "2026-12-01", value: 0 },
            { date: "2026-12-02", value: 4 },
            { date: "2026-12-03", value: 0 },
        ]);
    });

    it("lists the busiest widgets first", () => {
        const row = (widget: RecsWidgetRow["widget"], impressions: number) => ({ widget, impressions }) as RecsWidgetRow;
        expect(sortWidgets([row("similar", 3), row("deals_for_you", 9)]).map((r) => r.widget)).toEqual([
            "deals_for_you",
            "similar",
        ]);
    });

    it("says where the shop's data stands and what unlocks next", () => {
        expect(maturityLines(undefined)).toEqual([{ key: "unknown" }]);
        expect(maturityLines(maturity({ tier: null }))).toEqual([{ key: "unknown" }]);
        expect(maturityLines(maturity({}))).toEqual([
            { key: "tier", tier: 0 },
            { key: "nextViews", tier: 1, count: 600, sellable: 18 },
            { key: "bestSellersNeed", orders: 15, items: 3 },
        ]);
        expect(
            maturityLines(maturity({ tier: 3, next_tier: null, best_sellers: { orders_needed: 0, items_needed: 0 } })),
        ).toEqual([{ key: "tier", tier: 3 }, { key: "top" }, { key: "bestSellersReady" }]);
    });
});
