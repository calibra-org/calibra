"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=shops.edit~<shopId>`: «ویرایش فروشگاه» (name, template, currency, plan). Page-scoped: the
 * shop page mounts the host with the shop it shows; another shop's id renders the not-found state.
 */
export const editShopSheet = defineSheet({
    id: "shops.edit",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./EditShopSheet"),
    exportName: "EditShopSheet",
});
