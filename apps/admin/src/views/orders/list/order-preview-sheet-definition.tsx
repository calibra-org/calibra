"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=orders.preview~<orderId>`: the quick preview opened from an orders-list row, a
 * notification or the command palette. A 36rem flush panel whose content owns the header, tabs and
 * footer.
 */
export const orderPreviewSheet = defineSheet({
    id: "orders.preview",
    params: sheetParams.id(),
    load: () => import("./quick-preview-drawer"),
    exportName: "QuickPreviewDrawer",
    shell: { width: "36rem", withCloseButton: false, className: "overflow-hidden p-0" },
});
