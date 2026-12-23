import { BadgePercent } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { type CatalogParams, type CatalogSort, catalogHref } from "#/lib/catalog-query";
import { soonestSaleEnd } from "#/lib/client/countdown";
import type { StorefrontCollection, StorefrontDeals } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import type { ListingModel } from "#/lib/page-models/catalog";
import { routes } from "#/lib/routes";

import type { CardStyle } from "../catalog/design-settings";
import { FILTERS_BELOW_DEALS, FILTERS_BELOW_INTRO } from "../catalog/frame";
import { ListingView } from "../catalog/listing-view";
import type { CategoryNode } from "../lib/category-tree";
import { type FixedParams, TOGGLE_ON } from "../lib/filter-model";
import { ProductImage } from "../product/product-image";
import { Countdown } from "../ui/countdown";
import { type LinkTab, LinkTabs } from "../ui/link-tabs";

/**
 * What the deals page pins (it is the page, not a removable filter): curated live deals when the
 * shop has any (`deal=live`, in the shop's order), else the automatic on-sale fallback. With the
 * fallback switched off and nothing curated it pins `deal=live` too and renders its empty state.
 */
export function dealsFixed(source: StorefrontDeals["source"]): FixedParams {
    return source === "automatic" ? { on_sale: TOGGLE_ON } : { deal: "live" };
}

/** `/products`: every product, filterable and sortable. A brand-only URL (from search) is titled with the brand. */
export function ProductsView({
    params,
    model,
    tree,
    defaultSort,
    cardStyle,
}: {
    params: CatalogParams;
    model: ListingModel;
    tree: CategoryNode[];
    /** The listing page's default sort (Composer), used when the URL carries none. */
    defaultSort?: CatalogSort | null;
    /** The listing page's card style (Composer). */
    cardStyle?: CardStyle;
}) {
    const t = useTranslations("bazaar.catalog");
    const brand = params.brand ? model.brands.find((b) => b.value === params.brand)?.label : undefined;
    return (
        <ListingView
            kind="all"
            pathname={routes.products.generate()}
            params={params}
            model={model}
            title={brand ?? t("title")}
            crumbs={[{ label: t("title") }]}
            noResultsCategories={tree}
            defaultSort={defaultSort}
            cardStyle={cardStyle}
        />
    );
}

/** The deals page's accent band: what the page is, and the countdown to the soonest-ending offer. */
export function DealsBanner({ source, endsAt }: { source: StorefrontDeals["source"]; endsAt: string | null }) {
    const t = useTranslations("bazaar.catalog");
    return (
        <div className="-mx-4 flex items-center gap-3 bg-linear-to-l from-deal to-deal-strong px-4 py-3 text-deal-foreground lg:mx-0 lg:rounded-banner lg:px-6 lg:py-4 rtl:bg-linear-to-r">
            <BadgePercent aria-hidden="true" strokeWidth={1.6} className="size-8 shrink-0 fill-deal-foreground/20 lg:size-10" />
            <p className="min-w-0 flex-1 text-body-sm font-medium lg:text-body">
                {source === "curated" ? t("dealsCurated") : t("dealsSubtitle")}
            </p>
            {endsAt ? (
                <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-caption opacity-85">{t("dealsEndsIn")}</span>
                    <Countdown endsAt={endsAt} tone="onDeal" size="sm" />
                </div>
            ) : null}
        </div>
    );
}

