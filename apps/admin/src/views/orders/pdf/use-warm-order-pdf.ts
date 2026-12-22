import { useCallback } from "react";

import { warmPdf } from "#/components/pdf-export/warm-pdf";
import { orderPdfUrl } from "#/lib/queries/orders";
import { useSalesInvoiceSettings } from "#/lib/queries/sales-invoices";
import { useShopSlug } from "#/lib/shop/shop-context";
import type { AdminOrder } from "#/lib/types";

import type { OrderPdfDocument } from "./handle";

/** Starts making the PDF the order's export sheet will open on, from the menu row that opens it. */
export function useWarmOrderPdf(order: AdminOrder): (document: OrderPdfDocument) => void {
    const shop = useShopSlug();
    const settings = useSalesInvoiceSettings();
    const template = settings.data?.pdf_template;
    return useCallback(
        (document) => {
            const layout = document === "packing-slip" ? "packing_slip" : template;
            if (layout !== undefined) warmPdf(orderPdfUrl([order.id], layout, shop), order.updatedAt ?? "");
        },
        [order.id, order.updatedAt, shop, template],
    );
}
