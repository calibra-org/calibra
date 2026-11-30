"use client";

import { RotateCw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef } from "react";

import { catalogHref } from "#/lib/catalog-query";
import type { CardProduct } from "#/lib/client/card-product";
import { type ProductPage, useInfiniteProducts } from "#/lib/client/use-infinite-products";
import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { listingQuery } from "../lib/filter-model";
import { ProductCard } from "../product/product-card";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

import type { CardStyle } from "./design-settings";
import { GRID_STYLE_CLASSES, GridCardSkeleton } from "./grid";
import { RESULTS_ANCHOR, useListing } from "./listing-context";

/** How early the next page starts loading: this far before the sentinel scrolls into view. */
const PREFETCH_MARGIN = "600px";

/** Cards that load eagerly (the first visible row on any width). */
const EAGER = 4;

/**
 * One result in the merchant's card style: `standard` the grid card, `dense` the compact card in a
 * tighter grid, `list` a row on phones (one product per line) and the grid card from `lg`.
 */
function ResultCard({
    product,
    style,
    now,
    priority,
}: {
    product: CardProduct;
    style: CardStyle;
    now: number;
    priority: boolean;
}) {
    if (style === "dense")
        return <ProductCard product={product} variant="compact" now={now} priority={priority} className="h-full rounded-none" />;
    if (style === "list") {
        return (
            <>
                <ProductCard product={product} variant="row" now={now} priority={priority} className="px-3 lg:hidden" />
                <ProductCard product={product} variant="grid" now={now} className="h-full max-lg:hidden" />
            </>
        );
    }
    return <ProductCard product={product} variant="grid" now={now} priority={priority} className="h-full" />;
}

/**
 * The listing results: the server-rendered first page continued by infinite scroll
 * (`useInfiniteProducts` → `/api/products`, prefetching ~600px before the end) with skeleton cells
 * while a page loads, a retry on failure and an "all N seen" end line. Crawlers and no-JS visitors
 * get plain `rel="prev"` / `rel="next"` page links. Dims while a filter change streams in.
 */
export function ResultsGrid({ initial, now }: { initial: ProductPage; now: number }) {
    const t = useTranslations("bazaar.catalog");
    const tc = useTranslations("bazaar.common");
    const locale = useLocale();
    const { pathname, params, fixed, pending, defaultSort, cardStyle } = useListing();
    const query = useMemo(
        () => listingQuery(params, fixed, defaultSort ? { sort: defaultSort } : {}),
        [params, fixed, defaultSort],
    );
    const { products, total, hasNextPage, fetchNextPage, isFetchingNextPage, isError } = useInfiniteProducts(query, initial);
    const sentinel = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const node = sentinel.current;
        if (!node || !hasNextPage || isError) return;
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
            },
            { rootMargin: `0px 0px ${PREFETCH_MARGIN} 0px` },
        );
        observer.observe(node);
        return () => observer.disconnect();
    }, [fetchNextPage, hasNextPage, isError, isFetchingNextPage, products.length]);

    const firstPage = initial.meta.page;
    const lastLoaded = firstPage + Math.max(0, Math.ceil(products.length / Math.max(1, initial.meta.limit)) - 1);

    return (
        <section
            id={RESULTS_ANCHOR}
            aria-label={t("resultsRegion")}
            aria-busy={pending || isFetchingNextPage || undefined}
            className="relative scroll-mt-[calc(var(--sticky-top)+3.5rem)] lg:scroll-mt-(--sticky-top)"
        >
            <h2 className="sr-only">{t("resultsRegion")}</h2>
            {firstPage > 1 ? (
                <div className="flex justify-center py-3">
                    <ShopLink
                        href={catalogHref(pathname, params, { page: firstPage === 2 ? null : String(firstPage - 1) })}
                        rel="prev"
                        className="text-body-sm font-bold text-accent-ink hover:underline"
                    >
                        {t("earlierResults")}
                    </ShopLink>
                </div>
            ) : null}
            <div className="overflow-hidden">
                <ul
                    className={cn(
                        GRID_STYLE_CLASSES[cardStyle],
                        "transition-opacity duration-200",
                        pending && "pointer-events-none opacity-50",
                    )}
                >
                    {products.map((product, index) => (
                        <li key={product.id} className="bg-surface">
                            <ResultCard product={product} style={cardStyle} now={now} priority={index < EAGER} />
                        </li>
                    ))}
                    {isFetchingNextPage
                        ? Array.from({ length: 4 }, (_, i) => (
                              <li key={`skeleton-${i}`}>
                                  <GridCardSkeleton />
                              </li>
                          ))
                        : null}
                </ul>
            </div>
            {pending ? (
                <div className="pointer-events-none absolute inset-x-0 top-24 flex justify-center">
                    <output className="inline-flex items-center gap-2 rounded-pill bg-toast px-4 py-2 text-body-sm font-medium text-toast-foreground shadow-float">
                        <Spinner className="size-4" />
                        {t("updating")}
                    </output>
                </div>
            ) : null}
            <div ref={sentinel} aria-hidden="true" />
            <div className="flex min-h-16 items-center justify-center py-4 text-body-sm text-muted-foreground" aria-live="polite">
                {isError ? (
                    <span className="flex flex-col items-center gap-2">
                        {t("loadError")}
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void fetchNextPage()}
                            iconStart={<RotateCw aria-hidden="true" className="size-4" />}
                        >
                            {tc("retry")}
                        </Button>
                    </span>
                ) : isFetchingNextPage ? (
                    <span className="sr-only">{t("loadingMore")}</span>
                ) : !hasNextPage && products.length > 0 ? (
                    <span>{t("endOfResults", { formatted: formatNumber(total, locale) })}</span>
                ) : null}
            </div>
            {hasNextPage ? (
                <ShopLink
                    href={catalogHref(pathname, params, { page: String(lastLoaded + 1) })}
                    rel="next"
                    className="sr-only focus:not-sr-only focus:mx-auto focus:block focus:w-fit focus:rounded-control focus:px-3 focus:py-2"
                >
                    {t("nextPage")}
                </ShopLink>
            ) : null}
        </section>
    );
}
