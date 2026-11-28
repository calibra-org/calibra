"use client";

import { useTranslations } from "next-intl";
import { type ComponentType, type SVGProps, useEffect, useRef } from "react";

import { Banknote, CalendarDays, ImageIcon, Package, Palette, Settings2, Sliders, Truck, Wallet } from "#/icons";
import { Link, usePathname } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

interface SettingsTab {
    /** Link target — each section's real first page (never a redirect-only index route). */
    href: string;
    /** Path prefix used for active-state matching across the section's subpages. */
    match: string;
    labelKey: string;
    icon: ComponentType<SVGProps<SVGSVGElement>>;
}

/**
 * Store-configuration tabs. Tax / shipping / payments live here (folded out of the main sidebar)
 * alongside the General tab. Each `href` targets the section's first real page directly, bypassing
 * the redirect-only index routes (which trip a Next dev `performance.measure` error).
 */
const TABS: SettingsTab[] = [
    { href: "/settings/general", match: "/settings/general", labelKey: "general", icon: Settings2 },
    { href: "/settings/datetime", match: "/settings/datetime", labelKey: "datetime", icon: CalendarDays },
    { href: "/settings/media", match: "/settings/media", labelKey: "media", icon: ImageIcon },
    { href: "/settings/products", match: "/settings/products", labelKey: "products", icon: Package },
    { href: "/branding", match: "/branding", labelKey: "branding", icon: Palette },
    { href: "/tax/classes", match: "/tax", labelKey: "tax", icon: Wallet },
    { href: "/shipping/zones", match: "/shipping", labelKey: "shipping", icon: Truck },
    { href: "/payments", match: "/payments", labelKey: "payments", icon: Banknote },
    { href: "/settings/advanced", match: "/settings/advanced", labelKey: "advanced", icon: Sliders },
];

function isActive(pathname: string, match: string): boolean {
    return pathname === match || pathname.startsWith(`${match}/`);
}

/**
 * True when `pathname` belongs to any store-configuration section (every rail tab plus the bare
 * `/settings` index) — the main sidebar keeps its Settings entry lit across all of them.
 */
export function isSettingsPath(pathname: string): boolean {
    return isActive(pathname, "/settings") || TABS.some(({ match }) => isActive(pathname, match));
}

export function SettingsNav() {
    const tGroups = useTranslations("Settings.groups");
    const tNav = useTranslations("Settings");
    const pathname = usePathname();
    const activeRef = useRef<HTMLAnchorElement>(null);

    /** Below `xl` the rail is a horizontal strip — bring the active tab into view when it is off-screen. */
    useEffect(() => {
        const link = activeRef.current;
        const strip = link?.parentElement;
        if (!link || !strip || strip.scrollWidth <= strip.clientWidth) return;
        const linkBox = link.getBoundingClientRect();
        const stripBox = strip.getBoundingClientRect();
        if (linkBox.left >= stripBox.left && linkBox.right <= stripBox.right) return;
        strip.scrollBy({ left: linkBox.left - stripBox.left - (stripBox.width - linkBox.width) / 2 });
    }, [pathname]);

    return (
        <nav
            aria-label={tNav("groupsNav")}
            className="-mx-1 flex gap-1 overflow-x-auto px-1 text-sm [scrollbar-width:none] xl:mx-0 xl:flex-col xl:overflow-visible xl:px-0 [&::-webkit-scrollbar]:hidden"
        >
            {TABS.map(({ href, match, labelKey, icon: Icon }) => {
                const active = isActive(pathname, match);
                return (
                    <Link
                        key={href}
                        ref={active ? activeRef : undefined}
                        href={href as never}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                            "flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 transition-colors",
                            active
                                ? "bg-accent font-medium text-accent-foreground"
                                : "text-muted-foreground hover:bg-accent/60 hover:text-accent-foreground",
                        )}
                    >
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                        <span>{tGroups(labelKey)}</span>
                    </Link>
                );
            })}
        </nav>
    );
}
