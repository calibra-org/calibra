"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState, useSyncExternalStore } from "react";

import { PdfViewer, preloadPdfViewer } from "#/components/pdf-viewer";
import { Button } from "#/components/ui/button";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "#/components/ui/sheet";
import { Skeleton } from "#/components/ui/skeleton";
import { Download, ExternalLink, FileText, Printer, RefreshCw } from "#/icons";
import { formatMoney } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import {
    SALES_INVOICE_PDF_TEMPLATES,
    type SalesInvoice,
    type SalesInvoicePdfTemplate,
    useSalesInvoice,
    useSalesInvoiceSettings,
} from "#/lib/queries/sales-invoices";
import { routes } from "#/lib/routes";
import { SheetBackButton, SheetLoading, SheetNotFound } from "#/lib/sheets";
import { useRefusal, useShopSlug } from "#/lib/shop/shop-context";
import { cn } from "#/lib/utils";

import { invoiceNumber, invoiceTitle } from "../shared/invoice-display";
import { salesInvoicePdfSheet } from "../shared/sheets-definition";
import { TemplateThumb } from "../shared/template-thumb";

import { printPdf } from "./print-pdf";
import { type PdfPreview, usePdfPreviews } from "./use-pdf-previews";

/** This module loads when the sheet opens: the viewer then downloads beside the PDF, not after it. */
preloadPdfViewer();

/** Content of `?sheets=sales-invoices.pdf~<id>`: pick a layout, see the real PDF, then download or print it (§8.7). */
export function ExportSheet(): ReactNode {
    const params = salesInvoicePdfSheet.useParams();
    const query = useSalesInvoice(params?.id ?? null);
    const settings = useSalesInvoiceSettings();
    if (query.isError && proxyErrorStatus(query.error) === 404) return <SheetNotFound />;
    if (query.data === undefined || settings.isPending) return <SheetLoading />;
    return <ExportView invoice={query.data} shopDefault={settings.data?.pdf_template ?? "modern"} />;
}

function ExportView({ invoice, shopDefault }: { invoice: SalesInvoice; shopDefault: SalesInvoicePdfTemplate }) {
    const t = useTranslations("SalesInvoices.export");
    const invoicesT = useTranslations("SalesInvoices");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const [template, setTemplate] = useState<SalesInvoicePdfTemplate>(shopDefault);
    const preview = usePdfPreviews(invoice.id, shop, template, invoice.updated_at ?? String(invoice.version));
    const canPrint = useCanPrintPdf();
    const url = preview.state === "ready" ? preview.url : null;
    const filename = `${invoice.kind}-${invoiceNumber(invoice) ?? invoice.id}${template === "official" ? "-official" : ""}.pdf`;

    const download = () => {
        if (url === null) return;
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        anchor.click();
    };
    const openTab = () => {
        if (url !== null) window.open(url, "_blank", "noopener");
    };
    const print = () => {
        if (url !== null) printPdf(url, openTab);
    };

    return (
        <>
            <SheetHeader>
                <div className="flex min-w-0 items-center gap-1">
                    <SheetBackButton />
                    <SheetTitle>{t("title")}</SheetTitle>
                </div>
                <SheetDescription>
                    {invoiceTitle(invoice, invoicesT as never, locale)} · {formatMoney(invoice.grand_total, locale)}
                </SheetDescription>
            </SheetHeader>
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
                <TemplatePicker value={template} shopDefault={shopDefault} onChange={setTemplate} />
                <div className="flex min-h-80 min-w-0 flex-1 flex-col bg-inset" data-testid="invoice-pdf-preview">
                    <PreviewPane
                        preview={preview}
                        template={template}
                        title={t("previewTitle", { template: t(`templates.${template}.name`) })}
                        onOpen={openTab}
                    />
                </div>
            </div>
            <SheetFooter className="flex-wrap">
                <Button variant="ghost" disabled={url === null} onClick={openTab}>
                    <ExternalLink aria-hidden="true" />
                    {t("openTab")}
                </Button>
                {canPrint ? (
                    <Button disabled={url === null} onClick={print}>
                        <Printer aria-hidden="true" />
                        {t("print")}
                    </Button>
                ) : null}
                <Button variant="primary" disabled={url === null} onClick={download} data-testid="invoice-pdf-download">
                    <Download aria-hidden="true" />
                    {t("download")}
                </Button>
            </SheetFooter>
        </>
    );
}

