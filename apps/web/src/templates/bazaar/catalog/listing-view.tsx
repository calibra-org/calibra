import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { type CatalogParams, type CatalogSort, catalogHref } from "#/lib/catalog-query";
import { formatNumber } from "#/lib/format";
import type { ListingModel } from "#/lib/page-models/catalog";
import { cn } from "#/templates/bazaar/lib/cn";

import type { CategoryNode } from "../lib/category-tree";
import { activeFilterCount, draftChanges, type Facets, type FixedParams } from "../lib/filter-model";
import { Breadcrumbs, type Crumb, Container } from "../ui/layout";

import { ActiveFilters } from "./active-filters";
import { ChipBar } from "./chip-bar";
import type { CardStyle } from "./design-settings";
import { FilterSidebar } from "./filter-panel";
import { ListingProvider } from "./listing-context";
import { NoResults } from "./no-results";
import { ResultsGrid } from "./results-grid";
import { SortBar } from "./sort-control";

/** Which listing this is (copy and empty-state behaviour differ slightly). */
export type ListingContextKind = "all" | "search" | "category" | "deals";

/**
 * The one listing for `/products`, `/search`, a leaf (or filtered) `/category/[slug]` and `/deals`.
 *
 * - **Phones:** title + count, the sticky chip bar (sort, filters, quick toggles, facet chips), the
 *   2-column hairline grid with infinite scroll; filters in a full-screen sheet, sort in a bottom sheet.
 * - **Desktop:** breadcrumbs, a sticky filter sidebar at the start, and the results column: the sort
 *   row with the count, the applied-filter chips, a 3–4 column hairline grid.
 *
 * The URL is the state (shareable, back/forward-safe); the server renders the first page and the
 * client continues it. An empty result renders {@link NoResults} with the filters still at hand.
 */
export function ListingView({
    kind,
    pathname,
    params,
    fixed = {},
    model,
    title,
    crumbs,
    banner,
    above,
    noResultsCategories,
    emptyCopy,
    defaultSort = null,
    cardStyle = "standard",
    shortcuts,
}: {
    kind: ListingContextKind;
    /** Locale-less page path the controls build URLs on. */
    pathname: string;
    params: CatalogParams;
    fixed?: FixedParams;
    model: ListingModel;
    title: ReactNode;
    /** Breadcrumb trail after "home" (desktop and phones alike; it scrolls sideways on phones). */
    crumbs?: Crumb[];
    /** A full-width block above the title (the deals band). */
    banner?: ReactNode;
    /** Content between the title and the chip bar (sub-category chips, related categories/brands). */
    above?: ReactNode;
    /** Categories the empty state suggests. */
    noResultsCategories: CategoryNode[];
    /** Copy for an empty listing without filters (the deals page). */
    emptyCopy?: { title: string; body: string };
    /** The merchant's default sort (Composer `default_sort`), used when the URL carries no `sort`. */
    defaultSort?: CatalogSort | null;
    /** How the result cards render (Composer `card_style`). */
    cardStyle?: CardStyle;
    /** The shopper's personal shortcuts (W19): one island for the phone chip bar, one for the desktop sort row. */
    shortcuts?: { mobile: ReactNode; desktop: ReactNode };
}) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const facets: Facets = { brands: model.brands, attributes: model.attributes, price: model.price };
    const total = model.page.meta.total;
    const filtered = activeFilterCount(params, fixed) > 0;
    /** Nothing to narrow: an empty, unfiltered listing shows only its empty state. */
    const controls = total > 0 || filtered;
    return (
        <ListingProvider
            pathname={pathname}
            params={params}
            fixed={fixed}
            facets={facets}
            total={total}
            currency={model.money.symbol}
            defaultSort={defaultSort}
            cardStyle={cardStyle}
        >
            <Container className="flex flex-col gap-3 py-3 lg:gap-4 lg:py-5">
                {crumbs ? <Breadcrumbs items={crumbs} /> : null}
                <header className="flex flex-col gap-1">
                    <h1 className="text-title font-black text-foreground lg:text-headline">{title}</h1>
                    {total > 0 ? (
                        <p className="text-body-sm text-muted-foreground tabular-nums lg:hidden">
                            {t("results", { count: total, formatted: formatNumber(total, locale) })}
                        </p>
                    ) : null}
                </header>
                {banner}
                {above}
                {controls ? <ChipBar trailing={shortcuts?.mobile} /> : null}
                <div
                    className={cn(
                        controls &&
                            "lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start lg:gap-6 xl:grid-cols-[18rem_minmax(0,1fr)]",
                    )}
                >
                    {controls ? (
                        <div className="hidden lg:block lg:self-stretch">
                            <FilterSidebar />
                        </div>
                    ) : null}
                    <div className="flex min-w-0 flex-col gap-3">
                        {controls ? <SortBar className="hidden lg:flex" trailing={shortcuts?.desktop} /> : null}
                        <ActiveFilters className={cn(!filtered && "hidden")} />
                        {total === 0 ? (
                            <NoResults
                                query={kind === "search" ? params.q : undefined}
                                clearHref={filtered ? catalogHref(pathname, params, draftChanges({}, fixed)) : undefined}
                                categories={noResultsCategories}
                                popular={model.fallback}
                                searchTerms={model.searchTerms}
                                title={filtered ? undefined : emptyCopy?.title}
                                body={filtered ? undefined : emptyCopy?.body}
                            />
                        ) : (
                            <ResultsGrid key={model.page.meta.page} initial={model.page} />
                        )}
                    </div>
                </div>
            </Container>
        </ListingProvider>
    );
}
