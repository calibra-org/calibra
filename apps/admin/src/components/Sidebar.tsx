"use client";

import { Collapsible } from "@base-ui/react/collapsible";
import { useTranslations } from "next-intl";
import { type ComponentType, type SVGProps, useState } from "react";

import { isSettingsPath } from "#/components/SettingsNav";
import { ScrollArea } from "#/components/ui/scroll-area";
import {
    BadgePercent,
    BarChart3,
    Box,
    ChevronDown,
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

/** The 24px Raayti-purple mark tile + shop name that heads the rail (and the mobile nav sheet). */
export function SidebarBrand() {
    const siteT = useTranslations("Site");
    return (
        <div className="flex min-w-0 items-center gap-2">
            {/** Placeholder mark tinted Raayti Purple until the owner supplies the logo SVGs. */}
            <div className="grid size-6 shrink-0 place-items-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
                <Box className="size-3.5" aria-hidden="true" />
            </div>
            <span className="truncate font-semibold text-foreground-heading text-ui">{siteT("name")}</span>
        </div>
    );
}

/** The group whose links live in the rail's pinned footer instead of the scrolling nav. */
const FOOTER_GROUP: NavGroup["titleKey"] = "configuration";
/** Groups that render as a disclosure, collapsed unless the current route is inside them. */
const COLLAPSIBLE_GROUPS: ReadonlySet<NavGroup["titleKey"]> = new Set(["analytics"]);

interface SidebarNavProps {
    /** Fired after a link is activated — the mobile nav sheet closes itself through this. */
    onNavigate?: () => void;
}

/**
 * The grouped nav links, shared by the desktop rail and the mobile nav sheet (spec §4.4): quiet 28px
 * items, small muted icons, a neutral active state (never violet, never bold), Analytics folded into a
 * disclosure, and Settings in the pinned {@link SidebarFooterNav}.
 */
export function SidebarNav({ onNavigate }: SidebarNavProps) {
    const navT = useTranslations("Nav");
    const pathname = usePathname();

    return (
        <nav aria-label={navT("main")} className="flex flex-col gap-4 px-2 py-3">
            {NAV_GROUPS.filter((group) => group.titleKey !== FOOTER_GROUP).map((group) =>
                COLLAPSIBLE_GROUPS.has(group.titleKey) ? (
                    <CollapsibleNavGroup key={group.titleKey} group={group} pathname={pathname} onNavigate={onNavigate} />
                ) : (
                    <div key={group.titleKey} className="flex flex-col gap-px">
                        <div className="flex h-6 items-center px-2 font-medium text-meta text-muted-foreground">
                            {navT(group.titleKey)}
                        </div>
                        <NavLinks items={group.items} pathname={pathname} onNavigate={onNavigate} />
                    </div>
                ),
            )}
        </nav>
    );
}

/** The rail's pinned footer: the Settings entry, the same item style, under a hairline. */
export function SidebarFooterNav({ onNavigate }: SidebarNavProps) {
    const pathname = usePathname();
    const group = NAV_GROUPS.find((candidate) => candidate.titleKey === FOOTER_GROUP);
    if (group === undefined) return null;
    return (
        <div className="flex shrink-0 flex-col gap-px border-sidebar-border border-t px-2 py-2">
            <NavLinks items={group.items} pathname={pathname} onNavigate={onNavigate} />
        </div>
    );
}

function CollapsibleNavGroup({ group, pathname, onNavigate }: { group: NavGroup; pathname: string } & SidebarNavProps) {
    const navT = useTranslations("Nav");
    const inside = group.items.some((item) => isActive(pathname, item.href));
    const [open, setOpen] = useState(inside);
    /** Opening a route inside the group (a link, the palette, the back button) unfolds it; leaving never folds it. */
    const [lastInside, setLastInside] = useState(inside);
    if (inside !== lastInside) {
        setLastInside(inside);
        if (inside) setOpen(true);
    }
    return (
        <Collapsible.Root open={open} onOpenChange={setOpen} className="flex flex-col gap-px">
            <Collapsible.Trigger className="group/disclosure flex h-6 items-center gap-1 rounded-md px-2 text-start font-medium text-meta text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground hover:duration-0 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring">
                {navT(group.titleKey)}
                <ChevronDown
                    className="size-3 transition-transform duration-150 group-data-[panel-open]/disclosure:rotate-0 not-group-data-[panel-open]/disclosure:-rotate-90 rtl:not-group-data-[panel-open]/disclosure:rotate-90 motion-reduce:transition-none"
                    aria-hidden="true"
                />
            </Collapsible.Trigger>
            <Collapsible.Panel className="flex flex-col gap-px">
                <NavLinks items={group.items} pathname={pathname} onNavigate={onNavigate} />
            </Collapsible.Panel>
        </Collapsible.Root>
    );
}

function NavLinks({ items, pathname, onNavigate }: { items: NavItem[]; pathname: string } & SidebarNavProps) {
    const navT = useTranslations("Nav");
    return items.map(({ href, labelKey, icon: Icon }) => {
        const active = isActive(pathname, href);
        return (
            <Link
                key={href}
                /** next-intl `Link` accepts `string` when typed pathnames aren't configured (the default here). */
                href={href as never}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                    "group/nav relative isolate flex h-7 items-center gap-2 rounded-md px-2 font-medium text-ui outline-none pointer-coarse:h-9",
                    "transition-colors duration-150 hover:duration-0 motion-reduce:transition-none",
                    "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:-outline-offset-2",
                    active
                        ? "bg-sidebar-accent text-sidebar-accent-foreground"
                        : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                )}
            >
                {!active && <PendingHighlight />}
                <Icon
                    className={cn(
                        "size-4 shrink-0 stroke-[1.75]",
                        active ? "text-foreground" : "text-muted-foreground group-hover/nav:text-foreground",
                    )}
                    aria-hidden="true"
                />
                <span className="truncate">{navT(labelKey as Parameters<typeof navT>[0])}</span>
            </Link>
        );
    });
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
        <aside className="hidden h-full w-60 shrink-0 flex-col border-sidebar-border border-e bg-sidebar text-sidebar-foreground md:flex">
            <div className="flex h-11 shrink-0 items-center border-sidebar-border border-b px-3">
                <SidebarBrand />
            </div>

            {/**
             * The rail outgrew the viewport, so it needs its own scroll container rather than pushing
             * the shell taller. `min-h-0` is what lets this flex child shrink below its content height
             * — without it the nav keeps its intrinsic size and nothing ever overflows. `<ScrollArea>`
             * over a bare `overflow-y-auto` for the slim auto-hiding bar. Settings stays pinned below it.
             */}
            <ScrollArea className="min-h-0 flex-1">
                <SidebarNav />
            </ScrollArea>
            <SidebarFooterNav />
        </aside>
    );
}
