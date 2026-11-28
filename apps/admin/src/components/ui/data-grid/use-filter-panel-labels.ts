"use client";

/**
 * The translated strings {@link DataTableFilterPanel} needs, resolved once.
 *
 * Every list page wants the identical set — only the facet labels differ, and those already come
 * from each page's own catalog. Without this hook each page repeats a ten-line literal, which is
 * exactly the kind of duplication that drifts: one page ends up with a stale key after a rename and
 * nobody notices until a locale renders a raw message id.
 */
import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { formatNumber } from "#/lib/format";

import type { FilterPanelLabels } from "./data-table-filter-panel";

/** Build the panel's labels for the active locale. Numbers go through `formatNumber` so counts render in Persian digits under `fa`. */
export function useFilterPanelLabels(): FilterPanelLabels {
    const t = useTranslations("DataGrid.filterPanel");
    const locale = useLocale() as Locale;

    return useMemo(
        () => ({
            trigger: t("trigger"),
            panel: t("panel"),
            categories: t("categories"),
            options: t("options"),
            searchPlaceholder: t("searchPlaceholder"),
            empty: t("empty"),
            clearAll: t("clearAll"),
            summary: (count) => (count === 0 ? t("summaryNone") : t("summaryCount", { count: formatNumber(count, locale) })),
            appliedCount: (count) => t("appliedCount", { count: formatNumber(count, locale) }),
            selectedCount: (count) => t("selectedCount", { count: formatNumber(count, locale) }),
        }),
        [t, locale],
    );
}
