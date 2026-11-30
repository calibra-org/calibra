import { BadgePercent } from "lucide-react";
import { useTranslations } from "next-intl";

import type { CatalogParams } from "#/lib/catalog-query";
import { soonestSaleEnd } from "#/lib/client/countdown";
import type { ListingModel } from "#/lib/page-models/catalog";

import { ListingView } from "../catalog/listing-view";
import type { CategoryNode } from "../lib/category-tree";
import { TOGGLE_ON } from "../lib/filter-model";
import { Countdown } from "../ui/countdown";

/** The deals page pins `on_sale` (it is the page, not a removable filter). */
export const DEALS_FIXED = { on_sale: TOGGLE_ON } as const;

/** `/products`: every product, filterable and sortable. A brand-only URL (from search) is titled with the brand. */
export function ProductsView({ params, model, tree }: { params: CatalogParams; model: ListingModel; tree: CategoryNode[] }) {
    const t = useTranslations("bazaar.catalog");
    const brand = params.brand ? model.brands.find((b) => b.value === params.brand)?.label : undefined;
    return (
        <ListingView
            kind="all"
            pathname="/products"
            params={params}
            model={model}
            title={brand ?? t("title")}
            crumbs={[{ label: t("title") }]}
            noResultsCategories={tree}
        />
    );
}

/**
 * `/deals`: the on-sale listing under an accent band with the countdown to the soonest ending
 * offer on the page. With nothing on sale it says so and suggests best sellers instead.
 */
export function DealsView({ params, model, tree }: { params: CatalogParams; model: ListingModel; tree: CategoryNode[] }) {
    const t = useTranslations("bazaar.catalog");
    const endsAt = soonestSaleEnd(model.page.data, model.now);
    return (
        <ListingView
            kind="deals"
            pathname="/deals"
            params={params}
            fixed={DEALS_FIXED}
            model={model}
            title={t("dealsTitle")}
            crumbs={[{ label: t("dealsTitle") }]}
            noResultsCategories={tree}
            emptyCopy={{ title: t("dealsEmptyTitle"), body: t("dealsEmptyBody") }}
            banner={
                model.page.meta.total > 0 ? (
                    <div className="-mx-4 flex items-center gap-3 bg-linear-to-l from-deal to-deal-strong px-4 py-3 text-deal-foreground lg:mx-0 lg:rounded-banner lg:px-6 lg:py-4 rtl:bg-linear-to-r">
                        <BadgePercent
                            aria-hidden="true"
                            strokeWidth={1.6}
                            className="size-8 shrink-0 fill-deal-foreground/20 lg:size-10"
                        />
                        <p className="min-w-0 flex-1 text-body-sm font-medium lg:text-body">{t("dealsSubtitle")}</p>
                        {endsAt ? (
                            <div className="flex shrink-0 flex-col items-end gap-1">
                                <span className="text-caption opacity-85">{t("dealsEndsIn")}</span>
                                <Countdown endsAt={endsAt} serverNow={model.now} tone="onDeal" size="sm" />
                            </div>
                        ) : null}
                    </div>
                ) : null
            }
        />
    );
}
