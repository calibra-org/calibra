"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=coupons.test~<couponId>`: build a synthetic cart and see whether the coupon applies. Opened
 * from a coupon row's menu or the coupon editor's overflow; both pages mount the host.
 */
export const couponTestSheet = defineSheet({
    id: "coupons.test",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./quick-test-sheet"),
    exportName: "QuickTestSheet",
    shell: { width: "32rem" },
});

/** `?sheets=coupons.expiry~<couponId>`: set or clear one coupon's expiry date. */
export const couponExpirySheet = defineSheet({
    id: "coupons.expiry",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./expiry-sheet"),
    exportName: "ExpirySheet",
});
