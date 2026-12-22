"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { PdfExportView } from "#/components/pdf-export/pdf-export-view";
import { formatMoney } from "#/lib/format";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import {
    SALES_INVOICE_PDF_TEMPLATES,
    type SalesInvoice,
    type SalesInvoicePdfTemplate,
    salesInvoicePdfUrl,
    useSalesInvoice,
    useSalesInvoiceSettings,
} from "#/lib/queries/sales-invoices";
import { SheetLoading, SheetNotFound } from "#/lib/sheets";
import { useShopSlug } from "#/lib/shop/shop-context";

import { invoiceNumber, invoiceTitle } from "../shared/invoice-display";
import { salesInvoicePdfSheet } from "../shared/sheets-definition";

import { invoicePdfRevision } from "./use-warm-invoice-pdf";

/** Content of `?sheets=sales-invoices.pdf~<id>`: pick a layout, see the real PDF, then download or print it (§8.7). */
export function ExportSheet(): ReactNode {
    const params = salesInvoicePdfSheet.useParams();
    const query = useSalesInvoice(params?.id ?? null);
    const settings = useSalesInvoiceSettings();
    if (query.isError && proxyErrorStatus(query.error) === 404) return <SheetNotFound />;
    if (query.data === undefined || settings.isPending) return <SheetLoading />;
    return <InvoiceExport invoice={query.data} shopDefault={settings.data?.pdf_template ?? "modern"} />;
}

function InvoiceExport({ invoice, shopDefault }: { invoice: SalesInvoice; shopDefault: SalesInvoicePdfTemplate }) {
    const t = useTranslations("PdfExport");
    const invoicesT = useTranslations("SalesInvoices");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const [template, setTemplate] = useState<SalesInvoicePdfTemplate>(shopDefault);
    return (
        <PdfExportView
            title={t("title")}
            description={
                <>
                    {invoiceTitle(invoice, invoicesT as never, locale)} · {formatMoney(invoice.grand_total, locale)}
                </>
            }
            pickerLabel={t("template")}
            choices={SALES_INVOICE_PDF_TEMPLATES.map((value) => ({
                value,
                name: t(`templates.${value}.name`),
                hint: t(`templates.${value}.hint`),
                isDefault: value === shopDefault,
            }))}
            value={template}
            onChange={setTemplate}
            urlFor={(value) => salesInvoicePdfUrl(invoice.id, shop, value)}
            revision={invoicePdfRevision(invoice)}
            filename={`${invoice.kind}-${invoiceNumber(invoice) ?? invoice.id}${template === "official" ? "-official" : ""}.pdf`}
            testId="invoice-pdf"
        />
    );
}
