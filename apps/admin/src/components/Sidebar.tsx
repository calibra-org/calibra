"use client";

import { useTranslations } from "next-intl";
import type { ComponentType, SVGProps } from "react";

import { isSettingsPath } from "#/components/SettingsNav";
import { ScrollArea } from "#/components/ui/scroll-area";
import {
    BadgePercent,
    BarChart3,
    Box,
    FileText,
    Boxes,
    ImageIcon,
    Layers,
    LayoutDashboard,
    ListTree,
    MousePointerClick,
    Package,
    ReceiptText,
    Ribbon,
    RotateCcw,
    Settings,
    Sparkles,
    Star,
    Timer,
    Tags as TagsIcon,
    TrendingUp,
    Users,
    Wallet,
} from "#/icons";
import { Link, useLinkStatus, usePathname } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

export interface NavItem {
    href: string;
    labelKey: string;
    icon: ComponentType<SVGProps<SVGSVGElement>>;
}

export interface NavGroup {
    titleKey: "overview" | "catalog" | "sales" | "marketing" | "onlineStore" | "analytics" | "customersSection" | "configuration";
    items: NavItem[];
}

/** Every nav destination, grouped. Exported for the command palette's "go to" rows. */
export const NAV_GROUPS: NavGroup[] = [
    {
        titleKey: "overview",
        items: [{ href: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard }],
    },
    {
        titleKey: "catalog",
        items: [
            { href: "/products", labelKey: "products", icon: Package },
            { href: "/products/categories", labelKey: "categories", icon: ListTree },
            { href: "/products/tags", labelKey: "tags", icon: TagsIcon },
            { href: "/products/brands", labelKey: "brands", icon: Ribbon },
            { href: "/products/attributes", labelKey: "attributes", icon: Sparkles },
            { href: "/products/reviews", labelKey: "reviews", icon: Star },
            { href: "/media", labelKey: "media", icon: ImageIcon },
        ],
    },
    {
        titleKey: "sales",
        items: [
            { href: "/orders", labelKey: "orders", icon: ReceiptText },
            { href: "/returns", labelKey: "returns", icon: RotateCcw },
            { href: "/coupons", labelKey: "coupons", icon: BadgePercent },
        ],
    },
    {
        titleKey: "marketing",
        items: [
            { href: "/marketing/deals", labelKey: "deals", icon: Timer },
            { href: "/marketing/collections", labelKey: "collections", icon: Layers },
        ],
    },
    {
        titleKey: "onlineStore",
        items: [{ href: "/pages", labelKey: "pages", icon: FileText }],
    },
    {
        titleKey: "analytics",
        items: [
            { href: "/analytics", labelKey: "analyticsOverview", icon: BarChart3 },
            { href: "/analytics/audience", labelKey: "analyticsAudience", icon: MousePointerClick },
            { href: "/analytics/revenue", labelKey: "analyticsRevenue", icon: TrendingUp },
            { href: "/analytics/orders", labelKey: "analyticsOrders", icon: ReceiptText },
            { href: "/analytics/products", labelKey: "analyticsProducts", icon: Package },
            { href: "/analytics/categories", labelKey: "analyticsCategories", icon: ListTree },
            { href: "/analytics/coupons", labelKey: "analyticsCoupons", icon: BadgePercent },
            { href: "/analytics/taxes", labelKey: "analyticsTaxes", icon: Wallet },
            { href: "/analytics/stock", labelKey: "analyticsStock", icon: Boxes },
        ],
    },
    {
        titleKey: "customersSection",
        items: [{ href: "/customers", labelKey: "customers", icon: Users }],
    },
    {
        titleKey: "configuration",
        items: [{ href: "/settings/general", labelKey: "settings", icon: Settings }],
    },
];

/** Matches a nav item against the current path, with a special case for `/products` so the parent
 * stays highlighted on detail and new-product routes but not on the catalog sub-sections that
 * have their own entry (categories / tags / brands / attributes / reviews). */
