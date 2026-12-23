import {
    Banknote,
    Bell,
    CalendarDays,
    Gauge,
    Globe,
    ImageIcon,
    Inbox,
    type LucideIcon,
    Package,
    ReceiptText,
    RotateCcw,
    Settings2,
    ShoppingBag,
    Sparkles,
    Truck,
    Users,
    Wallet,
} from "#/icons";
import { routes } from "#/lib/routes";
import type { Capability } from "#/lib/shop/capabilities";

export interface SettingsTab {
    /** Link target: each section's real first page (never a redirect-only index route). */
    href: string;
    /** Path prefix used for active-state matching across the section's subpages. */
    match: string;
    /** Key under `Settings.groups`. */
    labelKey: string;
    icon: LucideIcon;
    /** The capability the tab needs; a member without it never sees it (its page also 404s). */
    capability?: Capability;
}

/**
 * The store-configuration rail (spec §6.11.10). Tax, shipping, payments and messages live here beside
 * the settings groups. Shop design left it for the sidebar's Online store group (spec §6.11.2). Each
 * `href` targets the section's first real page directly, bypassing the redirect-only index routes
 * (which trip a Next dev `performance.measure` error). The main sidebar's Settings link matches every
 * `match` here, so it stays lit across the whole rail.
 */
export const SETTINGS_TABS: readonly SettingsTab[] = [
    {
        href: routes.settings.group.generate({ group: "general" }),
        match: routes.settings.group.generate({ group: "general" }),
        labelKey: "general",
        icon: Settings2,
        capability: "settings.manage",
    },
    {
        href: routes.settings.group.generate({ group: "datetime" }),
        match: routes.settings.group.generate({ group: "datetime" }),
        labelKey: "datetime",
        icon: CalendarDays,
        capability: "settings.manage",
    },
    {
        href: routes.settings.group.generate({ group: "media" }),
        match: routes.settings.group.generate({ group: "media" }),
        labelKey: "media",
        icon: ImageIcon,
        capability: "settings.manage",
    },
    {
        href: routes.settings.group.generate({ group: "products" }),
        match: routes.settings.group.generate({ group: "products" }),
        labelKey: "products",
        icon: Package,
        capability: "settings.manage",
    },
    {
        href: routes.tax.classes.generate(),
        match: routes.tax.overview.generate(),
        labelKey: "tax",
        icon: Wallet,
        capability: "settings.manage",
    },
    {
        href: routes.shipping.zones.generate(),
        match: routes.shipping.overview.generate(),
        labelKey: "shipping",
        icon: Truck,
        capability: "settings.manage",
    },
    {
        href: routes.payments.list.generate(),
        match: routes.payments.list.generate(),
        labelKey: "payments",
        icon: Banknote,
        capability: "payments.manage",
    },
    {
        href: routes.settings.group.generate({ group: "checkout" }),
        match: routes.settings.group.generate({ group: "checkout" }),
        labelKey: "checkout",
        icon: ShoppingBag,
        capability: "settings.manage",
    },
    {
        href: routes.settings.salesInvoices.generate(),
        match: routes.settings.salesInvoices.generate(),
        labelKey: "salesInvoices",
        icon: ReceiptText,
        /** Staff read the defaults (the page explains why they cannot save); `settings.manage` writes them. */
        capability: "sales_invoices.manage",
    },
    {
        href: routes.settings.group.generate({ group: "recommendations" }),
        match: routes.settings.group.generate({ group: "recommendations" }),
        labelKey: "recommendations",
        icon: Sparkles,
        capability: "settings.manage",
    },
    {
        href: routes.settings.group.generate({ group: "notifications" }),
        match: routes.settings.group.generate({ group: "notifications" }),
        labelKey: "notifications",
        icon: Bell,
        capability: "settings.manage",
    },
    { href: routes.messages.generate(), match: routes.messages.generate(), labelKey: "messages", icon: Inbox },
    {
        href: routes.settings.group.generate({ group: "returns" }),
        match: routes.settings.group.generate({ group: "returns" }),
        labelKey: "returns",
        icon: RotateCcw,
        capability: "settings.manage",
    },
    {
        href: routes.settings.team.generate(),
        match: routes.settings.team.generate(),
        labelKey: "team",
        icon: Users,
        capability: "team.manage",
    },
    {
        href: routes.settings.domains.generate(),
        match: routes.settings.domains.generate(),
        labelKey: "domains",
        icon: Globe,
        capability: "domains.manage",
    },
    {
        href: routes.settings.plan.generate(),
        match: routes.settings.plan.generate(),
        labelKey: "plan",
        icon: Gauge,
        capability: "billing.view",
    },
];

/** True when `pathname` is `prefix` itself or a page below it (a segment boundary, never a bare string prefix). */
export function pathMatches(pathname: string, prefix: string): boolean {
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
}
