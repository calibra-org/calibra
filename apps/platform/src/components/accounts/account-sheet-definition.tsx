"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=accounts.detail~<accountId>`: one staff account across every shop it belongs to, its
 * shop limit, deactivation and a password reset. Page-scoped: the accounts list and the shop page
 * (whose Members panel opens it) each mount the host.
 */
export const accountSheet = defineSheet({
    id: "accounts.detail",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./AccountSheet"),
    exportName: "AccountSheet",
});
