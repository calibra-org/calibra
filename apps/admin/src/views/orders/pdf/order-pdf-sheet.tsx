"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import type { PdfLayout } from "#/components/pdf-export/layout-thumb";
import { PdfExportView } from "#/components/pdf-export/pdf-export-view";
import { formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import { orderPdfUrl, useOrder } from "#/lib/queries/orders";
import { type SalesInvoicePdfTemplate, useSalesInvoiceSettings } from "#/lib/queries/sales-invoices";
import { SheetLoading, SheetNotFound } from "#/lib/sheets";
import { useShopSlug } from "#/lib/shop/shop-context";
import type { AdminOrder } from "#/lib/types";

import type { OrderPdfParams } from "./handle";
import { orderPdfSheet } from "./sheet-definition";

const LAYOUTS = ["modern", "official", "packing_slip"] as const satisfies readonly PdfLayout[];

/** Content of `?sheets=orders.pdf~<ids>:<document>`: the invoice in either layout or the packing slip, as one real PDF. */
export function OrderPdfSheet(): ReactNode {
    const params = orderPdfSheet.useParams();
    const settings = useSalesInvoiceSettings();
    if (params === null) return <SheetNotFound />;
    if (settings.isPending) return <SheetLoading />;
    const shopDefault = settings.data?.pdf_template ?? "modern";
    const single = params.ids.length === 1 ? params.ids[0] : undefined;
    if (single === undefined) return <OrdersExport params={params} shopDefault={shopDefault} order={null} />;
    return <SingleOrderExport id={single} params={params} shopDefault={shopDefault} />;
}

interface OrdersExportProps {
    params: OrderPdfParams;
    shopDefault: SalesInvoicePdfTemplate;
    /** The order itself when there is one; several are named by their count. */
    order: AdminOrder | null;
}

function SingleOrderExport({ id, params, shopDefault }: Omit<OrdersExportProps, "order"> & { id: number }) {
    const query = useOrder(id);
    if (query.isError && proxyErrorStatus(query.error) === 404) return <SheetNotFound />;
    if (query.data === undefined) return <SheetLoading />;
    return <OrdersExport params={params} shopDefault={shopDefault} order={query.data} />;
}

function OrdersExport({ params, shopDefault, order }: OrdersExportProps) {
    const t = useTranslations("Orders.pdf");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const [layout, setLayout] = useState<PdfLayout>(params.document === "packing-slip" ? "packing_slip" : shopDefault);
    const document = layout === "packing_slip" ? "packing-slip" : "invoice";
    const name = order === null ? `orders-${document}s` : `order-${order.orderNumber}-${document}`;
    const source = order?.salesInvoice ?? null;
    return (
        <PdfExportView
            title={t("title")}
            description={
                order === null
                    ? t("orders", { label: formatNumber(params.ids.length, locale) })
                    : `${t("order", { number: formatOrderNumber(order.orderNumber, locale) })} · ${formatMoney(order.grandTotal, locale)}`
            }
            pickerLabel={t("document")}
            choices={LAYOUTS.map((value) => ({
                value,
                name: t(`choices.${value}.name`),
                hint: t(`choices.${value}.hint`),
                isDefault: value === shopDefault,
            }))}
            value={layout}
            onChange={setLayout}
            note={
                source !== null && layout !== "packing_slip" ? (
                    <p className="text-meta text-muted-foreground">
                        {t("fromSalesInvoice", { number: formatOrderNumber(source.number ?? source.id, locale) })}
                    </p>
                ) : null
            }
            urlFor={(value) => orderPdfUrl(params.ids, value, shop)}
            revision={order?.updatedAt ?? ""}
            filename={`${name}${layout === "official" ? "-official" : ""}.pdf`}
            testId="order-pdf"
        />
    );
}
