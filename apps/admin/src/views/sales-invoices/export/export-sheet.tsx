"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useRef, useState, useSyncExternalStore } from "react";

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

import { type PdfPreview, usePdfPreviews } from "./use-pdf-previews";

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
    const frame = useRef<HTMLIFrameElement>(null);
    const inline = useInlinePdf();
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
    /** The browser's own PDF viewer prints the frame; where it cannot, the file opens in a tab to print from. */
    const print = () => {
        try {
            frame.current?.contentWindow?.focus();
            frame.current?.contentWindow?.print();
        } catch {
            openTab();
        }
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
                <div className="relative flex min-h-80 flex-1 flex-col bg-inset p-3 md:p-4" data-testid="invoice-pdf-preview">
                    <PreviewPane
                        preview={preview}
                        inline={inline}
                        template={template}
                        frame={frame}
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
                {inline ? (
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
        <div className="flex shrink-0 flex-col gap-3 border-border border-b p-4 md:w-72 md:border-e md:border-b-0">
            <span id="invoice-pdf-template" className="font-medium text-foreground text-ui">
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
                        <TemplateThumb template={key} />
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
    inline,
    template,
    frame,
    title,
    onOpen,
}: {
    preview: PdfPreview;
    inline: boolean;
    template: SalesInvoicePdfTemplate;
    frame: React.RefObject<HTMLIFrameElement | null>;
    title: string;
    onOpen: () => void;
}) {
    const t = useTranslations("SalesInvoices.export");
    const pdfT = useTranslations("SalesInvoices.pdf");
    if (preview.state === "failed") {
        return (
            <div className="m-auto flex max-w-80 flex-col items-center gap-3 text-center" role="alert">
                <FileText aria-hidden="true" className="size-8 text-muted-foreground" />
                <div className="flex flex-col gap-1">
                    <span className="font-medium text-body text-foreground">{pdfT("failed")}</span>
                    <span className="text-muted-foreground text-ui">{preview.message || pdfT("failedHint")}</span>
                </div>
                <Button size="sm" onClick={preview.retry}>
                    <RefreshCw aria-hidden="true" />
                    {t("retry")}
                </Button>
            </div>
        );
    }
    if (!inline) {
        return (
            <div className="m-auto flex max-w-80 flex-col items-center gap-3 text-center">
                <TemplateThumb template={template} />
                <span className="text-muted-foreground text-ui">{t("noViewer")}</span>
                <Button size="sm" disabled={preview.state !== "ready"} isLoading={preview.state === "loading"} onClick={onOpen}>
                    <ExternalLink aria-hidden="true" />
                    {t("openFile")}
                </Button>
            </div>
        );
    }
    return (
        <>
            {preview.state === "loading" ? (
                <div
                    className={cn(
                        "absolute inset-3 flex items-center justify-center md:inset-4",
                        "rounded-md border border-border bg-card",
                    )}
                    aria-busy="true"
                >
                    <Skeleton
                        className={cn("shadow-xs", template === "official" ? "aspect-[297/210] w-4/5" : "aspect-[210/297] h-4/5")}
                    />
                    <span className="sr-only">{t("loading")}</span>
                </div>
            ) : null}
            {preview.state === "ready" ? (
                <iframe
                    key={preview.url}
                    ref={frame}
                    src={`${preview.url}#toolbar=0&navpanes=0&view=Fit`}
                    title={title}
                    className="min-h-0 w-full flex-1 rounded-md border border-border bg-card"
                />
            ) : null}
        </>
    );
}

/** Whether the browser draws a PDF inside the page; phones mostly do not, and get a button to open it instead. */
function useInlinePdf(): boolean {
    return useSyncExternalStore(
        noSubscription,
        () => navigator.pdfViewerEnabled !== false,
        () => true,
    );
}

function noSubscription(): () => void {
    return () => undefined;
}
