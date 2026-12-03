"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=reviews.detail~<reviewId>`: one review with its reply thread and moderation. Page-scoped:
 * the reviews list mounts the host with its rows (↑ / ↓) and its moderation handlers (the undo strip
 * lives in the list).
 */
export const reviewDetailSheet = defineSheet({
    id: "reviews.detail",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./review-detail-sheet"),
    exportName: "ReviewDetailSheet",
    shell: { width: "34rem", withCloseButton: false, className: "overflow-hidden p-0" },
});
