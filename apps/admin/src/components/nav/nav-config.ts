import { BadgePercent, BarChart3, LayoutDashboard, type LucideIcon, Package, Settings, ShoppingBag, Store } from "#/icons";

import { pathMatches, SETTINGS_TABS } from "./settings-tabs";

/** Keys under the `Nav` message namespace that the sidebar, the report tabs and the palette read. */
export type NavLabelKey =
    | "dashboard"
    | "analytics"
    | "sales"
    | "orders"
    | "returns"
    | "customers"
    | "catalog"
    | "products"
    | "categories"
    | "tags"
    | "brands"
    | "attributes"
    | "reviews"
    | "media"
    | "marketing"
    | "coupons"
    | "deals"
    | "collections"
    | "onlineStore"
    | "design"
    | "pages"
    | "templates"
    | "settings"
    | "analyticsOverview"
    | "analyticsRevenue"
    | "analyticsOrders"
    | "analyticsProducts"
    | "analyticsCategories"
    | "analyticsCoupons"
    | "analyticsTaxes"
    | "analyticsStock"
    | "analyticsAudience"
    | "analyticsMap"
    | "reportOrders"
    | "reportProducts"
    | "reportCategories"
    | "reportCoupons"
    | "reportTaxes"
    | "reportStock"
    | "reportMap";

/** The sub-items that carry an action count (spec §6.11.2). */
export type NavCountKey = "ordersProcessing" | "returnsRequested" | "reviewsPending";

/** The four collapsible groups. Persisted closed sets hold these ids. */
export type NavGroupId = "sales" | "catalog" | "marketing" | "onlineStore";

export const NAV_GROUP_IDS: readonly NavGroupId[] = ["sales", "catalog", "marketing", "onlineStore"];

export interface NavLink {
    /** Stable id: the active-link result and the palette command id. */
    id: string;
    href: string;
    labelKey: NavLabelKey;
    /** The longer label the command palette shows, when the nav label is too short out of context. */
    paletteLabelKey?: NavLabelKey;
    /** Extra path prefixes that light this link (the `href` always does). */
    match?: readonly string[];
    count?: NavCountKey;
}

export interface NavTopLink extends NavLink {
    icon: LucideIcon;
}

export interface NavGroup {
    id: NavGroupId;
    labelKey: NavLabelKey;
    icon: LucideIcon;
    children: readonly NavLink[];
}

/** The two links above the groups. */
export const NAV_TOP: readonly NavTopLink[] = [
    { id: "dashboard", href: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard },
    { id: "analytics", href: "/analytics", labelKey: "analytics", icon: BarChart3 },
];

/**
 * The collapsible groups (spec §6.11.2). A group never navigates; its children are pages and carry
 * no icon. The order inside a group is the order the owner reaches for them, most used first.
 */
export const NAV_GROUPS: readonly NavGroup[] = [
    {
        id: "sales",
        labelKey: "sales",
        icon: ShoppingBag,
        children: [
            { id: "orders", href: "/orders", labelKey: "orders", count: "ordersProcessing" },
            { id: "returns", href: "/returns", labelKey: "returns", count: "returnsRequested" },
            { id: "customers", href: "/customers", labelKey: "customers" },
        ],
    },
    {
        id: "catalog",
        labelKey: "catalog",
        icon: Package,
        children: [
            { id: "products", href: "/products", labelKey: "products" },
            { id: "categories", href: "/products/categories", labelKey: "categories" },
            { id: "tags", href: "/products/tags", labelKey: "tags" },
            { id: "brands", href: "/products/brands", labelKey: "brands" },
            { id: "attributes", href: "/products/attributes", labelKey: "attributes" },
            { id: "reviews", href: "/products/reviews", labelKey: "reviews", count: "reviewsPending" },
            { id: "media", href: "/media", labelKey: "media" },
        ],
    },
    {
        id: "marketing",
        labelKey: "marketing",
        icon: BadgePercent,
        children: [
            { id: "coupons", href: "/coupons", labelKey: "coupons" },
            { id: "deals", href: "/marketing/deals", labelKey: "deals" },
            { id: "collections", href: "/marketing/collections", labelKey: "collections" },
        ],
    },
    {
        id: "onlineStore",
        labelKey: "onlineStore",
        icon: Store,
        children: [
            { id: "design", href: "/design", labelKey: "design" },
            { id: "pages", href: "/pages", labelKey: "pages" },
            { id: "templates", href: "/templates", labelKey: "templates" },
        ],
    },
];

