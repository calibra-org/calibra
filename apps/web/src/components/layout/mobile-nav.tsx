"use client";

import { cn } from "@calibra/shared";
import { CircleUserRound, House, LayoutGrid, Search, ShoppingBag } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { formatNumber } from "#/lib/format";
import { Link, usePathname } from "#/lib/i18n/navigation";

/**
 * Bottom tab bar on phones (hidden from `md` up): home, categories, search, cart (with badge),
 * account. Sits above the iOS home indicator via `env(safe-area-inset-bottom)`.
 */
export function MobileNav({ cartCount, signedIn }: { cartCount: number; signedIn: boolean }) {
    const t = useTranslations("common");
    const locale = useLocale();
    const pathname = usePathname();
    const items = [
        { href: "/", label: t("home"), icon: House, active: pathname === "/" },
        { href: "/categories", label: t("categories"), icon: LayoutGrid, active: pathname.startsWith("/categor") },
        { href: "/search", label: t("search"), icon: Search, active: pathname.startsWith("/search") },
        { href: "/cart", label: t("cart"), icon: ShoppingBag, active: pathname.startsWith("/cart"), badge: cartCount },
        {
            href: signedIn ? "/account" : "/login",
            label: signedIn ? t("account") : t("login"),
            icon: CircleUserRound,
            active: pathname.startsWith("/account") || pathname === "/login",
        },
    ];
    return (
        <nav
            aria-label={t("menu")}
            className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-raised/95 pb-[env(safe-area-inset-bottom)] shadow-bar backdrop-blur-xl md:hidden"
        >
            <ul className="grid grid-cols-5">
                {items.map(({ href, label, icon: Icon, active, badge }) => (
                    <li key={href}>
                        <Link
                            href={href}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                                "relative flex flex-col items-center gap-1 pt-2.5 pb-2 text-2xs font-medium transition-colors",
                                active ? "text-accent-ink" : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {active ? (
                                <span
                                    aria-hidden="true"
                                    className="absolute inset-x-1/4 top-0 h-0.5 rounded-full bg-accent-ink"
                                />
                            ) : null}
                            <span className="relative">
                                <Icon aria-hidden="true" strokeWidth={active ? 2.25 : 1.75} className="size-5.5" />
                                {badge ? (
                                    <span className="absolute -top-1.5 -end-2.5 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-foreground ring-2 ring-raised tabular-nums">
                                        {formatNumber(badge, locale)}
                                    </span>
                                ) : null}
                            </span>
                            {label}
                        </Link>
                    </li>
                ))}
            </ul>
        </nav>
    );
}
