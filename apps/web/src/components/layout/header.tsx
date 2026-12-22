import { SHOP_IS_MULTILINGUAL } from "@raayti/composer/locales";
import { CircleUserRound, ShoppingBag } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";

import { BrandMark } from "#/components/layout/brand";
import { DeliverTo } from "#/components/layout/deliver-to";
import { LocaleSwitch } from "#/components/layout/preferences";
import { SearchBox } from "#/components/layout/search-box";
import { cartItemCount } from "#/lib/cart";
import { getCart, getCategories, getMe } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import type { StorefrontTenant } from "#/lib/tenant/current-tenant";

/**
 * Site header. A sticky bar — brand, search with suggestions, language, account, cart with
 * its count — and below it a horizontally scrolling row of top-level categories that scrolls away
 * with the page. On phones the search drops to its own full-width row (it is the main way in) and
 * account moves to the bottom tab bar.
 */
export async function Header({ tenant }: { tenant: StorefrontTenant }) {
    const [t, locale, categories, cart, me] = await Promise.all([
        getTranslations("common"),
        getLocale(),
        getCategories(),
        getCart(),
        getMe(),
    ]);
    const count = cartItemCount(cart);
    const roots = categories.filter((c) => c.parent_id === null || c.parent_id === undefined).slice(0, 12);
    const brand = tenant.branding;
    const countLabel = count > 0 ? t("cartWithCount", { count }) : t("cart");

    return (
        <>
            <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur-xl backdrop-saturate-150">
                <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-2 gap-y-2.5 px-4 py-2.5 md:h-[4.5rem] md:flex-nowrap md:gap-x-6 md:py-0">
                    <Link
                        href={routes.home.generate()}
                        className="flex min-w-0 shrink-0 items-center gap-2.5 rounded-lg"
                        aria-label={brand.name}
                    >
                        <BrandMark name={brand.name} logoUrl={brand.logoUrl} />
                        <span className="flex min-w-0 flex-col leading-tight">
                            <span className="truncate text-base font-extrabold tracking-tight text-foreground sm:text-lg">
                                {brand.name}
                            </span>
                            {brand.tagline ? (
                                <span className="hidden truncate text-xs text-muted-foreground lg:block">{brand.tagline}</span>
                            ) : null}
                        </span>
                    </Link>
                    <SearchBox className="order-last w-full md:order-none md:max-w-2xl md:flex-1" />
                    <div className="ms-auto flex items-center gap-0.5 sm:gap-1">
                        {SHOP_IS_MULTILINGUAL ? <LocaleSwitch /> : null}
                        <Link
                            href={me ? routes.account.overview.generate() : routes.login.generate()}
                            className="hidden h-10 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-foreground transition hover:bg-muted md:flex"
                        >
                            <CircleUserRound aria-hidden="true" className="size-5" />
                            <span>{me ? t("account") : t("login")}</span>
                        </Link>
                        <Link
                            href={routes.cart.generate()}
                            aria-label={countLabel}
                            className="relative flex h-10 items-center gap-2 rounded-lg px-2.5 text-sm font-semibold text-foreground transition hover:bg-muted md:border md:border-border md:px-3.5"
                        >
                            <ShoppingBag aria-hidden="true" className="size-5" />
                            <span className="hidden md:inline">{t("cart")}</span>
                            {count > 0 ? (
                                <span className="absolute -top-1 -end-1 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-2xs font-bold text-accent-foreground ring-2 ring-surface tabular-nums md:static md:ring-0">
                                    {formatNumber(count, locale)}
                                </span>
                            ) : null}
                        </Link>
                    </div>
                </div>
            </header>
            <div className="border-b border-border bg-surface md:hidden">
                <div className="mx-auto flex max-w-7xl px-2 py-1">
                    <DeliverTo className="max-w-full" />
                </div>
            </div>
            {roots.length > 0 ? (
                <nav aria-label={t("categories")} className="border-b border-border bg-surface">
                    <div className="mx-auto flex max-w-7xl items-center gap-2 pe-2">
                        <ul className="scrollbar-none edge-fade relative flex min-w-0 flex-1 gap-1 overflow-x-auto px-4 py-2">
                            <li>
                                <Link
                                    href={routes.products.generate()}
                                    className="block rounded-full px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap text-foreground transition hover:bg-muted"
                                >
                                    {t("allProducts")}
                                </Link>
                            </li>
                            {roots.map((category) => (
                                <li key={category.id}>
                                    <Link
                                        href={routes.category.generate({ slug: category.slug ?? String(category.id) })}
                                        className="block rounded-full px-3.5 py-1.5 text-sm whitespace-nowrap text-muted-foreground transition hover:bg-muted hover:text-foreground"
                                    >
                                        {category.name}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                        <DeliverTo className="hidden max-w-72 shrink-0 md:inline-flex" />
                    </div>
                </nav>
            ) : (
                <div className="hidden border-b border-border bg-surface md:block">
                    <div className="mx-auto flex max-w-7xl justify-end px-2 py-1">
                        <DeliverTo />
                    </div>
                </div>
            )}
        </>
    );
}
