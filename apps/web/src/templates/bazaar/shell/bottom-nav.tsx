"use client";

import { Heart, House, LayoutGrid, ShoppingCart, UserRound, type LucideIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { useCart } from "#/lib/client/use-cart";
import { useSession } from "#/lib/client/use-session";
import { usePathname } from "#/lib/i18n/navigation";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { isUnder, scrollBehavior, tabAriaCurrent, tabTapAction } from "../lib/tab-tap";
import { FOCUS_RING, localizedCountLabel } from "../ui/styles";

interface NavItem {
    key: "home" | "categories" | "cart" | "lists" | "account";
    href: string;
    /** The tab's root page: re-tapping the tab here scrolls to the top, deeper in it goes back here. */
    root: string;
    icon: LucideIcon;
    /** Paths (besides `root`) that light this item up. */
    match: (pathname: string) => boolean;
}

/**
 * The mobile bottom nav: a full-width bar fixed to the bottom edge (above the safe-area inset) with
 * five labelled items (home, categories, cart with its live count, lists, account — "sign in" for
 * guests). The active item's icon sits in an accent-soft pill. It behaves like a native tab bar:
 * re-tapping the active tab on its root page smooth-scrolls to the top (instant under reduced
 * motion); re-tapping it deep inside its section (an order under Account, a category under
 * Categories) goes back to the tab's root. Every item reacts the moment a finger lands. An open
 * sheet or dialog is modal and covers the bar, so a tap there dismisses the overlay first.
 * `aria-current` is `page` on the tab's root and `true` deeper in its section. Hidden from `lg`, and
 * on pages that render `<ShellHide parts={["bottom-nav"]}/>` (a sticky action bar owns the bottom).
 */
export function BottomNav() {
    const t = useTranslations("bazaar.shell");
    const locale = useLocale();
    const pathname = usePathname();
    const { count } = useCart();
    const { signedIn } = useSession();

    const items: NavItem[] = [
        { key: "home", href: "/", root: "/", icon: House, match: (p) => p === "/" },
        {
            key: "categories",
            href: "/categories",
            root: "/categories",
            icon: LayoutGrid,
            match: (p) => isUnder(p, "/categories") || isUnder(p, "/category"),
        },
        { key: "cart", href: "/cart", root: "/cart", icon: ShoppingCart, match: (p) => isUnder(p, "/cart") },
        {
            key: "lists",
            href: signedIn ? "/account/lists" : "/login?next=%2Faccount%2Flists",
            root: "/account/lists",
            icon: Heart,
            match: (p) => isUnder(p, "/account/lists"),
        },
        {
            key: "account",
            href: signedIn ? "/account" : "/login",
            root: signedIn ? "/account" : "/login",
            icon: UserRound,
            match: (p) => (isUnder(p, "/account") && !isUnder(p, "/account/lists")) || isUnder(p, "/login"),
        },
    ];
    const badge = localizedCountLabel(count, locale);

    return (
        <nav
            data-shell="bottom-nav"
            aria-label={t("bottomNav")}
            className="fixed inset-x-0 bottom-0 z-bottom-nav border-t border-divider bg-surface px-safe pb-[env(safe-area-inset-bottom,0px)] shadow-bar lg:hidden"
        >
            <ul className="flex h-15 items-stretch">
                {items.map((item) => {
                    const state = { active: item.match(pathname), atRoot: pathname === item.root };
                    const active = state.active;
                    const Icon = item.icon;
                    const label = item.key === "account" && !signedIn ? t("signIn") : t(`nav.${item.key}`);
                    return (
                        <li key={item.key} className="flex flex-1">
                            <ShopLink
                                href={state.active && !state.atRoot ? item.root : item.href}
                                prefetch="eager"
                                aria-current={tabAriaCurrent(state)}
                                aria-label={item.key === "cart" && count > 0 ? t("cartWithCount", { count }) : undefined}
                                onClick={(event) => {
                                    if (tabTapAction(state) !== "scroll-top") return;
                                    event.preventDefault();
                                    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                                    window.scrollTo({ top: 0, behavior: scrollBehavior(reduced) });
                                }}
                                className={cn(
                                    "pressable flex flex-1 flex-col items-center justify-center gap-0.5 rounded-control [--press-scale:0.92]",
                                    FOCUS_RING,
                                    active ? "text-accent-ink" : "text-muted-foreground",
                                )}
                            >
                                <span
                                    className={cn(
                                        "relative grid h-7 w-12 place-items-center rounded-pill transition-colors",
                                        active && "bg-accent-soft",
                                    )}
                                >
                                    <Icon aria-hidden="true" className={cn("size-5.5", active && "stroke-[2.25]")} />
                                    {item.key === "cart" && badge ? (
                                        <span
                                            aria-hidden="true"
                                            className="absolute end-1 -top-0.5 grid h-4.5 min-w-4.5 place-items-center rounded-pill bg-accent px-1 text-[0.625rem] leading-none font-bold text-accent-foreground ring-2 ring-surface tabular-nums"
                                        >
                                            {badge}
                                        </span>
                                    ) : null}
                                </span>
                                <span className={cn("text-caption leading-4", active ? "font-bold" : "font-medium")}>
                                    {label}
                                </span>
                            </ShopLink>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}
