import { Flame, SearchX } from "lucide-react";
import { useTranslations } from "next-intl";

import type { CardProduct } from "#/lib/client/card-product";
import { routes } from "#/lib/routes";

import type { CategoryNode } from "../lib/category-tree";
import { ProductRail } from "../product/product-rail";
import { RecentlyViewedRail } from "../product/recently-viewed-rail";
import { ButtonLink } from "../ui/button";
import { ChipLink } from "../ui/chip";
import { EmptyState } from "../ui/feedback";

/**
 * The empty listing, never a dead end (`docs/recommendations-reference.md`, W14): what happened ("no results
 * for «q»" / "nothing matches these filters"), a way out (clear filters, browse everything), search tips
 * for a query, the shop's most searched terms (aggregate: 5+ searches in 30 days that found results),
 * category chips to jump to, the shopper's own recently viewed products (this browser's list or the
 * account's) and a best-sellers rail.
 */
export function NoResults({
    query,
    clearHref,
    categories,
    popular,
    title,
    body: bodyOverride,
    searchTerms = [],
}: {
    /** The search query, when the empty listing is a search. */
    query?: string;
    /** The same listing without its filters, when filters caused the empty result. */
    clearHref?: string;
    categories: CategoryNode[];
    popular: CardProduct[];
    /** Overrides the heading (e.g. the deals page's "no offers right now"). */
    title?: string;
    /** Overrides the explanation line. */
    body?: string;
    /** The shop's most searched terms (an empty search only). */
    searchTerms?: string[];
}) {
    const t = useTranslations("bazaar.catalog");
    const tc = useTranslations("bazaar.home");
    const tips = query && !clearHref;
    let body = t("noResultsBody");
    if (clearHref) body = t("noResultsFiltersBody");
    else if (query) body = t("tipsTitle");
    if (bodyOverride) body = bodyOverride;
    return (
        <div className="flex flex-col gap-6">
            <div className="rounded-banner border border-divider bg-surface px-4">
                <EmptyState
                    icon={SearchX}
                    title={title ?? (query ? t("noResultsFor", { q: query }) : t("noResults"))}
                    body={body}
                    action={
                        <>
                            {clearHref ? <ButtonLink href={clearHref}>{t("removeFilters")}</ButtonLink> : null}
                            <ButtonLink href={routes.products.generate()} variant={clearHref ? "outline" : "primary"}>
                                {t("browseAll")}
                            </ButtonLink>
                        </>
                    }
                    className="pb-6"
                />
                {tips ? (
                    <ul className="mx-auto -mt-2 mb-6 flex max-w-sm list-disc flex-col gap-1 ps-5 text-body-sm text-muted-foreground">
                        <li>{t("tips.spelling")}</li>
                        <li>{t("tips.general")}</li>
                        <li>{t("tips.fewer")}</li>
                    </ul>
                ) : null}
                {tips && searchTerms.length > 0 ? (
                    <nav
                        aria-label={t("popularSearches")}
                        className="mx-auto mb-6 flex max-w-2xl flex-col items-center gap-3 border-t border-divider pt-5"
                    >
                        <h2 className="text-body-sm font-bold text-muted-foreground">{t("popularSearches")}</h2>
                        <div className="flex flex-wrap justify-center gap-2">
                            {searchTerms.slice(0, 8).map((term) => (
                                <ChipLink key={term} href={routes.search.generate(undefined, { q: term })}>
                                    <bdi>{term}</bdi>
                                </ChipLink>
                            ))}
                        </div>
                    </nav>
                ) : null}
                {categories.length > 0 ? (
                    <nav
                        aria-label={t("tryCategories")}
                        className="mx-auto mb-8 flex max-w-2xl flex-col items-center gap-3 border-t border-divider pt-5"
                    >
                        <h2 className="text-body-sm font-bold text-muted-foreground">{t("tryCategories")}</h2>
                        <div className="flex flex-wrap justify-center gap-2">
                            {categories.slice(0, 8).map((node) => (
                                <ChipLink key={node.id} href={node.href}>
                                    {node.name}
                                </ChipLink>
                            ))}
                        </div>
                    </nav>
                ) : null}
            </div>
            {/* The browser's recently viewed list loads after hydration: below the painted rail, never above it. */}
            <ProductRail
                title={t("popularNow")}
                icon={Flame}
                products={popular}
                href={routes.products.generate(undefined, { sort: "popularity" })}
            />
            <RecentlyViewedRail initial={undefined} title={tc("recent")} />
        </div>
    );
}