/** Pinned under the scrolling nav. Lit across every section of the settings rail. */
export const NAV_FOOTER: readonly NavTopLink[] = [
    {
        id: "settings",
        href: "/settings/general",
        labelKey: "settings",
        icon: Settings,
        match: ["/settings", ...SETTINGS_TABS.map((tab) => tab.match)],
    },
];

export interface AnalyticsReport {
    id: string;
    href: string;
    /** The short tab label. */
    labelKey: NavLabelKey;
    /** The long palette label («گزارش سفارش‌ها»). */
    paletteLabelKey: NavLabelKey;
}

/** The ten reports, rendered as line tabs on every `/analytics` page (spec §6.11.5). */
export const ANALYTICS_REPORTS: readonly AnalyticsReport[] = [
    { id: "overview", href: "/analytics", labelKey: "analyticsOverview", paletteLabelKey: "analyticsOverview" },
    { id: "revenue", href: "/analytics/revenue", labelKey: "analyticsRevenue", paletteLabelKey: "analyticsRevenue" },
    { id: "orders", href: "/analytics/orders", labelKey: "reportOrders", paletteLabelKey: "analyticsOrders" },
    { id: "products", href: "/analytics/products", labelKey: "reportProducts", paletteLabelKey: "analyticsProducts" },
    { id: "categories", href: "/analytics/categories", labelKey: "reportCategories", paletteLabelKey: "analyticsCategories" },
    { id: "coupons", href: "/analytics/coupons", labelKey: "reportCoupons", paletteLabelKey: "analyticsCoupons" },
    { id: "taxes", href: "/analytics/taxes", labelKey: "reportTaxes", paletteLabelKey: "analyticsTaxes" },
    { id: "stock", href: "/analytics/stock", labelKey: "reportStock", paletteLabelKey: "analyticsStock" },
    { id: "audience", href: "/analytics/audience", labelKey: "analyticsAudience", paletteLabelKey: "analyticsAudience" },
    { id: "map", href: "/analytics/map", labelKey: "reportMap", paletteLabelKey: "analyticsMap" },
];

/** Every link the nav renders, top links first, then the group children in order, then the footer. */
export function allNavLinks(): NavLink[] {
    return [...NAV_TOP, ...NAV_GROUPS.flatMap((group) => group.children), ...NAV_FOOTER];
}

/**
 * The one nav link lit for `pathname`: the link whose `href` or `match` prefix is the longest match
 * (spec §6.11.1 rule 8). `/products/categories` lights Categories, not Products, because its prefix is
 * longer; `/products/import/history` lights Products. `undefined` for a page the nav does not list
 * (the profile page).
 */
export function activeNavId(pathname: string): string | undefined {
    let best: { id: string; length: number } | undefined;
    for (const link of allNavLinks()) {
        for (const prefix of [link.href, ...(link.match ?? [])]) {
            if (!pathMatches(pathname, prefix)) continue;
            if (best === undefined || prefix.length > best.length) best = { id: link.id, length: prefix.length };
        }
    }
    return best?.id;
}

/** The group holding the active link, if the active link is a group child. */
export function activeGroupId(pathname: string): NavGroupId | undefined {
    const active = activeNavId(pathname);
    if (active === undefined) return undefined;
    return NAV_GROUPS.find((group) => group.children.some((child) => child.id === active))?.id;
}

/** The report tab lit for `pathname`: the overview only on `/analytics` itself, the rest by prefix. */
export function activeReportId(pathname: string): string | undefined {
    if (pathname === "/analytics") return "overview";
    return ANALYTICS_REPORTS.find((report) => report.href !== "/analytics" && pathMatches(pathname, report.href))?.id;
}
