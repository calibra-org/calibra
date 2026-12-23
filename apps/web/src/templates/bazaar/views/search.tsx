import { Flame, Search, Tags, TrendingUp } from "lucide-react";
import { useTranslations } from "next-intl";

import type { CatalogParams } from "#/lib/catalog-query";
import type { CardProduct } from "#/lib/client/card-product";
import type { ListingModel } from "#/lib/page-models/catalog";
import { routes } from "#/lib/routes";

import type { CardStyle } from "../catalog/design-settings";
import { CHIP_LINE } from "../catalog/frame";
import { ListingView } from "../catalog/listing-view";
import { RecentSearches } from "../catalog/recent-searches";
import { type CategoryNode, matchCategories } from "../lib/category-tree";
import { matchBrands } from "../lib/filter-model";
import { ProductCard } from "../product/product-card";
import { CategoryIcon } from "../ui/category-icon";
import { ChipLink } from "../ui/chip";
import { EmptyState } from "../ui/feedback";
import { Container, SectionHeader } from "../ui/layout";

/** How many related categories / brands a search suggests above its results. */
const RELATED_LIMIT = 6;

/** The categories and brands whose names match a search, as shortcut chips above its results. */
export function RelatedChips({ q, tree, brands: all }: { q: string; tree: CategoryNode[]; brands: ListingModel["brands"] }) {
    const t = useTranslations("bazaar.catalog");
    const categories = matchCategories(tree, q, RELATED_LIMIT);
    const brands = matchBrands(all, q, RELATED_LIMIT);
    if (categories.length === 0 && brands.length === 0) return null;
    return (
        <nav aria-label={t("relatedCategories")} className={CHIP_LINE}>
            {categories.map((node) => (
                <ChipLink
                    key={`c-${node.id}`}
                    href={node.href}
                    iconStart={<CategoryIcon node={node} className="size-3.5 text-muted-foreground" />}
                >
                    {node.name}
                </ChipLink>
            ))}
            {brands.map((brand) => (
                <ChipLink
                    key={`b-${brand.value}`}
                    href={routes.products.generate(undefined, { brand: brand.value })}
                    iconStart={<Tags aria-hidden="true" className="size-3.5 text-muted-foreground" />}
                >
                    <bdi>{brand.label}</bdi>
                </ChipLink>
            ))}
        </nav>
    );
}

/**
 * `/search?q=…`: the listing filtered by the query, with the categories and brands whose names
 * match it as shortcut chips above the results ("did you mean the category?"). No results →
 * tips, category chips and best sellers.
 */
export function SearchResultsView({
    params,
    model,
    tree,
    cardStyle,
}: {
    params: CatalogParams;
    model: ListingModel;
    tree: CategoryNode[];
    /** The listing page's card style (Composer). */
    cardStyle?: CardStyle;
}) {
    const t = useTranslations("bazaar.catalog");
    const q = params.q ?? "";
    return (
        <ListingView
            kind="search"
            pathname={routes.search.generate()}
            params={params}
            model={model}
            title={t("searchTitle", { q })}
            above={<RelatedChips q={q} tree={tree} brands={model.brands} />}
            noResultsCategories={tree}
            cardStyle={cardStyle}
        />
    );
}

/**
 * `/search` with no query (the bottom nav's search, a cleared box): recent searches, the shop's
 * top categories and a best-sellers grid, so the page is a starting point rather than a blank.
 */
export function SearchLandingView({ tree, popular }: { tree: CategoryNode[]; popular: CardProduct[] }) {
    const t = useTranslations("bazaar.catalog");
    const ts = useTranslations("bazaar.shell");
    return (
        <Container className="flex flex-col gap-6 py-4 lg:gap-8 lg:py-6">
            <EmptyState icon={Search} title={t("searchLandingTitle")} body={t("searchLandingBody")} compact />
            <RecentSearches />
            {tree.length > 0 ? (
                <section aria-labelledby="popular-categories" className="flex flex-col gap-2">
                    <h2 id="popular-categories" className="flex items-center gap-2 text-body font-bold text-foreground">
                        <TrendingUp aria-hidden="true" className="size-4 text-muted-foreground" />
                        {ts("popularCategories")}
                    </h2>
                    <div className="flex flex-wrap gap-2">
                        {tree.slice(0, 12).map((node) => (
                            <ChipLink key={node.id} href={node.href}>
                                {node.name}
                            </ChipLink>
                        ))}
                    </div>
                </section>
            ) : null}
            {popular.length > 0 ? (
                <section aria-label={t("popularNow")} className="flex flex-col gap-3">
                    <SectionHeader
                        title={t("popularNow")}
                        icon={Flame}
                        href={routes.products.generate(undefined, { sort: "popularity" })}
                    />
                    <div className="overflow-hidden rounded-banner border border-divider">
                        <ul className="-me-px -mb-px grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 [&>*]:border-e [&>*]:border-b [&>*]:border-divider">
                            {popular.map((product, index) => (
                                <li key={product.id}>
                                    <ProductCard product={product} variant="grid" priority={index < 2} className="h-full" />
                                </li>
                            ))}
                        </ul>
                    </div>
                </section>
            ) : null}
        </Container>
    );
}
