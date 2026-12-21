"use client";

import { Download, LockKeyhole, MapPin, Phone, Receipt, Wallet } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { MoneyProvider, useMoney } from "#/components/money";
import { type SalesInvoiceController, useSalesInvoice, useSalesInvoiceText } from "#/lib/client/use-sales-invoice";
import type { Region } from "#/lib/data";
import type { MoneyFormatConfig } from "#/lib/format";
import { phoneHref } from "#/lib/sales-invoice/document";
import type { PublicSalesInvoice, SalesInvoiceReturn } from "#/lib/sales-invoice/view-state";
import { cn } from "#/templates/bazaar/lib/cn";

import { AddressSheet } from "../address/address-editor";
import { CheckoutSection } from "../checkout/section";
import { Button } from "../ui/button";
import { Container, StickyActionBar } from "../ui/layout";
import { Notice } from "../ui/notice";
import { useOverlay } from "../ui/overlay";
import { buttonClasses } from "../ui/styles";

import { DocumentBuyer, DocumentHeader, DocumentLines, DocumentNote, DocumentSeller, DocumentTotals } from "./document";
import { Gateways } from "./gateways";

export interface SalesInvoiceProps {
    token: string;
    invoice: PublicSalesInvoice;
    returned: SalesInvoiceReturn;
    /** The document's own currency unit in the shop's number format (`salesInvoiceMoney`). */
    money: MoneyFormatConfig;
    /** Provinces for the address step; empty when the document does not ask for one. */
    regions: Region[];
    shopName: string;
}

/** A sales invoice to read, check and pay (docs/invoices.md §7): the document, and beside it the payment. */
export function SalesInvoice({ money, ...props }: SalesInvoiceProps) {
    return (
        <MoneyProvider config={money}>
            <Document {...props} />
        </MoneyProvider>
    );
}

function CallShop({ phone, className }: { phone: string; className?: string }) {
    const t = useTranslations("salesInvoice");
    return (
        <a href={phoneHref(phone)!} className={buttonClasses({ variant: "outline", className })}>
            <Phone aria-hidden="true" className="size-4" />
            {t("callShop")}
        </a>
    );
}

/** The page's one primary: pay, or continue the payment this tab left at the gateway. */
function PayButton({
    controller,
    amount,
    className,
}: {
    controller: SalesInvoiceController;
    amount: number;
    className?: string;
}) {
    const t = useTranslations("salesInvoice");
    const { format } = useMoney();
    const { view, resume, busy } = controller;
    if (view.phase !== "payable" && !resume) return null;
    let label = t("pay", { amount: format(amount) });
    if (busy) label = t("starting");
    else if (view.phase !== "payable") label = t("resume");
    return (
        <Button
            block
            size="lg"
            loading={busy}
            disabled={!resume && !view.canPay}
            onClick={resume ?? controller.pay}
            iconStart={<LockKeyhole aria-hidden="true" className="size-4.5" />}
            className={className}
        >
            {label}
        </Button>
    );
}

