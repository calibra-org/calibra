import type { SheetStackEntry } from "#/lib/sheets/codec";

/** The API's cap for one file (`ORDER_PDF_MAX_ORDERS`). */
export const ORDER_PDF_MAX_ORDERS = 30;

/** Which document the sheet opens on; both stay one click away inside it. */
export type OrderPdfDocument = "invoice" | "packing-slip";

export interface OrderPdfParams {
    ids: number[];
    document: OrderPdfDocument;
}

const HANDLE = /^([1-9]\d{0,14}(?:\.[1-9]\d{0,14})*):(invoice|packing-slip)$/;

/** `12:invoice`, or `12.15.18:packing-slip` for several orders in one file. */
export function parseOrderPdfHandle(entity: string): OrderPdfParams | null {
    const match = HANDLE.exec(entity);
    if (match === null) return null;
    const ids = [...new Set(match[1]!.split(".").map(Number))];
    return ids.length > ORDER_PDF_MAX_ORDERS ? null : { ids, document: match[2] as OrderPdfDocument };
}

export function orderPdfHandle({ ids, document }: OrderPdfParams): string {
    return `${ids.join(".")}:${document}`;
}

/** The sheet's stack entry for a link from any page, without the sheet's definition (and so its messages) in that page. */
export function orderPdfEntry(params: OrderPdfParams): SheetStackEntry {
    return { sheet: "orders.pdf", entity: orderPdfHandle(params) };
}
