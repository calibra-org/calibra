"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import type { FacetedFilterDef, ToggleFilterDef } from "#/components/ui/data-grid";
import { useProductFacets } from "#/lib/products/queries";
import type { ProductType, StockStatus } from "#/lib/types";

const PRODUCT_TYPES: ProductType[] = ["simple", "variable", "grouped", "external"];
const STOCK_STATUSES: StockStatus[] = ["instock", "outofstock", "onbackorder"];
const STOCK_LEVELS = ["instock", "low", "outofstock"] as const;
const CATALOG_VISIBILITIES = ["visible", "catalog", "search", "hidden"] as const;

/**
 * Builds the toolbar's faceted + toggle filter arrays. Categories / brands / tags come from
 * the global facets query; the remaining facets are static enums.
 */
export function useProductFilters(): { facets: FacetedFilterDef[]; toggles: ToggleFilterDef[]; isLoading: boolean } {
    const t = useTranslations("Products.list.filters");
    const productTypeT = useTranslations("Products.list.type");
    const stockT = useTranslations("StockStatus");
    const stockLevelT = useTranslations("Products.list.filters.stockLevel");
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
                options: STOCK_STATUSES.map((value) => ({ value, label: stockT(value) })),
            },
            {
                /**
                 * Stock level buckets are mutually exclusive aggregate views (in-stock / low /
                 * out-of-stock derived from the same SUM), so this one stays single-select.
                 */
                paramKey: "stock_level",
                label: t("stockLevelLabel"),
                multiple: false,
                options: STOCK_LEVELS.map((value) => ({ value, label: stockLevelT(value) })),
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
        [data, productTypeT, stockT, stockLevelT, visibilityT, t],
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
        ],
        [t],
    );

    return { facets, toggles, isLoading: isPending };
}
