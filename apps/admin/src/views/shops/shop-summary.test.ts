import { describe, expect, it } from "vitest";

import type { StaffShopSummary } from "#/lib/queries/shops-summary";

import { compactMoney, filterShops, type ShopEntry, shopBilling, shopLiveStatus, sortShops } from "./shop-summary";

function entry(
    id: number,
    slug: string,
    name: string,
    extra: { status?: string; activity?: string | null; revenue?: number | null; awaiting?: number; brand?: string } = {},
): ShopEntry {
    const summary = {
        shop_id: id,
        slug,
        role: "owner",
        storefront_url: `https://${slug}.raayti.com`,
        address: `${slug}.raayti.com`,
        has_custom_domain: false,
        maintenance: false,
        plan: null,
        subscription: null,
        last_activity_at: extra.activity ?? null,
        brand: { name: extra.brand ?? null, tagline: null, accent: null, accent_foreground: null },
        currency: { code: "IRT", symbol: "تومان", base_ratio: 10 },
        metrics: {
            orders_today: 0,
            orders_30d: 0,
            revenue_today: 0,
            revenue_30d: extra.revenue === undefined ? 0 : extra.revenue,
            revenue_series: [],
            awaiting_shipment: extra.awaiting ?? 0,
            overdue: 0,
            pending_reviews: 0,
            open_returns: 0,
        },
    } as StaffShopSummary;
    return {
        membership: { membership_id: id, role: "owner", shop: { id, slug, name, logo: null, status: extra.status ?? "active" } },
        summary,
    };
}

const a = entry(1, "aurora", "Aurora", { activity: "2026-12-20T10:00:00Z", revenue: 500, brand: "آرورا" });
const b = entry(2, "mehr", "Mehr", { activity: "2026-12-21T10:00:00Z", revenue: null, awaiting: 9 });
const c = entry(3, "kasra", "Kasra", { status: "suspended", activity: "2026-12-21T11:00:00Z", revenue: 900 });

describe("shop list rules", () => {
    it("sorts by last opened, then team activity, with unavailable shops last", () => {
        expect(sortShops([a, b, c], "recent", null, "fa").map((e) => e.membership.shop.slug)).toEqual([
            "mehr",
            "aurora",
            "kasra",
        ]);
        expect(sortShops([a, b, c], "recent", "aurora", "fa").map((e) => e.membership.shop.slug)).toEqual([
            "aurora",
            "mehr",
            "kasra",
        ]);
    });

    it("sorts by sales with hidden numbers last, and by open work", () => {
        expect(sortShops([b, a], "sales", null, "fa").map((e) => e.membership.shop.slug)).toEqual(["aurora", "mehr"]);
        expect(sortShops([a, b], "attention", null, "fa").map((e) => e.membership.shop.slug)).toEqual(["mehr", "aurora"]);
    });

    it("finds a shop by name, storefront name, slug or address, folding Arabic letters", () => {
        expect(filterShops([a, b], "آرو").map((e) => e.membership.shop.slug)).toEqual(["aurora"]);
        expect(filterShops([a, b], "MEHR").map((e) => e.membership.shop.slug)).toEqual(["mehr"]);
        expect(filterShops([a, b], "  ")).toHaveLength(2);
    });

    it("reads live and billing state", () => {
        expect(shopLiveStatus(c)).toBe("suspended");
        expect(shopLiveStatus({ ...a, summary: { ...a.summary!, maintenance: true } })).toBe("maintenance");
        const now = new Date("2026-12-21T00:00:00Z");
        const trial = (ends: string | null) =>
            shopBilling(
                { ...a.summary!, subscription: { status: "trialing", trial_ends_at: ends, current_period_end: null } },
                now,
            );
        expect(trial("2026-12-24T00:00:00Z")).toEqual({ kind: "trial", daysLeft: 3 });
        expect(trial("2026-12-19T00:00:00Z")).toEqual({ kind: "trialEnded" });
        expect(shopBilling(a.summary, now)).toBeNull();
    });

    it("shows money compact in the display currency", () => {
        expect(compactMoney(25_000_000_000, { code: "IRT", symbol: "تومان", base_ratio: 10 }, "en")).toBe("2.5B Toman");
    });
});
