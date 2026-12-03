"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=products.choices~new`: «ویرایش انتخاب‌ها», the values customers pick between. Page-scoped:
 * it edits the product page's unsaved form, so the versions card mounts its host inside the form.
 */
export const choicesSheet = defineSheet({
    id: "products.choices",
    params: sheetParams.create(),
    scope: "page",
    load: () => import("./choices-sheet"),
    exportName: "ChoicesSheet",
    shell: { size: "lg" },
});

/**
 * `?sheets=products.version~<versionKey>`: one version's image, price, stock, size and status. The key
 * is the form row's (`v:<id>` for a saved version, which survives a reload; `new:…` for one added in
 * this edit, which shows the not-found state after a reload). Page-scoped like the choices sheet.
 */
export const versionSheet = defineSheet({
    id: "products.version",
    params: sheetParams.key(),
    scope: "page",
    load: () => import("./version-sheet"),
    exportName: "VersionSheet",
    shell: { size: "lg" },
});
