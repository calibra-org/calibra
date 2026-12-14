"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=posts.category~<id>` (edit) or `~new` (create): a post category's name, address,
 * description, cover and search settings (blog spec §5.4). Page-scoped: the categories page mounts
 * the host, with the parent a «زیردسته» action picked, and ships the `PostCategories` messages.
 */
export const postCategorySheet = defineSheet({
    id: "posts.category",
    params: sheetParams.idOrNew(),
    scope: "page",
    load: () => import("./category-sheet"),
    exportName: "PostCategorySheet",
    shell: { width: "32rem", withCloseButton: false },
});
