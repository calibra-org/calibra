import type { HeroIconName } from "./hero-icon";

/**
 * The hero admin's pages: every top-level route of the admin sidebar
 * (`apps/admin/src/components/nav/nav-config.ts`), in its order. The dashboard is server-rendered in
 * the frame; every other page is its own lazily loaded chunk (`pages/registry.ts`).
 */
export const HERO_PAGE_IDS = [
    "dashboard",
    "analytics",
    "orders",
    "returns",
    "customers",
    "products",
    "categories",
    "tags",
    "brands",
    "attributes",
    "reviews",
    "media",
    "coupons",
    "deals",
    "collections",
    "design",
    "pages",
    "templates",
    "settings",
] as const;

export type HeroPageId = (typeof HERO_PAGE_IDS)[number];

/** A page that is fetched on demand: everything but the dashboard. */
export type LazyHeroPageId = Exclude<HeroPageId, "dashboard">;

export const isHeroPageId = (value: string | undefined): value is HeroPageId =>
    value !== undefined && (HERO_PAGE_IDS as readonly string[]).includes(value);

export interface HeroNavTop {
    id: HeroPageId;
    icon: HeroIconName;
}

export interface HeroNavGroup {
    id: "sales" | "catalog" | "marketing" | "onlineStore";
    icon: HeroIconName;
    children: readonly LazyHeroPageId[];
}

export const NAV_TOP: readonly HeroNavTop[] = [
    { id: "dashboard", icon: "layoutDashboard" },
    { id: "analytics", icon: "barChart" },
];

export const NAV_GROUPS: readonly HeroNavGroup[] = [
    { id: "sales", icon: "shoppingBag", children: ["orders", "returns", "customers"] },
    {
        id: "catalog",
        icon: "package",
        children: ["products", "categories", "tags", "brands", "attributes", "reviews", "media"],
    },
    { id: "marketing", icon: "badgePercent", children: ["coupons", "deals", "collections"] },
    { id: "onlineStore", icon: "store", children: ["design", "pages", "templates"] },
];
