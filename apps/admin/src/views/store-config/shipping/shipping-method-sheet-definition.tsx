"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=shipping.method~<id|new>`: the shipping-method editor (a 640px record sheet). Page-scoped:
 * the methods page mounts the host, which hands it the delivery-slots dialog for scheduled methods.
 */
export const shippingMethodSheet = defineSheet({
    id: "shipping.method",
    params: sheetParams.idOrNew(),
    scope: "page",
    load: () => import("./shipping-method-dialog"),
    exportName: "ShippingMethodDialog",
    shell: { width: "40rem" },
});
