"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=media.detail~<mediaId>`: one media item as a record sheet over the library (45rem).
 * Page-scoped: `/media` mounts the host with the loaded rows' position, prev / next and the save /
 * delete handlers. `/media/<id>` (the old deep link, still in the routes table) redirects here.
 */
export const mediaSheet = defineSheet({
    id: "media.detail",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./media-details-modal"),
    exportName: "MediaDetailsSheet",
    shell: {
        width: "45rem",
        withCloseButton: false,
        className: "overflow-hidden p-0",
        /** Land on the title (not the close button's tooltip), so ← / → / J / K step at once. */
        initialFocus: () => document.getElementById("media-sheet-title"),
    },
});
