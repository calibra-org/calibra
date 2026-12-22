"use client";

/// <reference types="next/image-types/global" />
import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import brandIcon from "#/brand/icon.svg";
import { IntentLink } from "#/components/IntentLink";
import { Inbox, Layers, LayoutDashboard, LifeBuoy, PanelLeft, Receipt, Server, Settings2, Store, Users } from "#/icons";
import { usePathname } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { cn } from "#/lib/utils";

const NAV = [
    { href: routes.overview.generate(), key: "overview", icon: LayoutDashboard, exact: true },
    { href: routes.tenants.list.generate(), key: "tenants", icon: Store, exact: false },
    { href: routes.billing.overview.generate(), key: "billing", icon: Receipt, exact: false },
    { href: routes.support.inbox.generate(), key: "support", icon: LifeBuoy, exact: false },
    { href: routes.leads.generate(), key: "leads", icon: Inbox, exact: false },
    { href: routes.accounts.generate(), key: "accounts", icon: Users, exact: false },
    { href: routes.plans.generate(), key: "plans", icon: Layers, exact: false },
    { href: routes.infrastructure.generate(), key: "infrastructure", icon: Server, exact: false },
    { href: routes.settings.generate(), key: "settings", icon: Settings2, exact: false },
] as const;

const STORAGE_KEY = "raayti-console-sidebar-collapsed";

/**
 * The console's route list — shared by the desktop rail and the phone drawer so both stay in step.
 * `onNavigate` lets the drawer close itself once a link is followed; `pillId` keeps each copy's sliding
 * active pill in its own `layoutId` so the two never animate into one another.
 */
export function SidebarNav({
    collapsed = false,
    onNavigate,
    pillId = "nav-active",
    className,
}: {
    collapsed?: boolean;
    onNavigate?: () => void;
    pillId?: string;
    className?: string;
}) {
    const t = useTranslations("Nav");
    const site = useTranslations("Site");
    const pathname = usePathname();
    const reduce = useReducedMotion();

    return (
        <nav aria-label={site("name")} className={cn("flex flex-col gap-0.5 p-2.5", className)}>
            {NAV.map(({ href, key, icon: Icon, exact }) => {
                const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
                return (
                    <IntentLink
                        onClick={onNavigate}
                        key={key}
                        href={href}
                        title={collapsed ? t(key) : undefined}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                            "relative flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                            collapsed && "justify-center px-0",
                            active
                                ? "font-medium text-accent-foreground"
                                : "text-muted-foreground hover:bg-accent hover:text-foreground",
                        )}
                    >
                        {active ? (
                            <motion.span
                                layoutId={pillId}
                                transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 400, damping: 32 }}
                                className="absolute inset-0 rounded-md bg-sidebar-accent shadow-xs"
                                aria-hidden="true"
                            />
                        ) : null}
                        <Icon
                            className={cn("relative z-10 size-4 shrink-0", active && "text-selected-foreground")}
                            aria-hidden="true"
                        />
                        {!collapsed ? <span className="relative z-10 truncate">{t(key)}</span> : null}
                    </IntentLink>
                );
            })}
        </nav>
    );
}

/** The console's identity block (logo mark, name, tagline): the rail header and the phone drawer's title. */
export function SidebarBrand({ collapsed = false }: { collapsed?: boolean }) {
    const site = useTranslations("Site");
    return (
        <span className={cn("flex min-w-0 items-center gap-2.5", collapsed && "justify-center")}>
            {/* oxlint-disable-next-line nextjs/no-img-element -- a small static SVG; next/image has nothing to resize */}
            <img src={brandIcon.src} alt="" className="size-8 shrink-0 rounded-lg logo-glow" />
            {!collapsed ? (
                <span className="flex min-w-0 flex-col">
                    <span className="truncate font-semibold text-sm leading-tight">{site("name")}</span>
                    <span className="truncate font-normal text-muted-foreground text-xs leading-tight">{site("tagline")}</span>
                </span>
            ) : null}
        </span>
    );
}

/**
 * Console rail — a sticky, collapsible nav. A 56px identity header that lines up with the top bar,
 * an accent active-route pill that slides between items (`layoutId`), and the collapse control at
 * the foot (search lives in the top bar and on ⌘K). Collapse persists to localStorage; the width
 * animates via `motion`, honouring `prefers-reduced-motion`. Below `md` the rail is hidden and the
 * top bar's menu button opens the same `SidebarNav` in a sheet instead.
 */
export function Sidebar() {
    const tc = useTranslations("Command");
    const reduce = useReducedMotion();
    const [collapsed, setCollapsed] = useState(false);
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setCollapsed(window.localStorage.getItem(STORAGE_KEY) === "1");
        setMounted(true);
    }, []);

    function toggle() {
        setCollapsed((current) => {
            const next = !current;
            window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
            return next;
        });
    }

    return (
        <motion.aside
            initial={false}
            animate={{ width: collapsed ? 64 : 232 }}
            transition={reduce || !mounted ? { duration: 0 } : { duration: 0.2, ease: "easeOut" }}
            className="sticky top-0 hidden h-dvh shrink-0 flex-col border-sidebar-border border-e bg-sidebar md:flex"
        >
            <div
                className={cn(
                    "flex h-14 shrink-0 items-center gap-2.5 border-border border-b px-3.5",
                    collapsed && "justify-center px-0",
                )}
            >
                <SidebarBrand collapsed={collapsed} />
            </div>

            <SidebarNav collapsed={collapsed} />

            <div className="mt-auto border-border border-t p-2.5">
                <button
                    type="button"
                    onClick={toggle}
                    aria-label={collapsed ? tc("expandRail") : tc("collapseRail")}
                    title={collapsed ? tc("expandRail") : undefined}
                    className={cn(
                        "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-muted-foreground text-sm outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                        collapsed && "justify-center px-0",
                    )}
                >
                    <PanelLeft className="size-4 shrink-0" data-rtl-flip aria-hidden="true" />
                    {!collapsed ? <span className="truncate">{tc("collapseRail")}</span> : null}
                </button>
            </div>
        </motion.aside>
    );
}
