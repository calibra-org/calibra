"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

import { orderPdfHandle, type OrderPdfParams, parseOrderPdfHandle } from "./handle";

/** `?sheets=orders.pdf~<ids>:<document>`: the invoice or packing slip of orders as a PDF (`docs/invoices.md` §8.8). */
export const orderPdfSheet = defineSheet({
    id: "orders.pdf",
    params: sheetParams.custom<OrderPdfParams>({
        parse: parseOrderPdfHandle,
        serialize: orderPdfHandle,
        example: { ids: [1, 2], document: "packing-slip" },
    }),
    scope: "page",
    load: () => import("./order-pdf-sheet"),
    exportName: "OrderPdfSheet",
    shell: { width: "88rem" },
});
