import { CircleUserRound, ShoppingBag } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";

import { BrandMark } from "#/components/layout/brand";
import { LocaleSwitch, type ThemeChoice, ThemeToggle } from "#/components/layout/preferences";
import { SearchBox } from "#/components/layout/search-box";
import { cartItemCount } from "#/lib/cart";
import { getCart, getCategories, getMe } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import type { StorefrontTenant } from "#/lib/tenant/current-tenant";

/**
 * Sticky site header: brand, search (with suggestions), language + theme, account, and the cart
 * badge — then a scrollable row of top-level categories. Server-rendered; only the search box,
 * the switches, and the theme toggle hydrate.
 */
export async function Header({ tenant, theme }: { tenant: StorefrontTenant; theme: ThemeChoice }) {
    const [t, locale, categories, cart, me] = await Promise.all([
        getTranslations("common"),
        getLocale(),
        getCategories(),
        getCart(),
        getMe(),
    ]);
    const count = cartItemCount(cart);
    const roots = categories.filter((c) => c.parent_id === null || c.parent_id === undefined).slice(0, 10);
    const brand = tenant.branding;

    return (
        <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur-xl">
            <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:h-20 sm:gap-6">
                <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label={brand.name}>
                    <BrandMark name={brand.name} logoUrl={brand.logoUrl} />
                    <span className="hidden flex-col leading-tight sm:flex">
                        <span className="text-lg font-black tracking-tight text-foreground">{brand.name}</span>
                        {brand.tagline ? <span className="text-xs text-muted-foreground">{brand.tagline}</span> : null}
                    </span>
                </Link>
                <SearchBox className="hidden flex-1 md:block" />
                <div className="ms-auto flex items-center gap-1">
                    <LocaleSwitch />
                    <ThemeToggle initial={theme} />
                    <Link
                        href={me ? "/account" : "/login"}
                        className="hidden h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-foreground transition hover:bg-muted sm:flex"
                    >
                        <CircleUserRound aria-hidden="true" className="size-5" />
                        <span>{me ? t("account") : t("login")}</span>
                    </Link>
                    <Link
                        href="/cart"
                        className="relative grid size-10 place-items-center rounded-xl text-foreground transition hover:bg-muted"
                        aria-label={`${t("cart")} (${count})`}
                    >
                        <ShoppingBag aria-hidden="true" className="size-5" />
                        {count > 0 ? (
                            <span className="absolute -top-0.5 -end-0.5 grid min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] leading-5 font-bold text-accent-foreground">
                                {formatNumber(count, locale)}
                            </span>
                        ) : null}
                    </Link>
                </div>
            </div>
            {roots.length > 0 ? (
                <nav aria-label={t("categories")} className="mx-auto hidden max-w-7xl px-4 md:block">
                    <ul className="-mb-px flex gap-1 overflow-x-auto pb-2 [scrollbar-width:none]">
                        <li>
                            <Link
                                href="/products"
                                className="block rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition hover:bg-muted hover:text-foreground"
                            >
                                {t("allProducts")}
                            </Link>
                        </li>
                        {roots.map((category) => (
                            <li key={category.id}>
                                <Link
                                    href={`/category/${encodeURIComponent(category.slug ?? String(category.id))}`}
                                    className="block rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition hover:bg-muted hover:text-foreground"
                                >
                                    {category.name}
                                </Link>
                            </li>
                        ))}
                    </ul>
                </nav>
            ) : null}
        </header>
    );
}
