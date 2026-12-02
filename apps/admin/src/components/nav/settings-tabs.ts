import {
    Banknote,
    Bell,
    CalendarDays,
    ImageIcon,
    Inbox,
    type LucideIcon,
    Package,
    RotateCcw,
    Settings2,
    ShoppingBag,
    Sliders,
    Truck,
    Wallet,
} from "#/icons";

export interface SettingsTab {
    /** Link target: each section's real first page (never a redirect-only index route). */
    href: string;
    /** Path prefix used for active-state matching across the section's subpages. */
    match: string;
    /** Key under `Settings.groups`. */
    labelKey: string;
    icon: LucideIcon;
}

/**
 * The store-configuration rail (spec §6.11.10). Tax, shipping, payments and messages live here beside
 * the settings groups. Shop design left it for the sidebar's Online store group (spec §6.11.2). Each
 * `href` targets the section's first real page directly, bypassing the redirect-only index routes
 * (which trip a Next dev `performance.measure` error). The main sidebar's Settings link matches every
 * `match` here, so it stays lit across the whole rail.
 */
export const SETTINGS_TABS: readonly SettingsTab[] = [
    { href: "/settings/general", match: "/settings/general", labelKey: "general", icon: Settings2 },
    { href: "/settings/datetime", match: "/settings/datetime", labelKey: "datetime", icon: CalendarDays },
    { href: "/settings/media", match: "/settings/media", labelKey: "media", icon: ImageIcon },
    { href: "/settings/products", match: "/settings/products", labelKey: "products", icon: Package },
    { href: "/tax/classes", match: "/tax", labelKey: "tax", icon: Wallet },
    { href: "/shipping/zones", match: "/shipping", labelKey: "shipping", icon: Truck },
    { href: "/payments", match: "/payments", labelKey: "payments", icon: Banknote },
    { href: "/settings/checkout", match: "/settings/checkout", labelKey: "checkout", icon: ShoppingBag },
    { href: "/settings/notifications", match: "/settings/notifications", labelKey: "notifications", icon: Bell },
    { href: "/messages", match: "/messages", labelKey: "messages", icon: Inbox },
    { href: "/settings/returns", match: "/settings/returns", labelKey: "returns", icon: RotateCcw },
    { href: "/settings/advanced", match: "/settings/advanced", labelKey: "advanced", icon: Sliders },
];

/** True when `pathname` is `prefix` itself or a page below it (a segment boundary, never a bare string prefix). */
export function pathMatches(pathname: string, prefix: string): boolean {
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
}
