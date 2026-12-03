"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

import { parseTaxonomyEntity, type TaxonomyTarget, taxonomyTargetToEntity } from "./taxonomy-entity";

/**
 * `?sheets=taxonomy.detail~<kind>:<id>`: the editable brand / category / tag detail, opened from any
 * taxonomy chip (and stacked above the sheet the chip sits in). A 28rem panel; the inspector form
 * inside owns its own close action.
 */
export const taxonomyDetailSheet = defineSheet({
    id: "taxonomy.detail",
    params: sheetParams.custom<TaxonomyTarget>({
        parse: parseTaxonomyEntity,
        serialize: taxonomyTargetToEntity,
        example: { kind: "category", id: 1 },
    }),
    load: () => import("./taxonomy-detail-sheet"),
    exportName: "TaxonomyDetailSheet",
    shell: { size: "lg", withCloseButton: false },
});
