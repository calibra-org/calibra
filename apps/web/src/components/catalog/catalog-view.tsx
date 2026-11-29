import { ChevronLeft, ChevronRight, PackageSearch, SlidersHorizontal } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { AutoSubmitSelect } from "#/components/catalog/auto-submit-select";
import { ProductGrid } from "#/components/product/product-card";
import { buttonClass } from "#/components/ui/button";
import { Checkbox, Input, Select } from "#/components/ui/field";
import { EmptyState } from "#/components/ui/misc";
import { type CatalogParams, catalogHref, hasActiveFilters, SORTS, toProductQuery } from "#/lib/catalog-query";
import { getAttributesWithTerms, getBrands, getMoneyConfig, listProducts } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";

/**
 * The catalog listing shared by `/products`, `/search`, and `/category/[slug]`: a filter panel
 * (brand, price range in the shop's display currency, availability, sale, featured, one attribute
 * term — exactly the filters `GET /products` supports), a sort control, the product grid, and
 * pagination. The filter panel is a plain GET form, so it works without JavaScript; URLs are
 * shareable and the back button just works.
 */
export async function CatalogView({
    pathname,
    params,
    fixedCategory,
    title,
    subtitle,
    above,
}: {
    /** Locale-less path of the page, e.g. `/products` or `/category/phones`. */
    pathname: string;
    params: CatalogParams;
    /** A category the page is scoped to (not removable through the filters). */
    fixedCategory?: string;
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
    const query = toProductQuery(fixedCategory ? { ...params, category: fixedCategory } : params, money);
    const { data: products, meta } = await listProducts(query);
    const sortLabels: Record<string, string> = {
        featured: t("sortFeatured"),
        newest: t("sortNewest"),
        price_asc: t("sortPriceAsc"),
        price_desc: t("sortPriceDesc"),
        popularity: t("sortPopularity"),
    };
    const facetAttributes = attributes.filter((a) => a.terms.length > 0).slice(0, 4);
    const active = hasActiveFilters(params);
    const action = locale === "fa" ? pathname : `/${locale}${pathname}`;
    const Prev = locale === "fa" ? ChevronRight : ChevronLeft;
    const Next = locale === "fa" ? ChevronLeft : ChevronRight;

    const filters = (prefix: string) => (
        <form action={action} method="get" className="space-y-6">
            {params.q ? <input type="hidden" name="q" value={params.q} /> : null}
            {params.sort ? <input type="hidden" name="sort" value={params.sort} /> : null}
            {brands.length > 0 ? (
                <div className="space-y-2">
                    <label htmlFor={`${prefix}-brand`} className="text-sm font-bold text-foreground">
                        {t("brand")}
                    </label>
                    <Select id={`${prefix}-brand`} name="brand" defaultValue={params.brand ?? ""}>
                        <option value="">{t("allBrands")}</option>
                        {brands.map((b) => (
                            <option key={b.id} value={b.slug ?? String(b.id)}>
                                {b.name}
                            </option>
                        ))}
                    </Select>
                </div>
            ) : null}
            <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-bold text-foreground">{t("price", { symbol: money.symbol })}</legend>
                <div className="grid grid-cols-2 gap-2">
                    <Input
                        name="min"
                        inputMode="numeric"
                        placeholder={t("priceMin")}
                        aria-label={t("priceMin")}
                        defaultValue={params.min ?? ""}
                    />
                    <Input
                        name="max"
                        inputMode="numeric"
                        placeholder={t("priceMax")}
                        aria-label={t("priceMax")}
                        defaultValue={params.max ?? ""}
                    />
                </div>
            </fieldset>
            <fieldset className="space-y-1">
                <legend className="mb-2 text-sm font-bold text-foreground">{t("availability")}</legend>
                <Checkbox name="in_stock" value="1" defaultChecked={Boolean(params.in_stock)} label={t("inStockOnly")} />
                <Checkbox name="on_sale" value="1" defaultChecked={Boolean(params.on_sale)} label={t("onSaleOnly")} />
                <Checkbox name="featured" value="1" defaultChecked={Boolean(params.featured)} label={t("featuredOnly")} />
            </fieldset>
            {facetAttributes.length > 0 ? (
                <div className="space-y-2">
                    <label htmlFor={`${prefix}-attr`} className="text-sm font-bold text-foreground">
                        {t("attribute")}
                    </label>
                    <Select id={`${prefix}-attr`} name="attr" defaultValue={params.attr ?? ""}>
                        <option value="">{t("anyValue")}</option>
                        {facetAttributes.map(({ attribute, terms }) => (
                            <optgroup key={attribute.id} label={attribute.name}>
                                {terms
                                    .filter((term) => term.slug)
                                    .map((term) => (
                                        <option key={term.id} value={`${attribute.code}:${term.slug}`}>
                                            {term.name}
                                        </option>
                                    ))}
                            </optgroup>
                        ))}
                    </Select>
                </div>
            ) : null}
            <div className="flex gap-2">
                <button type="submit" className={buttonClass("primary", "md", "flex-1")}>
                    {t("applyFilters")}
                </button>
                {active ? (
                    <Link
                        href={catalogHref(pathname, params, {
                            brand: null,
                            min: null,
                            max: null,
                            in_stock: null,
                            on_sale: null,
                            featured: null,
                            attr: null,
                        })}
                        className={buttonClass("ghost")}
                    >
                        {t("clearFilters")}
                    </Link>
                ) : null}
            </div>
        </form>
    );

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="space-y-1">
                    <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">{title}</h1>
                    <p className="text-sm text-muted-foreground">{subtitle ?? t("results", { count: meta.total })}</p>
                </div>
                <form action={action} method="get" className="flex items-center gap-2">
                    {Object.entries(params)
                        .filter(([key]) => key !== "sort" && key !== "page")
                        .map(([key, value]) => (
                            <input key={key} type="hidden" name={key} value={value} />
                        ))}
                    <label htmlFor="f-sort" className="text-sm whitespace-nowrap text-muted-foreground">
                        {t("sort")}
                    </label>
                    <AutoSubmitSelect id="f-sort" name="sort" defaultValue={params.sort ?? ""} className="h-10 w-auto min-w-40">
                        <option value="">{t("sortDefault")}</option>
                        {SORTS.map((s) => (
                            <option key={s} value={s}>
                                {sortLabels[s]}
                            </option>
                        ))}
                    </AutoSubmitSelect>
                    <noscript>
                        <button type="submit" className={buttonClass("outline", "sm")}>
                            {t("sort")}
                        </button>
                    </noscript>
                </form>
            </div>
            {above}
            <div className="grid gap-6 lg:grid-cols-[17rem_1fr]">
                <aside className="lg:sticky lg:top-36 lg:self-start">
                    <details
                        className="rounded-(--radius-card) border border-border bg-surface p-4 lg:hidden"
                        open={active || undefined}
                    >
                        <summary className="flex cursor-pointer list-none items-center gap-2 font-bold text-foreground">
                            <SlidersHorizontal aria-hidden="true" className="size-4.5" />
                            {t("filters")}
                        </summary>
                        <div className="mt-5">{filters("fm")}</div>
                    </details>
                    <div className="hidden rounded-(--radius-card) border border-border bg-surface p-5 lg:block">
                        <h2 className="mb-5 flex items-center gap-2 font-bold text-foreground">
                            <SlidersHorizontal aria-hidden="true" className="size-4.5" />
                            {t("filters")}
                        </h2>
                        {filters("fd")}
                    </div>
                </aside>
                <div className="space-y-8">
                    {products.length === 0 ? (
                        <EmptyState
                            icon={<PackageSearch aria-hidden="true" className="size-8" />}
                            title={t("emptyTitle")}
                            body={t("emptyBody")}
                        />
                    ) : (
                        <ProductGrid products={products} eager={4} />
                    )}
                    {meta.lastPage > 1 ? (
                        <nav aria-label={t("pagination")} className="flex items-center justify-center gap-3">
                            {meta.page > 1 ? (
                                <Link
                                    href={catalogHref(pathname, params, { page: String(meta.page - 1) })}
                                    className={buttonClass("outline", "sm")}
                                    rel="prev"
                                >
                                    <Prev aria-hidden="true" className="size-4" />
                                    {t("previous")}
                                </Link>
                            ) : null}
                            <span className="text-sm text-muted-foreground">
                                {t("page", { page: formatNumber(meta.page, locale), total: formatNumber(meta.lastPage, locale) })}
                            </span>
                            {meta.page < meta.lastPage ? (
                                <Link
                                    href={catalogHref(pathname, params, { page: String(meta.page + 1) })}
                                    className={buttonClass("outline", "sm")}
                                    rel="next"
                                >
                                    {t("next")}
                                    <Next aria-hidden="true" className="size-4" />
                                </Link>
                            ) : null}
                        </nav>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