function TemplatePicker({
    value,
    shopDefault,
    onChange,
}: {
    value: SalesInvoicePdfTemplate;
    shopDefault: SalesInvoicePdfTemplate;
    onChange: (template: SalesInvoicePdfTemplate) => void;
}) {
    const t = useTranslations("SalesInvoices.export");
    const canEditDefault = useRefusal("settings.manage") === null;
    return (
        <div className="flex shrink-0 flex-col gap-3 border-border border-b p-3 md:w-60 md:overflow-y-auto md:border-e md:border-b-0 md:p-4">
            <span id="invoice-pdf-template" className="hidden font-medium text-foreground text-ui md:block">
                {t("template")}
            </span>
            <RadioGroup
                aria-labelledby="invoice-pdf-template"
                value={value}
                onValueChange={(next) => onChange(next as SalesInvoicePdfTemplate)}
                className="grid-cols-2 gap-2 md:grid-cols-1"
            >
                {SALES_INVOICE_PDF_TEMPLATES.map((key) => (
                    <RadioCard
                        key={key}
                        value={key}
                        className="flex-col items-stretch gap-2.5 p-2.5 [&>span:first-child]:hidden"
                        data-testid={`invoice-pdf-template-${key}`}
                    >
                        <span className="hidden md:block">
                            <TemplateThumb template={key} />
                        </span>
                        <span className="flex flex-col gap-0.5 px-0.5">
                            <span className="flex items-center gap-1.5 font-medium text-foreground text-ui">
                                {t(`templates.${key}.name`)}
                                {key === shopDefault ? (
                                    <span className="rounded-full bg-muted px-1.5 font-normal text-micro text-muted-foreground">
                                        {t("default")}
                                    </span>
                                ) : null}
                            </span>
                            <span className="hidden text-meta text-muted-foreground md:block">{t(`templates.${key}.hint`)}</span>
                        </span>
                    </RadioCard>
                ))}
            </RadioGroup>
            {canEditDefault ? (
                <p className="hidden text-meta text-muted-foreground md:block">
                    {t.rich("defaultHint", {
                        link: (chunks) => (
                            <Link href={routes.settings.salesInvoices.generate()} className="text-link hover:underline">
                                {chunks}
                            </Link>
                        ),
                    })}
                </p>
            ) : null}
        </div>
    );
}

function PreviewPane({
    preview,
    template,
    title,
    onOpen,
}: {
    preview: PdfPreview;
    template: SalesInvoicePdfTemplate;
    title: string;
    onOpen: () => void;
}) {
    const t = useTranslations("SalesInvoices.export");
    const pdfT = useTranslations("SalesInvoices.pdf");
    if (preview.state === "failed") {
        return (
            <PreviewNote title={pdfT("failed")} hint={preview.message || pdfT("failedHint")}>
                <Button size="sm" onClick={preview.retry}>
                    <RefreshCw aria-hidden="true" />
                    {t("retry")}
                </Button>
            </PreviewNote>
        );
    }
    const placeholder = (
        <div className="flex min-h-0 flex-1 justify-center overflow-hidden p-4" aria-busy="true">
            <Skeleton
                className={cn("w-full max-w-200 self-start", template === "official" ? "aspect-[297/210]" : "aspect-[210/297]")}
            />
            <span className="sr-only">{t("loading")}</span>
        </div>
    );
    if (preview.state === "loading") return placeholder;
    return (
        <PdfViewer
            url={preview.url}
            title={title}
            placeholder={placeholder}
            fallback={
                <PreviewNote title={t("noViewer")}>
                    <Button size="sm" onClick={onOpen}>
                        <ExternalLink aria-hidden="true" />
                        {t("openFile")}
                    </Button>
                </PreviewNote>
            }
        />
    );
}

function PreviewNote({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
    return (
        <div className="m-auto flex max-w-80 flex-col items-center gap-3 p-4 text-center" role="alert">
            <FileText aria-hidden="true" className="size-8 text-muted-foreground" />
            <div className="flex flex-col gap-1">
                <span className="font-medium text-body text-foreground">{title}</span>
                {hint ? <span className="text-muted-foreground text-ui">{hint}</span> : null}
            </div>
            {children}
        </div>
    );
}

/** Whether the browser can print a PDF from inside the page; phones mostly cannot, and share or print the downloaded file. */
function useCanPrintPdf(): boolean {
    return useSyncExternalStore(
        noSubscription,
        () => navigator.pdfViewerEnabled !== false,
        () => true,
    );
}

function noSubscription(): () => void {
    return () => undefined;
}
