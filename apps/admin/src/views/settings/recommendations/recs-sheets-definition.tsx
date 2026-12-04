"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=recommendations.explain~<productId>`: why each of a product's suggestions is there
 * (`docs/recommendations-reference.md`). Opened from Settings → Recommendations and from the product
 * editor's related-products card; both pages mount the host and ship the `Recommendations` messages.
 */
export const recsExplainSheet = defineSheet({
    id: "recommendations.explain",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./explain-sheet"),
    exportName: "RecsExplainSheet",
    shell: { width: "40rem" },
});

/** `?sheets=recommendations.headline~<categoryId>`: write one category's personal offer card headline. */
export const recsHeadlineSheet = defineSheet({
    id: "recommendations.headline",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./headline-sheet"),
    exportName: "RecsHeadlineSheet",
    shell: { width: "28rem" },
});
