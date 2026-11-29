import {
    BellRing,
    Download,
    Heart,
    History,
    House,
    MapPin,
    MessageSquareText,
    Package,
    RotateCcw,
    UserRound,
    type LucideIcon,
} from "lucide-react";

/**
 * The account area's navigation, as data. The desktop sidebar, the mobile menu list and the mobile
 * "back" header all render from this list, so adding a section is one entry here plus its
 * `accountNav.<key>` label in both `messages/*.json`.
 *
 * Sections other features contribute (lists / favorites, recently viewed, notifications) append
 * their entry to {@link ACCOUNT_NAV} in the order they should appear.
 */
export interface AccountNavItem {
    /** Message key under `accountNav` and a stable id. */
    key: string;
    href: string;
    icon: LucideIcon;
    /** Exact match only (the overview) instead of "this path or anything below it". */
    exact?: boolean;
}

export const ACCOUNT_NAV: AccountNavItem[] = [
    { key: "overview", href: "/account", icon: House, exact: true },
    { key: "orders", href: "/account/orders", icon: Package },
    { key: "returns", href: "/account/returns", icon: RotateCcw },
    { key: "reviews", href: "/account/reviews", icon: MessageSquareText },
    { key: "addresses", href: "/account/addresses", icon: MapPin },
    { key: "profile", href: "/account/profile", icon: UserRound },
    { key: "downloads", href: "/account/downloads", icon: Download },
    { key: "lists", href: "/account/lists", icon: Heart },
    { key: "recentlyViewed", href: "/account/recently-viewed", icon: History },
    { key: "alerts", href: "/account/alerts", icon: BellRing },
];

/** Whether `item` is the section `pathname` (locale prefix already stripped) belongs to. */
export function isNavItemActive(item: Pick<AccountNavItem, "href" | "exact">, pathname: string): boolean {
    if (item.exact) return pathname === item.href;
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/** The nav entry for the current page — the deepest match wins (e.g. `/account/orders/12`). */
export function activeNavItem<T extends Pick<AccountNavItem, "href" | "exact">>(items: readonly T[], pathname: string): T | null {
    let best: T | null = null;
    for (const item of items) {
        if (isNavItemActive(item, pathname) && (!best || item.href.length > best.href.length)) best = item;
    }
    return best;
}
