import { cn } from "@calibra/shared";
import { ChevronLeft, ChevronRight, SearchX, X } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import {
    CatalogNavProvider,
    type FacetAttribute,
    type FacetBrand,
    FilterPanel,
    MobileCatalogBar,
    PendingRegion,
    SortTabs,
} from "#/components/catalog/catalog-controls";
import { ProductGrid } from "#/components/product/product-card";
import { ProductRail } from "#/components/product/product-rail";
import { buttonClass } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/misc";
import { type CatalogParams, catalogHref, clearedFilters, hasActiveFilters, toProductQuery } from "#/lib/catalog-query";
import { getAttributesWithTerms, getBrands, getCategories, getMoneyConfig, listProducts, productRail } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";

/** Page numbers to show: first, last, and a window around the current page, with gaps as `null`. */
export function pageWindow(page: number, last: number): (number | null)[] {
    const pages = new Set([1, last, page - 1, page, page + 1].filter((p) => p >= 1 && p <= last));
    const sorted = [...pages].sort((a, b) => a - b);
    const out: (number | null)[] = [];
    sorted.forEach((p, i) => {
        if (i > 0 && p - sorted[i - 1]! > 1) out.push(null);
        out.push(p);
    });
    return out;
}

/**
 * The catalog listing shared by `/products`, `/search`, and `/category/[slug]`: title + result
 * count, active-filter chips, a filter sidebar that applies instantly (a bottom sheet with one
 * "show results" on phones), sort, the product grid (dimmed while the next results load), numbered
 * pagination, and a no-results state that suggests a way out. Exactly the filters `GET /products`
 * supports; URLs are shareable and the back button just works.
 */
