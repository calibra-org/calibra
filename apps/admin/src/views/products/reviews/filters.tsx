"use client";

import { BadgeCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { RatingStars } from "#/components/rating-stars";
import type { FacetedFilterDef, ToggleFilterDef } from "#/components/ui/data-grid";
import { useReviewFacets } from "#/lib/reviews/queries";

/**
 * Builds the toolbar's facet array. Ratings are pulled from the enum so the popover always
 * renders; products come from the product lookup query (used by columns too). Verified-purchase
 * is exposed as a toggle so it sits beside the search input in the toolbar.
 */
export function useReviewFiltersConfig(): {
    facets: FacetedFilterDef[];
    toggles: ToggleFilterDef[];
    isPending: boolean;
} {
    const t = useTranslations("Reviews.list.filters");
    const { ratings, products, isPending } = useReviewFacets();

    const facets = useMemo<FacetedFilterDef[]>(
        () => [
            {
                paramKey: "rating",
                label: t("rating"),
                multiple: true,
                options: ratings.map((row) => ({
                    value: row.value,
                    label: <RatingStars value={Number(row.value)} />,
                })),
            },
            {
                paramKey: "product",
                label: t("product"),
                multiple: true,
                options: products.map((row) => ({ value: row.value, label: row.label })),
            },
        ],
        [products, ratings, t],
    );

    const toggles = useMemo<ToggleFilterDef[]>(
        () => [
            {
                paramKey: "verified",
                label: t("verified"),
                icon: <BadgeCheck className="size-3.5 text-success" aria-hidden="true" />,
            },
        ],
        [t],
    );

    return { facets, toggles, isPending };
}
