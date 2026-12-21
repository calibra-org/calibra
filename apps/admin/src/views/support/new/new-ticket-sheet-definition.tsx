"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";
import { parseSupportEntry, serializeSupportEntry, type SupportEntry } from "#/lib/support/entry";

/**
 * `?sheets=support.new~new[.t-<topic>][.r-<kind>-<id>][.q-<request id>]`: the global «تیکت جدید»
 * sheet (`docs/support.md` §2). Every entry point (sidebar, top bar, palette, a record's «گزارش
 * مشکل», an error toast) opens this one sheet over the page it was on, so that page stays put and
 * its context is captured. Global: it must open over any page.
 */
export const newTicketSheet = defineSheet({
    id: "support.new",
    params: sheetParams.custom<SupportEntry>({
        parse: parseSupportEntry,
        serialize: serializeSupportEntry,
        example: { topic: "payments", ref: { kind: "order", id: 12 }, requestId: "req-1" },
    }),
    load: () => import("./new-ticket-sheet"),
    exportName: "NewTicketSheet",
    shell: { width: "60rem", withCloseButton: false, className: "overflow-hidden p-0" },
});