export async function CatalogView({
    pathname,
    params,
    fixedCategory,
    fixedCollection,
    title,
    subtitle,
    above,
}: {
    /** Locale-less path of the page, e.g. `/products` or `/category/phones`. */
    pathname: string;
    params: CatalogParams;
    /** A category the page is scoped to (not removable through the filters). */
    fixedCategory?: string;
    /** A public collection the page lists (`/collections/<slug>`), kept out of the URL. */
    fixedCollection?: string;
    title: ReactNode;
    subtitle?: ReactNode;
    above?: ReactNode;
}) {
    const [t, locale, money, brands, attributes] = await Promise.all([
        getTranslations("catalog"),
        getLocale(),
        getMoneyConfig(),
        getBrands(),
        getAttributesWithTerms(),
    ]);
    const query = toProductQuery(
        {
            ...params,
            ...(fixedCategory ? { category: fixedCategory } : {}),
            ...(fixedCollection ? { collection: fixedCollection } : {}),
        },
        money,
    );
    const { data: products, meta } = await listProducts(query);
    const active = hasActiveFilters(params);

    const facetBrands: FacetBrand[] = brands.map((b) => ({ value: b.slug ?? String(b.id), label: b.name ?? "" }));
    const facetAttributes: FacetAttribute[] = attributes
        .filter((a) => a.terms.some((term) => term.slug))
        .slice(0, 4)
        .map(({ attribute, terms }) => ({
            code: attribute.code,
            name: attribute.name ?? attribute.code,
            terms: terms.filter((term) => term.slug).map((term) => ({ slug: term.slug!, label: term.name ?? term.slug! })),
        }));

    const chips: { key: string; label: string; href: string }[] = [];
    const flag = (key: "in_stock" | "on_sale" | "featured", label: string) => {
        if (params[key]) chips.push({ key, label, href: catalogHref(pathname, params, { [key]: null }) });
    };
    flag("in_stock", t("inStockOnly"));
    flag("on_sale", t("onSaleOnly"));
    flag("featured", t("featuredOnly"));
    if (params.brand) {
        const label = facetBrands.find((b) => b.value === params.brand)?.label ?? params.brand;
        chips.push({ key: "brand", label, href: catalogHref(pathname, params, { brand: null }) });
    }
    if (params.min || params.max) {
        const amount = (value: string) => `${formatNumber(Number(value.replace(/\D/g, "")) || 0, locale)} ${money.symbol}`;
        const label =
            params.min && params.max
                ? t("chipPriceRange", { min: amount(params.min), max: amount(params.max) })
                : params.min
                  ? t("chipPriceMin", { min: amount(params.min) })
                  : t("chipPriceMax", { max: amount(params.max!) });
        chips.push({ key: "price", label, href: catalogHref(pathname, params, { min: null, max: null }) });
    }
    if (params.attr) {
        const [code, slug] = params.attr.split(":");
        const attribute = facetAttributes.find((a) => a.code === code);
        const term = attribute?.terms.find((x) => x.slug === slug);
        chips.push({
            key: "attr",
            label: term ? `${attribute!.name}: ${term.label}` : params.attr,
            href: catalogHref(pathname, params, { attr: null }),
        });
    }

    const Prev = locale === "fa" ? ChevronRight : ChevronLeft;
    const Next = locale === "fa" ? ChevronLeft : ChevronRight;
    const empty = products.length === 0;
    const [roots, popular] = empty
        ? await Promise.all([
              getCategories().then((all) => all.filter((c) => !c.parent_id).slice(0, 6)),
              productRail({ sort: "popularity", limit: 10 }),
          ])
        : [[], []];

    return (
        <CatalogNavProvider pathname={pathname} params={params}>
            <div className="space-y-5">
                <div className="space-y-1.5">
                    <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">{title}</h1>
                    <p className="text-sm text-muted-foreground">
                        {subtitle ?? t("results", { count: meta.total, formatted: formatNumber(meta.total, locale) })}
                    </p>
                </div>
                {above}
                <MobileCatalogBar
                    params={params}
                    brands={facetBrands}
                    attributes={facetAttributes}
                    symbol={money.symbol}
                    total={meta.total}
                />
                <div className="grid gap-6 lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:gap-8">
                    <aside className="hidden lg:sticky lg:top-24 lg:block lg:self-start">
                        <FilterPanel params={params} brands={facetBrands} attributes={facetAttributes} symbol={money.symbol} />
                    </aside>
                    <div className="min-w-0 space-y-5">
                        <div className="hidden items-center justify-between gap-3 lg:flex">
                            <SortTabs current={params.sort} />
                        </div>
                        {chips.length > 0 ? (
                            <ul className="flex flex-wrap items-center gap-2" aria-label={t("activeFilters")}>
                                {chips.map((chip) => (
                                    <li key={chip.key}>
                                        <Link
                                            href={chip.href}
                                            scroll={false}
                                            className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent-soft py-1 ps-3 pe-2 text-sm font-medium text-accent-ink transition hover:border-accent-ink"
                                            aria-label={t("removeFilter", { label: chip.label })}
                                        >
                                            {chip.label}
                                            <X aria-hidden="true" className="size-3.5" />
                                        </Link>
                                    </li>
                                ))}
                                {chips.length > 1 ? (
                                    <li>
                                        <Link
                                            href={catalogHref(pathname, params, clearedFilters())}
                                            scroll={false}
                                            className="rounded-md px-2 py-1 text-sm font-semibold text-muted-foreground hover:text-foreground"
                                        >
                                            {t("clearFilters")}
                                        </Link>
                                    </li>
                                ) : null}
                            </ul>
                        ) : null}
                        <PendingRegion>
                            {empty ? (
                                <EmptyState
                                    icon={<SearchX aria-hidden="true" />}
                                    title={params.q ? t("noResultsFor", { query: params.q }) : t("emptyTitle")}
                                    body={active ? t("emptyBodyFilters") : params.q ? t("emptyBodySearch") : t("emptyBody")}
                                    action={
                                        <>
                                            {active ? (
                                                <Link
                                                    href={catalogHref(pathname, params, clearedFilters())}
                                                    className={buttonClass("primary")}
                                                >
                                                    {t("clearFilters")}
                                                </Link>
                                            ) : null}
                                            <Link href="/products" className={buttonClass(active ? "outline" : "primary")}>
                                                {t("browseAll")}
                                            </Link>
                                        </>
                                    }
                                >
                                    {roots.length > 0 ? (
                                        <div className="mt-6 w-full max-w-lg border-t border-border pt-5">
                                            <p className="mb-3 text-xs font-semibold text-muted-foreground">{t("tryCategory")}</p>
                                            <ul className="flex flex-wrap justify-center gap-2">
                                                {roots.map((c) => (
                                                    <li key={c.id}>
                                                        <Link
                                                            href={`/category/${encodeURIComponent(c.slug ?? String(c.id))}`}
                                                            className="block rounded-full border border-border-strong px-3.5 py-1.5 text-sm text-foreground transition hover:border-accent-ink hover:text-accent-ink"
                                                        >
                                                            {c.name}
                                                        </Link>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    ) : null}
                                </EmptyState>
                            ) : (
                                <ProductGrid products={products} eager={4} />
                            )}
                        </PendingRegion>
                        {empty && popular.length > 0 ? (
                            <div className="pt-6">
                                <ProductRail title={t("popularNow")} products={popular} href="/products?sort=popularity" />
                            </div>
                        ) : null}
                        {meta.lastPage > 1 ? (
                            <nav aria-label={t("pagination")} className="flex flex-wrap items-center justify-center gap-1.5 pt-4">
                                {meta.page > 1 ? (
                                    <Link
                                        href={catalogHref(pathname, params, { page: String(meta.page - 1) })}
                                        className={buttonClass("ghost", "icon")}
                                        rel="prev"
                                        aria-label={t("previous")}
                                    >
                                        <Prev aria-hidden="true" className="size-4.5" />
                                    </Link>
                                ) : null}
                                {pageWindow(meta.page, meta.lastPage).map((p, i) =>
                                    p === null ? (
                                        <span key={`gap-${i}`} className="px-1 text-muted-foreground" aria-hidden="true">
                                            …
                                        </span>
                                    ) : (
                                        <Link
                                            key={p}
                                            href={catalogHref(pathname, params, { page: p === 1 ? null : String(p) })}
                                            aria-current={p === meta.page ? "page" : undefined}
                                            aria-label={t("pageN", { page: formatNumber(p, locale) })}
                                            className={cn(
                                                "grid size-10 place-items-center rounded-lg text-sm font-semibold tabular-nums transition",
                                                p === meta.page
                                                    ? "bg-foreground text-background"
                                                    : "text-foreground hover:bg-muted",
                                            )}
                                        >
                                            {formatNumber(p, locale)}
                                        </Link>
                                    ),
                                )}
                                {meta.page < meta.lastPage ? (
                                    <Link
                                        href={catalogHref(pathname, params, { page: String(meta.page + 1) })}
                                        className={buttonClass("ghost", "icon")}
                                        rel="next"
                                        aria-label={t("next")}
                                    >
                                        <Next aria-hidden="true" className="size-4.5" />
                                    </Link>
                                ) : null}
                            </nav>
                        ) : null}
                    </div>
                </div>
            </div>
        </CatalogNavProvider>
    );
}
