"use client";

import { Heart, House, LayoutGrid, ShoppingCart, UserRound, type LucideIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { useCart } from "#/lib/client/use-cart";
import { useHydrated } from "#/lib/client/use-hydrated";
import { useSession } from "#/lib/client/use-session";
import { usePathname } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { scrollBehavior, tabAriaCurrent, tabTapAction } from "../lib/tab-tap";
import { LabelSkeleton } from "../ui/feedback";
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
    const hydrated = useHydrated();
    const cart = useCart();
    /** The cart cache can fill before hydration; the cached shell was drawn with no count. */
    const count = hydrated ? cart.count : 0;
    const { signedIn, known } = useSession();
    /** Unknown until the session streams in: the account links are right for everyone (the proxy sends a guest to the sign-in and back). */
    const toAccount = signedIn || !known;

    const items: NavItem[] = [
        {
            key: "home",
            href: routes.home.generate(),
            root: routes.home.generate(),
            icon: House,
            match: (p) => routes.home.matches(p),
        },
        {
            key: "categories",
            href: routes.categories.generate(),
            root: routes.categories.generate(),
            icon: LayoutGrid,
            match: (p) => routes.categories.matches(p, "startsWith") || routes.category.matches(p, "startsWith"),
        },
        {
            key: "cart",
            href: routes.cart.generate(),
            root: routes.cart.generate(),
            icon: ShoppingCart,
            match: (p) => routes.cart.matches(p, "startsWith"),
        },
        {
            key: "lists",
            href: toAccount
                ? routes.account.lists.generate()
                : routes.login.generate(undefined, { next: routes.account.lists.generate() }),
            root: routes.account.lists.generate(),
            icon: Heart,
            match: (p) => routes.account.lists.matches(p, "startsWith"),
        },
        {
            key: "account",
            href: toAccount ? routes.account.overview.generate() : routes.login.generate(),
            root: toAccount ? routes.account.overview.generate() : routes.login.generate(),
            icon: UserRound,
            match: (p) =>
                (routes.account.overview.matches(p, "startsWith") && !routes.account.lists.matches(p, "startsWith")) ||
                routes.login.matches(p, "startsWith"),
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
                    /** Neither "sign in" nor "account" before we know which is true. */
                    const pending = item.key === "account" && !known;
                    const label = item.key === "account" && !signedIn ? t("signIn") : t(`nav.${item.key}`);
                    return (
                        <li key={item.key} className="flex flex-1">
                            <ShopLink
                                href={state.active && !state.atRoot ? item.root : item.href}
                                prefetch="eager"
                                aria-current={tabAriaCurrent(state)}
                                aria-label={
                                    item.key === "cart" && count > 0
                                        ? t("cartWithCount", { count })
                                        : pending
                                          ? t("nav.account")
                                          : undefined
                                }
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
                                    {pending ? <LabelSkeleton>{label}</LabelSkeleton> : label}
                                </span>
                            </ShopLink>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}
