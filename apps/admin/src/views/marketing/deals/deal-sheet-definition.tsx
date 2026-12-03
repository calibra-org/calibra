"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=deals.detail~<id>`: one deal's record sheet (price, window, stock cap), opened from its
 * row on `/marketing/deals` or a link. Page-scoped: the deals page mounts its host.
 */
export const dealSheet = defineSheet({
    id: "deals.detail",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./deal-sheet"),
    exportName: "DealSheet",
    shell: { width: "35rem", withCloseButton: false, className: "overflow-hidden p-0" },
});

/**
 * `?sheets=deals.bulk~new`: «افزودن پیشنهاد» (pick products, one window and one price rule, with the
 * API's dry-run preview). Page-scoped: `/marketing/deals` mounts its host.
 */
export const bulkDealSheet = defineSheet({
    id: "deals.bulk",
    params: sheetParams.create(),
    scope: "page",
    load: () => import("./bulk-deal-sheet"),
    exportName: "BulkDealSheet",
    shell: { width: "36rem" },
});
