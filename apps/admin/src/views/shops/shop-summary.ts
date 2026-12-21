import type { AdminSchemas } from "@raayti/sdk";

import type { StaffShopSummary } from "#/lib/queries/shops-summary";

type Membership = AdminSchemas["schemas"]["StaffMembership"];

/** One card of the shop list: the membership (always there) and its summary (once loaded). */
export interface ShopEntry {
    membership: Membership;
    summary: StaffShopSummary | undefined;
}

export const SHOP_SORTS = ["recent", "name", "sales", "attention"] as const;
export type ShopSort = (typeof SHOP_SORTS)[number];

/** The shop list shows search and sort from this many shops on. */
export const TOOLBAR_FROM = 4;

/** The one status pill a card shows, worst first: suspended, closed, maintenance, else live. */
export type ShopLiveStatus = "suspended" | "archived" | "maintenance" | "live";

export function shopLiveStatus(entry: ShopEntry): ShopLiveStatus {
    const status = entry.membership.shop.status;
    if (status === "suspended") return "suspended";
    if (status === "archived") return "archived";
    if (entry.summary?.maintenance) return "maintenance";
    return "live";
}

/** The billing state worth a pill: a running or ended trial, an overdue payment, a cancellation. */
export type ShopBilling =
    | { kind: "trial"; daysLeft: number }
    | { kind: "trialEnded" }
    | { kind: "pastDue" }
    | { kind: "canceled" }
    | null;

const DAY_MS = 86_400_000;

export function shopBilling(summary: StaffShopSummary | undefined, now: Date = new Date()): ShopBilling {
    const sub = summary?.subscription;
    if (!sub) return null;
    if (sub.status === "trialing") {
        if (!sub.trial_ends_at) return { kind: "trial", daysLeft: 0 };
        const left = Math.ceil((new Date(sub.trial_ends_at).getTime() - now.getTime()) / DAY_MS);
        return left < 0 ? { kind: "trialEnded" } : { kind: "trial", daysLeft: left };
    }
    if (sub.status === "past_due") return { kind: "pastDue" };
    if (sub.status === "canceled") return { kind: "canceled" };
    return null;
}

/** Open work across the queue, reviews and returns (what the role may see; hidden counts add nothing). */
export function openWork(summary: StaffShopSummary | undefined): number {
    const m = summary?.metrics;
    if (!m) return 0;
    return (m.awaiting_shipment ?? 0) + (m.pending_reviews ?? 0) + (m.open_returns ?? 0);
}

/** Lower-cased, with Arabic ي / ك folded to Persian ی / ک so either keyboard finds a shop. */
function fold(value: string): string {
    return value.toLocaleLowerCase().replaceAll("ي", "ی").replaceAll("ك", "ک").trim();
}

/** Shops whose name, storefront name, slug or address contains `query`. */
export function filterShops(entries: readonly ShopEntry[], query: string): ShopEntry[] {
    const needle = fold(query);
    if (needle === "") return [...entries];
    return entries.filter((entry) =>
        [entry.membership.shop.name, entry.membership.shop.slug, entry.summary?.brand.name, entry.summary?.address]
            .filter((value): value is string => typeof value === "string")
            .some((value) => fold(value).includes(needle)),
    );
}

function activityTime(entry: ShopEntry): number {
    const at = entry.summary?.last_activity_at;
    return at ? new Date(at).getTime() : 0;
}

/**
 * Sorted copy. `recent`: the shop you opened last, then the team's latest activity. `sales`: 30-day
 * revenue (a hidden number sorts last). `attention`: open work. Ties keep the API order (oldest shop
 * first); unavailable shops always sink to the end.
 */
export function sortShops(entries: readonly ShopEntry[], sort: ShopSort, lastShop: string | null, locale: string): ShopEntry[] {
    const indexed = entries.map((entry, index) => ({ entry, index }));
    const unavailable = (entry: ShopEntry) => {
        const status = shopLiveStatus(entry);
        return status === "suspended" || status === "archived" ? 1 : 0;
    };
    const compare = (a: ShopEntry, b: ShopEntry): number => {
        switch (sort) {
            case "name":
                return a.membership.shop.name.localeCompare(b.membership.shop.name, locale);
            case "sales":
                return (b.summary?.metrics?.revenue_30d ?? -1) - (a.summary?.metrics?.revenue_30d ?? -1);
            case "attention":
                return openWork(b.summary) - openWork(a.summary);
            default: {
                const lastA = a.membership.shop.slug === lastShop ? 1 : 0;
                const lastB = b.membership.shop.slug === lastShop ? 1 : 0;
                return lastB - lastA || activityTime(b) - activityTime(a);
            }
        }
    };
    return indexed
        .toSorted((a, b) => unavailable(a.entry) - unavailable(b.entry) || compare(a.entry, b.entry) || a.index - b.index)
        .map(({ entry }) => entry);
}

/**
 * A BASE-minor amount in the shop's display currency, compact (`۱۲٫۴ میلیون تومان`): the list
 * compares shops at a glance; the exact figure is one click away on the dashboard.
 */
export function compactMoney(minor: number, currency: StaffShopSummary["currency"], locale: string): string {
    const major = minor / (currency.base_ratio > 0 ? currency.base_ratio : 1);
    const number = new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US", {
        notation: "compact",
        maximumFractionDigits: 1,
    }).format(major);
    const symbol = locale === "fa" ? currency.symbol : ({ تومان: "Toman", ریال: "Rial" }[currency.symbol] ?? currency.symbol);
    return `${number} ${symbol}`;
}

/** The first letter of the shop's name, for the brand tile when there is no logo. */
export function monogram(name: string): string {
    return [...name.trim()][0]?.toLocaleUpperCase() ?? "?";
}
