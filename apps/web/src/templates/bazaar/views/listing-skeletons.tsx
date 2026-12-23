import { getTranslations } from "next-intl/server";

import type { CatalogParams } from "#/lib/catalog-query";
import { getDeals, type ProductListQuery, type StorefrontCollection } from "#/lib/data";

import { FILTERS_BELOW_DEALS, FILTERS_BELOW_INTRO, LISTING_PAGE, PAGE_TITLE } from "../catalog/frame";
import { loadListingChrome, loadListingFacts } from "../catalog/listing-chrome";
import { ListingSkeleton } from "../catalog/listing-skeleton";
import { cn } from "../lib/cn";
import { getBazaarShell } from "../shell/load-shell";
import { SkeletonText } from "../ui/feedback";
import { Container } from "../ui/layout";

import { CollectionIntro, DealsBanner, DealsTabs, dealsFixed } from "./listing";
import { RelatedChips } from "./search";

/**
 * The listing pages while they load. Each is drawn from what the shop's cached data already says
 * (title, breadcrumbs, filters, deals tabs, the collection's own words), so only the product cards
 * are placeholders. They stand in for the page without filters: the cached shell they are part of is
 * the same for every query string.
 */

export async function ProductsSkeleton() {
    const [t, chrome] = await Promise.all([getTranslations("bazaar.catalog"), loadListingChrome()]);
    const facts = await loadListingFacts((chrome.defaultSort ? { sort: chrome.defaultSort } : {}) as ProductListQuery);
    const { tree } = await getBazaarShell();
    return (
        <ListingSkeleton
            {...chrome}
            {...facts}
            crumbs={[{ label: t("title") }]}
            title={t("title")}
            empty={{ categories: tree }}
        />
    );
}

export async function DealsSkeleton() {
    const [t, chrome, deals, { tree }] = await Promise.all([
        getTranslations("bazaar.catalog"),
        loadListingChrome(),
        getDeals(null, 1),
        getBazaarShell(),
    ]);
    const facts = await loadListingFacts(deals.source === "automatic" ? { on_sale: true } : { deal: "live" });
    return (
        <ListingSkeleton
            {...chrome}
            {...facts}
            defaultSort={null}
            crumbs={[{ label: t("dealsTitle") }]}
            title={t("dealsTitle")}
            fixed={dealsFixed(deals.source)}
            banner={facts.total === 0 ? null : <DealsBanner source={deals.source} endsAt={deals.ends_at} />}
            above={<DealsTabs deals={deals} params={{}} />}
            className={deals.categories.length > 1 ? FILTERS_BELOW_DEALS : undefined}
            empty={{ title: t("dealsEmptyTitle"), body: t("dealsEmptyBody"), categories: tree }}
        />
    );
}

export async function CollectionSkeleton({ collection }: { collection: StorefrontCollection }) {
    const [t, chrome, { tree }, facts] = await Promise.all([
        getTranslations("bazaar.catalog"),
        loadListingChrome(),
        getBazaarShell(),
        loadListingFacts({ collection: collection.slug }),
    ]);
    return (
        <ListingSkeleton
            {...chrome}
            {...facts}
            defaultSort={null}
            crumbs={[{ label: collection.title }]}
            title={collection.title}
            fixed={{ collection: collection.slug }}
            above={<CollectionIntro collection={collection} />}
            className={collection.description || collection.image_url ? FILTERS_BELOW_INTRO : undefined}
            empty={{ title: t("collectionEmptyTitle"), body: t("collectionEmptyBody"), categories: tree }}
        />
    );
}

/**
 * `/search` before the page has read the URL: it may be results, no results or the starting point, so
 * nothing is promised. It lasts as long as one answer from the server.
 */
export async function SearchOpening() {
    const t = await getTranslations("bazaar.common");
    return (
        <Container className={LISTING_PAGE}>
            <output aria-busy="true" className="sr-only">
                {t("loading")}
            </output>
            <SkeletonText className={cn(PAGE_TITLE, "appear-late")} widths={["w-48"]} />
        </Container>
    );
}

/** A search whose results are on the way: its real title and the matching categories and brands at once. */
export async function SearchSkeleton({ params }: { params: CatalogParams }) {
    const [t, chrome, { tree }] = await Promise.all([getTranslations("bazaar.catalog"), loadListingChrome(), getBazaarShell()]);
    const q = params.q ?? "";
    return (
        <ListingSkeleton
            {...chrome}
            defaultSort={null}
            crumbs={null}
            title={t("searchTitle", { q })}
            params={params}
            above={<RelatedChips q={q} tree={tree} brands={chrome.brands} />}
            late
        />
    );
}
