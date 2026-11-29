"use client";

import { Heart, House, LayoutGrid, ShoppingCart, UserRound, type LucideIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { useCart } from "#/lib/client/use-cart";
import { useSession } from "#/lib/client/use-session";
import { Link, usePathname } from "#/lib/i18n/navigation";
import { cn } from "#/templates/bazaar/lib/cn";

import { FOCUS_RING, localizedCountLabel } from "../ui/styles";

interface NavItem {
    key: "home" | "categories" | "cart" | "lists" | "account";
    href: string;
    icon: LucideIcon;
    /** Paths (besides `href`) that light this item up. */
    match: (pathname: string) => boolean;
}

/** Whether `pathname` is `base` or below it. */
function under(pathname: string, base: string): boolean {
    return pathname === base || pathname.startsWith(`${base}/`);
}

/**
 * The floating mobile bottom nav: a centred pill 16px above the bottom edge with five icon items
 * (home, categories, cart with its live count, lists, account — "sign in" for guests). The active
 * item sits in an accent-soft disc; tapping it again scrolls to the top. Hidden from `lg`, and on
 * pages that render `<ShellHide parts={["bottom-nav"]}/>` (a sticky action bar owns the bottom).
 */
export function BottomNav() {
    const t = useTranslations("bazaar.shell");
    const locale = useLocale();
    const pathname = usePathname();
    const { count } = useCart();
    const { signedIn } = useSession();

    const items: NavItem[] = [
        { key: "home", href: "/", icon: House, match: (p) => p === "/" },
        {
            key: "categories",
            href: "/categories",
            icon: LayoutGrid,
            match: (p) => under(p, "/categories") || under(p, "/category"),
        },
        { key: "cart", href: "/cart", icon: ShoppingCart, match: (p) => under(p, "/cart") },
        {
            key: "lists",
            href: signedIn ? "/account/lists" : "/login?next=%2Faccount%2Flists",
            icon: Heart,
            match: (p) => under(p, "/account/lists"),
        },
        {
            key: "account",
            href: signedIn ? "/account" : "/login",
            icon: UserRound,
            match: (p) => (under(p, "/account") && !under(p, "/account/lists")) || under(p, "/login"),
        },
    ];
    const badge = localizedCountLabel(count, locale);

    return (
        <nav
            data-shell="bottom-nav"
            aria-label={t("bottomNav")}
            className="fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] z-bottom-nav mx-auto flex h-14 w-[min(21rem,calc(100%-2rem))] items-center justify-around rounded-pill border border-divider bg-surface/95 px-1 shadow-float backdrop-blur lg:hidden"
        >
            {items.map((item) => {
                const active = item.match(pathname);
                const Icon = item.icon;
                const label = item.key === "account" && !signedIn ? t("signIn") : t(`nav.${item.key}`);
                return (
                    <Link
                        key={item.key}
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        aria-label={item.key === "cart" && count > 0 ? t("cartWithCount", { count }) : label}
                        onClick={(event) => {
                            if (active && item.match(pathname) && item.href === pathname) {
                                event.preventDefault();
                                window.scrollTo({
                                    top: 0,
                                    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
                                });
                            }
                        }}
                        className={cn(
                            "relative grid size-11 place-items-center rounded-full transition-colors",
                            FOCUS_RING,
                            active ? "bg-accent-soft text-accent-ink" : "text-muted-foreground",
                        )}
                    >
                        <Icon aria-hidden="true" className={cn("size-5.5", active && "stroke-[2.25]")} />
                        {item.key === "cart" && badge ? (
                            <span
                                aria-hidden="true"
                                className="absolute end-0.5 top-0.5 grid h-4.5 min-w-4.5 place-items-center rounded-pill bg-accent px-1 text-[0.625rem] leading-none font-bold text-accent-foreground ring-2 ring-surface tabular-nums"
                            >
                                {badge}
                            </span>
                        ) : null}
                    </Link>
                );
            })}
        </nav>
    );
}
