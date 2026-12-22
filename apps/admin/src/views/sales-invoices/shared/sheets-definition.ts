"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/** `?sheets=sales-invoices.send~<id>`: text the payable link and share it (`docs/invoices.md` §6.4). */
export const salesInvoiceSendSheet = defineSheet({
    id: "sales-invoices.send",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("../send/send-sheet"),
    exportName: "SendSheet",
    shell: { width: "32rem" },
});

/** `?sheets=sales-invoices.pdf~<id>`: the export, a layout picker beside the real PDF (`docs/invoices.md` §8.7). */
export const salesInvoicePdfSheet = defineSheet({
    id: "sales-invoices.pdf",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("../export/export-sheet"),
    exportName: "ExportSheet",
    shell: { width: "88rem" },
});

const VERSION_HANDLE = /^([1-9]\d{0,17}):([1-9]\d{0,8})$/;

/** `?sheets=sales-invoices.version~<id>:<version>`: a read-only snapshot of what the customer saw (§6.5). */
export const salesInvoiceVersionSheet = defineSheet({
    id: "sales-invoices.version",
    params: sheetParams.custom<{ id: number; version: number }>({
        parse: (entity) => {
            const match = VERSION_HANDLE.exec(entity);
            return match === null ? null : { id: Number(match[1]), version: Number(match[2]) };
        },
        serialize: ({ id, version }) => `${id}:${version}`,
        example: { id: 1, version: 2 },
    }),
    scope: "page",
    load: () => import("../version/version-sheet"),
    exportName: "VersionSheet",
    shell: { width: "40rem" },
});