function isActive(pathname: string, href: string): boolean {
    if (href === "/products") {
        if (pathname === "/products") return true;
        if (pathname === "/products/new") return true;
        return /^\/products\/\d+(?:\/|$)/.test(pathname);
    }
    /** Settings links straight to the General tab; keep the parent active across every settings-rail section. */
    if (href === "/settings/general") return isSettingsPath(pathname);
    /** Analytics overview is the section root — only active on the exact path so it doesn't stay lit
     * on every `/analytics/<report>` sub-page (each has its own nav entry). */
    if (href === "/analytics") return pathname === "/analytics";
    return pathname === href || pathname.startsWith(`${href}/`);
}

/** The square brand mark + shop name that heads the rail (and the mobile nav sheet). */
export function SidebarBrand() {
    const siteT = useTranslations("Site");
    return (
        <div className="flex items-center gap-2">
            <div className="grid size-7 place-items-center rounded-md bg-sidebar-primary font-bold text-sidebar-primary-foreground text-sm">
                <Box className="size-4" aria-hidden="true" />
            </div>
            <span className="font-semibold text-sm tracking-tight">{siteT("name")}</span>
        </div>
    );
}

interface SidebarNavProps {
    /** Fired after a link is activated — the mobile nav sheet closes itself through this. */
    onNavigate?: () => void;
}

/** The grouped nav links, shared by the desktop rail and the mobile nav sheet. */
export function SidebarNav({ onNavigate }: SidebarNavProps) {
    const navT = useTranslations("Nav");
    const pathname = usePathname();

    return (
        <nav className="flex flex-col gap-5 px-3 py-4 text-sm">
            {NAV_GROUPS.map((group) => (
                <div key={group.titleKey} className="flex flex-col gap-1">
                    <div className="px-3 pb-1 font-medium text-sidebar-foreground/60 text-xs ltr:text-[0.65rem] ltr:uppercase ltr:tracking-wider">
                        {navT(group.titleKey)}
                    </div>
                    {group.items.map(({ href, labelKey, icon: Icon }) => {
                        const active = isActive(pathname, href);
                        return (
                            <Link
                                key={href}
                                /** next-intl `Link` accepts `string` when typed pathnames aren't configured (the default here). */
                                href={href as never}
                                onClick={onNavigate}
                                aria-current={active ? "page" : undefined}
                                className={cn(
                                    "relative isolate flex items-center gap-3 rounded-md px-3 py-2 transition-colors",
                                    active
                                        ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                                        : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                                )}
                            >
                                {!active && <PendingHighlight />}
                                <Icon className="size-4 shrink-0" aria-hidden="true" />
                                <span>{navT(labelKey as Parameters<typeof navT>[0])}</span>
                            </Link>
                        );
                    })}
                </div>
            ))}
        </nav>
    );
}

/**
 * Lights the clicked link the moment it is clicked. Every admin route is dynamic, so the App Router
 * only commits the new URL (and with it `aria-current`) once the destination has rendered — several
 * hundred ms on the grid pages — and until then the click looked ignored. A fixed, always-rendered
 * layer behind the label whose opacity follows the link's pending state, so nothing shifts.
 */
function PendingHighlight() {
    const { pending } = useLinkStatus();
    return (
        <span
            aria-hidden="true"
            data-pending={pending ? "" : undefined}
            className="pointer-events-none absolute inset-0 -z-10 rounded-md bg-sidebar-accent opacity-0 data-[pending]:opacity-100"
        />
    );
}

export function Sidebar() {
    return (
        <aside className="hidden h-full w-64 shrink-0 flex-col gap-1 border-sidebar-border border-e bg-sidebar text-sidebar-foreground md:flex">
            <div className="flex h-14 shrink-0 items-center border-sidebar-border border-b px-5">
                <SidebarBrand />
            </div>

            {/**
             * The rail outgrew the viewport, so it needs its own scroll container rather than pushing
             * the shell taller. `min-h-0` is what lets this flex child shrink below its content height
             * — without it the nav keeps its intrinsic size and nothing ever overflows. `<ScrollArea>`
             * over a bare `overflow-y-auto` for the slim auto-hiding bar, so a rail that only just
             * overflows doesn't permanently carve a native scrollbar out of a 16rem column.
             */}
            <ScrollArea className="min-h-0 flex-1">
                <SidebarNav />
            </ScrollArea>
        </aside>
    );
}
