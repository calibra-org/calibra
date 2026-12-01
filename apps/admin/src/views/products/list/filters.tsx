"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import type { FacetedFilterDef, ToggleFilterDef } from "#/components/ui/data-grid";
import { useProductFacets } from "#/lib/products/queries";
import type { ProductType, StockStatus } from "#/lib/types";

const PRODUCT_TYPES: ProductType[] = ["simple", "variable", "grouped", "external"];
const STOCK_STATUSES: StockStatus[] = ["instock", "outofstock", "onbackorder"];
const CATALOG_VISIBILITIES = ["visible", "catalog", "search", "hidden"] as const;

/**
 * Builds the toolbar's faceted + toggle filter arrays. Categories / brands / tags come from
 * the global facets query; the remaining facets are static enums. `stockCounts` is the list
 * endpoint's `stock_status` facet block: every product sits in exactly one availability bucket
 * (derived by the API from its inventory rows), so the three counts add up to the product total.
 */
export function useProductFilters(stockCounts?: Record<string, number>): {
    facets: FacetedFilterDef[];
    toggles: ToggleFilterDef[];
    isLoading: boolean;
} {
    const t = useTranslations("Products.list.filters");
    const productTypeT = useTranslations("Products.list.type");
    const stockT = useTranslations("StockStatus");
    const visibilityT = useTranslations("Products.list.filters.visibilityOption");
    const _locale = useLocale() as Locale;
    const { data, isPending } = useProductFacets();

    const facets = useMemo<FacetedFilterDef[]>(
        () => [
            {
                paramKey: "type",
                label: t("type"),
                multiple: true,
                options: PRODUCT_TYPES.map((value) => ({ value, label: productTypeT(value) })),
            },
            {
                paramKey: "stock_status",
                label: t("stock"),
                multiple: true,
                options: STOCK_STATUSES.map((value) => ({ value, label: stockT(value), count: stockCounts?.[value] })),
            },
            {
                paramKey: "visibility",
                label: t("visibility"),
                multiple: true,
                options: CATALOG_VISIBILITIES.map((value) => ({ value, label: visibilityT(value) })),
            },
            {
                paramKey: "category",
                label: t("category"),
                multiple: true,
                options: data?.categories.map((row) => ({ value: row.value, label: row.label, count: row.count })) ?? [],
            },
            {
                paramKey: "brand",
                label: t("brand"),
                multiple: true,
                options: data?.brands.map((row) => ({ value: row.value, label: row.label, count: row.count })) ?? [],
            },
            {
                paramKey: "tag",
                label: t("tag"),
                multiple: true,
                options: data?.tags.map((row) => ({ value: row.value, label: row.label, count: row.count })) ?? [],
            },
        ],
        [data, productTypeT, stockT, stockCounts, visibilityT, t],
    );

    /**
     * Toggles carry no rail icons: the facets above them have none, and a rail where only the last
     * four rows have glyphs reads as ragged.
     */
    const toggles = useMemo<ToggleFilterDef[]>(
        () => [
            {
                paramKey: "fav",
                label: t("favorites"),
            },
            {
                paramKey: "onSale",
                label: t("onSale"),
            },
            {
                paramKey: "featured",
                label: t("featured"),
            },
            {
                paramKey: "hasImage",
                label: t("hasImage"),
            },
            {
                /** Tracked stock above zero and at or under its threshold (else the shop default). */
                paramKey: "lowStock",
                label: t("lowStock"),
            },
        ],
        [t],
    );

    return { facets, toggles, isLoading: isPending };
}
