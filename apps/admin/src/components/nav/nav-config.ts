import {
    BadgePercent,
    BarChart3,
    LayoutDashboard,
    LifeBuoy,
    type LucideIcon,
    Newspaper,
    Package,
    Settings,
    ShoppingBag,
    Sparkles,
    Store,
} from "#/icons";
import { routes } from "#/lib/routes";
import type { Capability } from "#/lib/shop/capabilities";

import { pathMatches, SETTINGS_TABS } from "./settings-tabs";

/** Keys under the `Nav` message namespace that the sidebar, the report tabs and the palette read. */
export type NavLabelKey =
    | "dashboard"
    | "analytics"
    | "sales"
    | "orders"
    | "salesInvoices"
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
    | "blog"
    | "posts"
    | "postCategories"
    | "postTags"
    | "postComments"
    | "postCategoriesPalette"
    | "postTagsPalette"
    | "onlineStore"
    | "design"
    | "pages"
    | "templates"
    | "settings"
    | "support"
    | "ai"
    | "analyticsOverview"
    | "analyticsRevenue"
    | "analyticsOrders"
    | "analyticsProducts"
    | "analyticsCategories"
    | "analyticsCoupons"
    | "analyticsTaxes"
    | "analyticsStock"
    | "analyticsAudience"
    | "analyticsRecommendations"
    | "reportRecommendations"
    | "analyticsMap"
    | "reportOrders"
    | "reportProducts"
    | "reportCategories"
    | "reportCoupons"
    | "reportTaxes"
    | "reportStock"
    | "reportMap";

/** The sub-items that carry an action count (spec §6.11.2). */
export type NavCountKey = "ordersProcessing" | "returnsRequested" | "reviewsPending" | "postCommentsPending" | "supportAwaiting";

/** The five collapsible groups. Persisted closed sets hold these ids. */
export type NavGroupId = "sales" | "catalog" | "marketing" | "blog" | "onlineStore";

export const NAV_GROUP_IDS: readonly NavGroupId[] = ["sales", "catalog", "marketing", "blog", "onlineStore"];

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
    /** The capability the link needs (`GET /admin/membership`); a member without it never sees it. */
    capability?: Capability;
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
    { id: "dashboard", href: routes.dashboard.generate(), labelKey: "dashboard", icon: LayoutDashboard },
    /** Opens on the order map, the first report tab (owner, 2026-12-21); lit on every report. */
    {
        id: "analytics",
        href: routes.analytics.map.generate(),
        match: [routes.analytics.overview.generate()],
        labelKey: "analytics",
        icon: BarChart3,
    },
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
            { id: "orders", href: routes.orders.list.generate(), labelKey: "orders", count: "ordersProcessing" },
            {
                id: "salesInvoices",
                href: routes.salesInvoices.list.generate(),
                labelKey: "salesInvoices",
                capability: "sales_invoices.manage",
            },
            { id: "returns", href: routes.returns.list.generate(), labelKey: "returns", count: "returnsRequested" },
            { id: "customers", href: routes.customers.list.generate(), labelKey: "customers" },
        ],
    },
    {
        id: "catalog",
        labelKey: "catalog",
        icon: Package,
        children: [
            { id: "products", href: routes.products.list.generate(), labelKey: "products" },
            { id: "categories", href: routes.products.categories.generate(), labelKey: "categories" },
            { id: "tags", href: routes.products.tags.generate(), labelKey: "tags" },
            { id: "brands", href: routes.products.brands.generate(), labelKey: "brands" },
            { id: "attributes", href: routes.products.attributes.generate(), labelKey: "attributes" },
            { id: "reviews", href: routes.products.reviews.generate(), labelKey: "reviews", count: "reviewsPending" },
            { id: "media", href: routes.media.library.generate(), labelKey: "media" },
        ],
    },
    {
        id: "marketing",
        labelKey: "marketing",
        icon: BadgePercent,
        children: [
            { id: "coupons", href: routes.coupons.list.generate(), labelKey: "coupons" },
            { id: "deals", href: routes.marketing.deals.generate(), labelKey: "deals" },
            { id: "collections", href: routes.marketing.collections.generate(), labelKey: "collections" },
        ],
    },
    {
        /** The shop's blog «نوشته‌ها» (blog spec §5.1): the posts, their categories, their tags and the comments queue. */
        id: "blog",
        labelKey: "blog",
        icon: Newspaper,
        children: [
            { id: "posts", href: routes.posts.list.generate(), labelKey: "posts", capability: "content.manage" },
            {
                id: "postCategories",
                href: routes.posts.categories.generate(),
                labelKey: "postCategories",
                paletteLabelKey: "postCategoriesPalette",
                capability: "content.manage",
            },
            {
                id: "postTags",
                href: routes.posts.tags.generate(),
                labelKey: "postTags",
                paletteLabelKey: "postTagsPalette",
                capability: "content.manage",
            },
            {
                id: "postComments",
                href: routes.posts.comments.generate(),
                labelKey: "postComments",
                capability: "content.manage",
                count: "postCommentsPending",
            },
        ],
    },
    {
        id: "onlineStore",
        labelKey: "onlineStore",
        icon: Store,
        children: [
            { id: "design", href: routes.design.generate(), labelKey: "design", capability: "design.manage" },
            { id: "pages", href: routes.pages.list.generate(), labelKey: "pages" },
            { id: "templates", href: routes.templates.generate(), labelKey: "templates", capability: "design.manage" },
        ],
    },
];

