"use client";

import { ArrowRight, LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { logout } from "#/actions/auth";
import { ACCOUNT_NAV, activeNavItem } from "#/lib/account-nav";
import { usePathname } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { CartLink } from "../shell/header-parts";
import { IconLink } from "../ui/button";
import { ChevronForward } from "../ui/layout";
import { FOCUS_RING } from "../ui/styles";

/**
 * The account sections, rendered from {@link ACCOUNT_NAV} (the same list the default template uses,
 * so a new section is one entry there). `sidebar`: the desktop rail inside the identity card, the
 * active row marked with an accent edge. `list`: the phone menu on the overview — 56px rows with a
 * soft icon tile and a chevron. Both end with sign out.
 */
export function AccountNavList({ variant = "sidebar", className }: { variant?: "sidebar" | "list"; className?: string }) {
    const t = useTranslations("accountNav");
    const pathname = usePathname();
    const active = activeNavItem(ACCOUNT_NAV, pathname);
    const list = variant === "list";
    const items = list ? ACCOUNT_NAV.filter((item) => item.key !== "overview") : ACCOUNT_NAV;

    return (
        <nav aria-label={t("menu")} className={className}>
            <ul className={cn(list ? "divide-y divide-divider" : "flex flex-col")}>
                {items.map((item) => {
                    const isActive = active?.key === item.key;
                    const Icon = item.icon;
                    return (
                        <li key={item.key}>
                            <ShopLink
                                href={item.href}
                                aria-current={isActive ? "page" : undefined}
                                className={cn(
                                    "relative flex items-center gap-3 text-body transition-colors",
                                    FOCUS_RING,
                                    list
                                        ? "min-h-14 px-1 font-medium text-foreground active:bg-muted"
                                        : "min-h-13 px-4 hover:bg-muted",
                                    !list && isActive && "font-bold text-accent-ink",
                                    !list && !isActive && "font-medium text-foreground",
                                )}
                            >
                                {!list && isActive ? (
                                    <span
                                        aria-hidden="true"
                                        className="absolute inset-y-2 start-0 w-1 rounded-e-pill bg-accent"
                                    />
                                ) : null}
                                {list ? (
                                    <span className="grid size-9 shrink-0 place-items-center rounded-tile bg-muted text-foreground">
                                        <Icon aria-hidden="true" className="size-5" />
                                    </span>
                                ) : (
                                    <Icon aria-hidden="true" className="size-5 shrink-0" />
                                )}
                                <span className="flex-1">{t(item.key)}</span>
                                {list ? <ChevronForward className="text-muted-foreground" /> : null}
                            </ShopLink>
                        </li>
                    );
                })}
                <li className={cn(!list && "mt-1 border-t border-divider")}>
                    <form action={logout}>
                        <button
                            type="submit"
                            className={cn(
                                "flex w-full items-center gap-3 text-body font-medium text-danger-ink transition-colors",
                                FOCUS_RING,
                                list ? "min-h-14 px-1" : "min-h-13 px-4 hover:bg-danger-soft",
                            )}
                        >
                            {list ? (
                                <span className="grid size-9 shrink-0 place-items-center rounded-tile bg-danger-soft">
                                    <LogOut aria-hidden="true" className="size-5" />
                                </span>
                            ) : (
                                <LogOut aria-hidden="true" className="size-5" />
                            )}
                            {t("logout")}
                        </button>
                    </form>
                </li>
            </ul>
        </nav>
    );
}

/**
 * Where "back" leads from an account page: one level up the account tree (an order → orders, an
 * order's return form → the order, a section → the overview), never browser history, so a deep link
 * from an SMS still has a sensible way out. Pure.
 */
export function accountParentPath(pathname: string): string | null {
    if (routes.account.overview.matches(pathname)) return null;
    const segments = pathname.split("/").filter(Boolean);
    if (segments.length <= 2) return routes.account.overview.generate();
    return `/${segments.slice(0, -1).join("/")}`;
}

/**
 * The phone toolbar every account page renders instead of the shop's mobile header (sticky, 56px):
 * the overview shows the account title and the cart; inner pages show back (one level up) and the
 * section title. `title` overrides the section name (an order number, a list name).
 */
export function AccountTopBar({ title }: { title?: ReactNode }) {
    const t = useTranslations("accountNav");
    const tc = useTranslations("bazaar.account");
    const pathname = usePathname();
    const parent = accountParentPath(pathname);
    const section = activeNavItem(ACCOUNT_NAV, pathname);
    const heading = title ?? (section ? t(section.key === "overview" ? "title" : section.key) : t("title"));
    return (
        <div className="sticky top-0 z-header flex h-14 items-center gap-1 border-b border-divider bg-surface px-2 lg:hidden print:hidden">
            {parent ? (
                <IconLink href={parent} label={tc("back")} size="lg">
                    <ArrowRight aria-hidden="true" className="size-5.5 ltr:-scale-x-100" />
                </IconLink>
            ) : (
                <span aria-hidden="true" className="w-2" />
            )}
            <div className="min-w-0 flex-1 truncate text-title-sm font-bold text-foreground">{heading}</div>
            <CartLink />
        </div>
    );
}
