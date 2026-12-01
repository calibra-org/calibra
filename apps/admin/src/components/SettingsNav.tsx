"use client";

import { useTranslations } from "next-intl";
import { type CSSProperties, type ComponentType, type SVGProps, useEffect, useRef, useState } from "react";

import {
    Banknote,
    Bell,
    CalendarDays,
    ImageIcon,
    Inbox,
    Package,
    Palette,
    RotateCcw,
    Settings2,
    ShoppingBag,
    Sliders,
    Truck,
    Wallet,
} from "#/icons";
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
    { href: "/design", match: "/design", labelKey: "design", icon: Palette },
    { href: "/tax/classes", match: "/tax", labelKey: "tax", icon: Wallet },
    { href: "/shipping/zones", match: "/shipping", labelKey: "shipping", icon: Truck },
    { href: "/payments", match: "/payments", labelKey: "payments", icon: Banknote },
    { href: "/settings/checkout", match: "/settings/checkout", labelKey: "checkout", icon: ShoppingBag },
    { href: "/settings/notifications", match: "/settings/notifications", labelKey: "notifications", icon: Bell },
    { href: "/messages", match: "/messages", labelKey: "messages", icon: Inbox },
    { href: "/settings/returns", match: "/settings/returns", labelKey: "returns", icon: RotateCcw },
    { href: "/settings/advanced", match: "/settings/advanced", labelKey: "advanced", icon: Sliders },
];

/** Width of the edge fade that signals more tabs beyond the strip's visible area. */
const FADE = "28px";

/**
 * Physical-edge overflow of a horizontally scrolling strip. `scrollLeft` is negative under RTL in
 * every engine we support, so the magnitude is compared against the scroll range and mapped back
 * to the left / right edges through the strip's computed direction.
 */
function measureOverflow(strip: HTMLElement): { left: boolean; right: boolean } {
    const range = strip.scrollWidth - strip.clientWidth;
    if (range <= 1) return { left: false, right: false };
    const offset = Math.abs(strip.scrollLeft);
    const startHidden = offset > 1;
    const endHidden = offset < range - 1;
    const rtl = getComputedStyle(strip).direction === "rtl";
    return rtl ? { left: endHidden, right: startHidden } : { left: startHidden, right: endHidden };
}

/** Mask that fades only the edges with tabs scrolled out of view, so clipped labels read as "scroll for more". */
function overflowMask({ left, right }: { left: boolean; right: boolean }): CSSProperties | undefined {
    if (!left && !right) return undefined;
    const gradient = `linear-gradient(to right, ${left ? `transparent, #000 ${FADE}` : "#000"}, ${right ? `#000 calc(100% - ${FADE}), transparent` : "#000"})`;
    return { maskImage: gradient, WebkitMaskImage: gradient };
}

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
    const stripRef = useRef<HTMLElement>(null);
    const [overflow, setOverflow] = useState({ left: false, right: false });

    /** Track which edges hide tabs (below `xl` only — the vertical rail never overflows) to drive the fade mask. */
    useEffect(() => {
        const strip = stripRef.current;
        if (!strip) return;
        const update = () => {
            const next = measureOverflow(strip);
            setOverflow((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
        };
        update();
        strip.addEventListener("scroll", update, { passive: true });
        const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
        observer?.observe(strip);
        return () => {
            strip.removeEventListener("scroll", update);
            observer?.disconnect();
        };
    }, []);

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
            ref={stripRef}
            style={overflowMask(overflow)}
            aria-label={tNav("groupsNav")}
            className="-mx-1 flex gap-0.5 overflow-x-auto px-1 text-ui [scrollbar-width:none] xl:mx-0 xl:flex-col xl:overflow-visible xl:px-0 [&::-webkit-scrollbar]:hidden"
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
                            "flex h-7 shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-2 font-medium outline-none pointer-coarse:h-9",
                            "transition-colors duration-150 hover:duration-0 motion-reduce:transition-none",
                            "focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2",
                            active
                                ? "bg-accent text-foreground"
                                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                        )}
                    >
                        <Icon
                            className={cn("size-4 shrink-0 stroke-[1.75]", active ? "text-foreground" : "text-muted-foreground")}
                            aria-hidden="true"
                        />
                        <span>{tGroups(labelKey)}</span>
                    </Link>
                );
            })}
        </nav>
    );
}
