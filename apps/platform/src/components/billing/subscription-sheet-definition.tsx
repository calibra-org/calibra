"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=billing.subscription~<shopId>`: edit a shop's plan, cycle and billing contact. Its own
 * module, so the invoice and payment pages that mount the other billing sheets don't pull it in.
 */
export const subscriptionSheet = defineSheet({
    id: "billing.subscription",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./SubscriptionCard"),
    exportName: "EditSubscriptionSheet",
});