/** The category tabs of the deals page (root categories holding deals); nothing with fewer than two. */
export function DealsTabs({ deals, params }: { deals: Pick<StorefrontDeals, "categories" | "total">; params: CatalogParams }) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    if (deals.categories.length < 2) return null;
    const tabs: LinkTab[] = [
        {
            value: "",
            label: t("dealsAll"),
            href: catalogHref(routes.deals.generate(), params, { category: null }),
            count: deals.total,
        },
        ...deals.categories.map((category) => ({
            value: String(category.id),
            label: (
                <span className="flex items-center gap-1.5">
                    <bdi>{category.name}</bdi>
                    {category.max_discount > 0 ? (
                        <span className="text-caption font-medium text-deal-ink">
                            {t("dealsUpTo", { percent: formatNumber(category.max_discount, locale) })}
                        </span>
                    ) : null}
                </span>
            ),
            href: catalogHref(routes.deals.generate(), params, { category: String(category.id) }),
            count: category.count,
        })),
    ];
    return <LinkTabs tabs={tabs} active={params.category ?? ""} label={t("dealsTabs")} />;
}

/**
 * `/deals`: the curated deals (or the on-sale fallback) under an accent band with the countdown to
 * the soonest-ending offer, plus category tabs (root categories holding deals, with their best
 * discount). With nothing on offer it says so and suggests best sellers instead.
 */
export function DealsView({
    params,
    model,
    tree,
    deals,
    cardStyle,
}: {
    params: CatalogParams;
    model: ListingModel;
    tree: CategoryNode[];
    deals: StorefrontDeals;
    /** The listing page's card style (Composer). */
    cardStyle?: CardStyle;
}) {
    const t = useTranslations("bazaar.catalog");
    const endsAt = deals.ends_at ?? soonestSaleEnd(model.page.data);
    const fixed = dealsFixed(deals.source);
    return (
        <ListingView
            kind="deals"
            pathname={routes.deals.generate()}
            params={params}
            fixed={fixed}
            model={model}
            title={t("dealsTitle")}
            crumbs={[{ label: t("dealsTitle") }]}
            noResultsCategories={tree}
            emptyCopy={{ title: t("dealsEmptyTitle"), body: t("dealsEmptyBody") }}
            cardStyle={cardStyle}
            above={<DealsTabs deals={deals} params={params} />}
            className={deals.categories.length > 1 ? FILTERS_BELOW_DEALS : undefined}
            banner={model.page.meta.total > 0 ? <DealsBanner source={deals.source} endsAt={endsAt} /> : null}
        />
    );
}

/** A collection's picture and description; nothing when it has neither. */
export function CollectionIntro({ collection }: { collection: StorefrontCollection }) {
    if (!collection.description && !collection.image_url) return null;
    return (
        <div className="flex items-center gap-3 rounded-card bg-muted p-3 lg:gap-4 lg:p-4">
            {collection.image_url ? (
                <div className="relative size-16 shrink-0 overflow-hidden rounded-tile bg-surface lg:size-20">
                    <ProductImage src={collection.image_url} alt="" sizes="80px" />
                </div>
            ) : null}
            {collection.description ? (
                <p className="min-w-0 text-body-sm leading-6 text-muted-foreground lg:text-body">{collection.description}</p>
            ) : null}
        </div>
    );
}

/**
 * `/collections/<slug>`: a public collection as a listing (its products in the collection's own
 * order until the shopper sorts), with the collection's title, description and image on top. Any
 * banner or link can point here.
 */
export function CollectionView({
    params,
    model,
    tree,
    collection,
    cardStyle,
}: {
    params: CatalogParams;
    model: ListingModel;
    tree: CategoryNode[];
    collection: StorefrontCollection;
    /** The listing page's card style (Composer). */
    cardStyle?: CardStyle;
}) {
    const t = useTranslations("bazaar.catalog");
    const pathname = routes.collection.generate({ slug: collection.slug });
    return (
        <ListingView
            kind="all"
            pathname={pathname}
            params={params}
            fixed={{ collection: collection.slug }}
            model={model}
            title={collection.title}
            crumbs={[{ label: collection.title }]}
            noResultsCategories={tree}
            emptyCopy={{ title: t("collectionEmptyTitle"), body: t("collectionEmptyBody") }}
            cardStyle={cardStyle}
            above={<CollectionIntro collection={collection} />}
            className={collection.description || collection.image_url ? FILTERS_BELOW_INTRO : undefined}
        />
    );
}
