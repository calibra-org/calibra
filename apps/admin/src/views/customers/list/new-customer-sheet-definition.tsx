"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/** `?sheets=customers.create~new`: the create-customer form, a padded 32rem column that owns its header and footer. */
export const newCustomerSheet = defineSheet({
    id: "customers.create",
    params: sheetParams.create(),
    load: () => import("./new-customer-sheet"),
    exportName: "NewCustomerSheet",
    shell: { size: "xl", className: "gap-4 overflow-y-auto p-6" },
});