function Document({ token, invoice, returned, regions, shopName }: Omit<SalesInvoiceProps, "money">) {
    const t = useTranslations("salesInvoice");
    const locale = useLocale();
    const controller = useSalesInvoice(token, invoice, returned);
    const text = useSalesInvoiceText(invoice, controller);
    const addressSheet = useOverlay<"new">();
    const { view } = controller;
    const total = invoice.totals.grand_total;
    const payable = view.phase === "payable";
    const actionBar = payable || controller.resume !== null;
    /** Only the shop can move these on, so its phone comes with the sentence. */
    const callInBanner = text.phone !== null && (view.phase === "expired" || view.phase === "cancelled");
    /** The document stopped waiting for an address while the form was open: nothing it saves can be accepted. */
    if (addressSheet.isOpen && !view.needsAddress) addressSheet.close();

    return (
        <Container className={cn("space-y-4 py-4 lg:space-y-6 lg:py-8", actionBar && "pb-32 lg:pb-8")}>
            {text.banner ? (
                <Notice
                    tone={text.banner.tone}
                    title={text.banner.title}
                    action={callInBanner ? <CallShop phone={text.phone!} /> : undefined}
                >
                    {text.banner.text}
                    {controller.polling ? (
                        <span className="block text-muted-foreground" aria-live="off">
                            {t("autoChecking")}
                        </span>
                    ) : null}
                </Notice>
            ) : null}
            {controller.returned.pdfFailed ? <Notice tone="warning">{t("pdfFailed")}</Notice> : null}

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] lg:gap-x-6">
                <div className="min-w-0 space-y-4">
                    <DocumentHeader invoice={invoice} shopName={shopName} text={text} controller={controller} />
                    <DocumentLines invoice={invoice} unavailable={view.unavailable.ids} />
                </div>

                <aside className="min-w-0 space-y-4 lg:sticky lg:top-24 lg:row-span-2 lg:self-start">
                    <CheckoutSection id="invoice-totals" title={t("totals.title")} icon={Receipt}>
                        <DocumentTotals invoice={invoice} />
                    </CheckoutSection>

                    {view.blocker === "address" ? (
                        <CheckoutSection id="invoice-address" title={t("deliveryAddress")} icon={MapPin}>
                            <p className="text-body text-muted-foreground">{t("addressNeeded")}</p>
                            <Button block className="mt-3" onClick={() => addressSheet.open("new")}>
                                {t("addAddress")}
                            </Button>
                        </CheckoutSection>
                    ) : null}

                    {payable && invoice.payment_methods.length > 0 ? (
                        <CheckoutSection id="invoice-payment" title={t("payment")} icon={Wallet}>
                            <Gateways
                                methods={invoice.payment_methods}
                                value={controller.method?.id ?? null}
                                onChange={controller.chooseMethod}
                            />
                        </CheckoutSection>
                    ) : null}

                    {text.blocker ? (
                        <Notice tone="warning" live={false} action={text.phone ? <CallShop phone={text.phone} /> : undefined}>
                            {text.blocker}
                        </Notice>
                    ) : null}

                    <div className="space-y-2 empty:hidden">
                        <PayButton controller={controller} amount={total} className="hidden lg:flex" />
                        {view.blocker === "address" ? (
                            <p className="hidden text-center text-body-sm text-muted-foreground lg:block">{t("addressFirst")}</p>
                        ) : null}
                        {invoice.pdf_available ? (
                            <a
                                href={`/api/invoice/${encodeURIComponent(token)}/pdf?locale=${locale}`}
                                className={buttonClasses({ variant: "outline", block: true })}
                            >
                                <Download aria-hidden="true" className="size-4" />
                                {t("downloadPdf")}
                            </a>
                        ) : null}
                        {text.phone && !callInBanner && !text.blocker ? <CallShop phone={text.phone} className="w-full" /> : null}
                    </div>
                </aside>

                <div className="min-w-0 space-y-4">
                    <DocumentBuyer invoice={invoice} />
                    {invoice.notes_customer ? <DocumentNote note={invoice.notes_customer} /> : null}
                    <DocumentSeller invoice={invoice} shopName={shopName} />
                </div>
            </div>

            {actionBar ? (
                <StickyActionBar above={view.blocker === "address" ? t("addressFirst") : (text.blocker ?? undefined)}>
                    <PayButton controller={controller} amount={total} />
                </StickyActionBar>
            ) : null}

            {addressSheet.payload !== null ? (
                <AddressSheet
                    key={addressSheet.session}
                    {...addressSheet.props}
                    title={t("deliveryAddress")}
                    idPrefix="invoice-address"
                    initial={controller.address.initial}
                    persist={controller.address.save}
                    onSaved={controller.address.onSaved}
                    regions={regions}
                    showDefault={false}
                    showLabel={false}
                />
            ) : null}
        </Container>
    );
}