/**
 * Pinned under the scrolling nav. AI apps (`docs/mcp.md` §2.4) is every member's (`ai.connect`,
 * staff and up) and lights across `/ai/*`; Support «پشتیبانی» (`docs/support.md` §2) is every
 * member's too and counts the tickets waiting on the shop; Settings is lit across every section of
 * the settings rail.
 */
export const NAV_FOOTER: readonly NavTopLink[] = [
    { id: "ai", href: routes.ai.connections.generate(), labelKey: "ai", icon: Sparkles, capability: "ai.connect" },
    { id: "support", href: routes.support.list.generate(), labelKey: "support", icon: LifeBuoy, count: "supportAwaiting" },
    {
        id: "settings",
        href: routes.settings.group.generate({ group: "general" }),
        labelKey: "settings",
        icon: Settings,
        match: [routes.settings.overview.generate(), ...SETTINGS_TABS.map((tab) => tab.match)],
        /** Staff manage no settings (the API's `settings.manage` is admin+), so the rail is not theirs. */
        capability: "settings.manage",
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

/** The reports, rendered as line tabs on every `/analytics` page (spec §6.11.5); the order map leads (owner, 2026-12-21). */
export const ANALYTICS_REPORTS: readonly AnalyticsReport[] = [
    { id: "map", href: routes.analytics.map.generate(), labelKey: "reportMap", paletteLabelKey: "analyticsMap" },
    {
        id: "overview",
        href: routes.analytics.overview.generate(),
        labelKey: "analyticsOverview",
        paletteLabelKey: "analyticsOverview",
    },
    {
        id: "revenue",
        href: routes.analytics.revenue.generate(),
        labelKey: "analyticsRevenue",
        paletteLabelKey: "analyticsRevenue",
    },
    { id: "orders", href: routes.analytics.orders.generate(), labelKey: "reportOrders", paletteLabelKey: "analyticsOrders" },
    {
        id: "products",
        href: routes.analytics.products.generate(),
        labelKey: "reportProducts",
        paletteLabelKey: "analyticsProducts",
    },
    {
        id: "categories",
        href: routes.analytics.categories.generate(),
        labelKey: "reportCategories",
        paletteLabelKey: "analyticsCategories",
    },
    { id: "coupons", href: routes.analytics.coupons.generate(), labelKey: "reportCoupons", paletteLabelKey: "analyticsCoupons" },
    { id: "taxes", href: routes.analytics.taxes.generate(), labelKey: "reportTaxes", paletteLabelKey: "analyticsTaxes" },
    { id: "stock", href: routes.analytics.stock.generate(), labelKey: "reportStock", paletteLabelKey: "analyticsStock" },
    {
        id: "audience",
        href: routes.analytics.audience.generate(),
        labelKey: "analyticsAudience",
        paletteLabelKey: "analyticsAudience",
    },
    {
        id: "recommendations",
        href: routes.analytics.recommendations.generate(),
        labelKey: "reportRecommendations",
        paletteLabelKey: "analyticsRecommendations",
    },
];

/** Every link the nav renders, top links first, then the group children in order, then the footer. */
export function allNavLinks(): NavLink[] {
    return [...NAV_TOP, ...NAV_GROUPS.flatMap((group) => group.children), ...NAV_FOOTER];
}

/**
 * The one nav link lit for `pathname`: the link whose `href` or `match` prefix is the longest match
 * (spec §6.11.1 rule 8). `/products/categories` lights Categories, not Products, because its prefix is
 * longer; `/products/import/history` lights Products. `undefined` for a page the nav does not list
 * (the subscription page).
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
    if (pathname === routes.analytics.overview.generate()) return "overview";
    return ANALYTICS_REPORTS.find(
        (report) => report.href !== routes.analytics.overview.generate() && pathMatches(pathname, report.href),
    )?.id;
}
