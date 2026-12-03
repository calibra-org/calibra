"use client";

import { cn } from "@raayti/shared";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, LogOut } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { logout } from "#/actions/auth";
import { ACCOUNT_NAV, activeNavItem } from "#/lib/account-nav";
import { Link, usePathname } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

/**
 * The account sections, rendered from {@link ACCOUNT_NAV}. `sidebar` is the desktop rail (active
 * row marked with an accent edge, Digikala-style); `list` is the phone menu on the overview page —
 * full-width rows with a chevron. Both end with sign out.
 */
export function AccountNav({ variant = "sidebar", className }: { variant?: "sidebar" | "list"; className?: string }) {
    const t = useTranslations("accountNav");
    const locale = useLocale();
    const pathname = usePathname();
    const active = activeNavItem(ACCOUNT_NAV, pathname);
    const Chevron = locale === "fa" ? ChevronLeft : ChevronRight;
    const list = variant === "list";

    return (
        <nav aria-label={t("menu")} className={className}>
            <ul className={cn(list ? "divide-y divide-border" : "space-y-0.5")}>
                {ACCOUNT_NAV.map((item) => {
                    const isActive = active?.key === item.key;
                    const Icon = item.icon;
                    return (
                        <li key={item.key}>
                            <Link
                                href={item.href}
                                aria-current={isActive ? "page" : undefined}
                                className={cn(
                                    "relative flex items-center gap-3 text-sm transition",
                                    list
                                        ? "px-1 py-3.5 font-medium text-foreground active:bg-muted"
                                        : "rounded-lg px-3 py-2.5 hover:bg-muted",
                                    !list && isActive && "bg-accent-soft font-bold text-accent-ink",
                                    !list && !isActive && "font-medium text-foreground",
                                )}
                            >
                                {!list && isActive ? (
                                    <span
                                        aria-hidden="true"
                                        className="absolute inset-y-1.5 -start-2 w-1 rounded-full bg-accent"
                                    />
                                ) : null}
                                <Icon aria-hidden="true" className={cn("size-5 shrink-0", list && "text-muted-foreground")} />
                                <span className="flex-1">{t(item.key)}</span>
                                {list ? <Chevron aria-hidden="true" className="size-4 text-muted-foreground" /> : null}
                            </Link>
                        </li>
                    );
                })}
                <li className={cn(!list && "mt-1 border-t border-border pt-1")}>
                    <form action={logout}>
                        <button
                            type="submit"
                            className={cn(
                                "flex w-full items-center gap-3 text-sm font-medium text-danger-ink transition",
                                list ? "px-1 py-3.5" : "rounded-lg px-3 py-2.5 hover:bg-danger-soft",
                            )}
                        >
                            <LogOut aria-hidden="true" className="size-5" />
                            {t("logout")}
                        </button>
                    </form>
                </li>
            </ul>
        </nav>
    );
}

/**
 * Phones only: on every account page but the overview, a slim "← Account / Section" bar replaces the
 * sidebar, so the shopper always has one tap back to the menu.
 */
export function AccountMobileBar() {
    const t = useTranslations("accountNav");
    const locale = useLocale();
    const pathname = usePathname();
    if (routes.account.overview.matches(pathname)) return null;
    const active = activeNavItem(ACCOUNT_NAV, pathname);
    const Back = locale === "fa" ? ArrowRight : ArrowLeft;
    return (
        <div className="mb-4 flex items-center gap-2 lg:hidden print:hidden">
            <Link
                href={routes.account.overview.generate()}
                className="inline-flex items-center gap-1.5 rounded-lg py-1.5 pe-2 text-sm font-semibold text-muted-foreground hover:text-foreground"
            >
                <Back aria-hidden="true" className="size-4.5" />
                {t("title")}
            </Link>
            {active && active.key !== "overview" ? (
                <>
                    <span aria-hidden="true" className="text-border-strong">
                        /
                    </span>
                    <span className="text-sm font-bold text-foreground">{t(active.key)}</span>
                </>
            ) : null}
        </div>
    );
}
