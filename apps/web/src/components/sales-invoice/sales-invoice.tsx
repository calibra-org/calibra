"use client";

import { cn } from "@raayti/shared";
import { CreditCard, Download, FlaskConical, LockKeyhole, Phone } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import { useState } from "react";

import { AddressSheet } from "#/components/address/address-editor";
import { MoneyProvider, useMoney } from "#/components/money";
import { Button, buttonClass } from "#/components/ui/button";
import { RadioCard } from "#/components/ui/field";
import { Badge, Card, Notice } from "#/components/ui/misc";
import { type SalesInvoiceController, useSalesInvoice, useSalesInvoiceText } from "#/lib/client/use-sales-invoice";
import type { PaymentMethod, Region } from "#/lib/data";
import { formatDate, type MoneyFormatConfig } from "#/lib/format";
import { gatewayLogoSrc } from "#/lib/payment-logos";
import { phoneHref } from "#/lib/sales-invoice/document";
import type { PublicSalesInvoice, SalesInvoiceReturn } from "#/lib/sales-invoice/view-state";

import { DocumentBuyer, DocumentLines, DocumentSeller, DocumentTotals, Fact, Section, TimeLeft } from "./document";

interface Props {
    token: string;
    invoice: PublicSalesInvoice;
    returned: SalesInvoiceReturn;
    /** Provinces for the address step; empty when the document does not ask for one. */
    regions: Region[];
    shopName: string;
}

/** A sales invoice to read, check and pay (docs/invoices.md §7), in the default template. */
export function SalesInvoice({ money, ...props }: Props & { money: MoneyFormatConfig }) {
    return (
        <MoneyProvider config={money}>
            <Document {...props} />
        </MoneyProvider>
    );
}

function CallShop({ phone, className }: { phone: string; className?: string }) {
    const t = useTranslations("salesInvoice");
    return (
        <a href={phoneHref(phone)!} className={buttonClass("outline", "md", className)}>
            <Phone aria-hidden="true" className="size-4" />
            {t("callShop")}
        </a>
    );
}

/** A gateway's official logo (or a generic glyph), its name, and what paying with it means. */
function Gateway({ method }: { method: PaymentMethod }) {
    const t = useTranslations("salesInvoice");
    const src = gatewayLogoSrc(method.code);
    const Icon = method.test_mode ? FlaskConical : CreditCard;
    return (
        <span className="flex items-center gap-3">
            <span
                aria-hidden="true"
                className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-surface"
            >
                {src ? (
                    <Image src={src} alt="" width={40} height={40} unoptimized className="size-[78%] object-contain" />
                ) : (
                    <Icon className="size-5 text-accent-ink" />
                )}
            </span>
            <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">{method.name}</span>
                <span className="block text-xs text-muted-foreground">{t("gatewayHint")}</span>
            </span>
            {method.test_mode ? <Badge tone="warning">{t("testMode")}</Badge> : null}
        </span>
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
            size="lg"
            loading={busy}
            disabled={!resume && !view.canPay}
            onClick={resume ?? controller.pay}
            className={cn("w-full", className)}
        >
            {busy ? null : <LockKeyhole aria-hidden="true" className="size-4.5" />}
            {label}
        </Button>
    );
}

function Document({ token, invoice, returned, regions, shopName }: Props) {
    const t = useTranslations("salesInvoice");
    const locale = useLocale();
    const controller = useSalesInvoice(token, invoice, returned);
    const text = useSalesInvoiceText(invoice, controller);
    /** One number per opening of the address sheet (a fresh form each time), or `null` while it is shut. */
    const [addressSession, setAddressSession] = useState<number | null>(null);
    const { view, endsAt } = controller;
    const total = invoice.totals.grand_total;
    const payable = view.phase === "payable";
    const actionBar = payable || controller.resume !== null;
    /** Why the bar's button is off, said beside it: the full notice can be below the fold on a phone. */
    const barHint = view.blocker === "address" ? t("addressFirst") : text.blocker;
    const callInBanner = text.phone !== null && (view.phase === "expired" || view.phase === "cancelled");
    /** The document stopped waiting for an address while the form was open: nothing it saves can be accepted. */
    if (addressSession !== null && !view.needsAddress) setAddressSession(null);

    return (
        <div className="space-y-4 sm:space-y-6">
            {text.banner ? (
                <Notice
                    tone={text.banner.tone}
                    title={text.banner.title}
                    action={callInBanner ? <CallShop phone={text.phone!} /> : undefined}
                >
                    {text.banner.text}
                    {controller.polling ? <span className="block text-muted-foreground">{t("autoChecking")}</span> : null}
                </Notice>
            ) : null}
            {controller.returned.pdfFailed ? <Notice tone="warning">{t("pdfFailed")}</Notice> : null}

            <div className="grid gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_23rem] lg:grid-rows-[auto_1fr] lg:gap-x-8">
                <div className="min-w-0 space-y-4 sm:space-y-6">
                    <Card className="p-4 sm:p-6">
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="truncate text-sm text-muted-foreground">{shopName}</p>
                                <h1 className="text-xl font-extrabold tracking-tight text-foreground sm:text-2xl">
                                    {text.title} {text.number}
                                </h1>
                                {text.basedOn ? <p className="text-sm text-muted-foreground">{text.basedOn}</p> : null}
                            </div>
                            <Badge tone={text.state.tone}>{text.state.label}</Badge>
                        </div>
                        <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                            <Fact label={t("issuedAt")}>{formatDate(invoice.issued_at, locale)}</Fact>
                            {payable || view.phase === "expired" ? (
                                <Fact label={t("validUntil")}>{formatDate(invoice.expires_at, locale, true)}</Fact>
                            ) : null}
                            {payable && invoice.expires_at !== null ? (
                                <Fact label={t("timeLeft")}>
                                    {endsAt === null ? "…" : <TimeLeft endsAt={endsAt} onExpire={controller.onExpire} />}
                                </Fact>
                            ) : null}
                        </dl>
                    </Card>
                    <DocumentLines invoice={invoice} unavailable={view.unavailable.ids} />
                </div>

                <aside className="min-w-0 space-y-4 lg:sticky lg:top-24 lg:row-span-2 lg:self-start">
                    <Section title={t("totals.title")}>
                        <DocumentTotals invoice={invoice} />
                    </Section>

                    {view.blocker === "address" ? (
                        <Section title={t("deliveryAddress")}>
                            <p className="text-sm leading-6 text-muted-foreground">{t("addressNeeded")}</p>
                            <Button className="mt-3 w-full" onClick={() => setAddressSession((session) => (session ?? 0) + 1)}>
                                {t("addAddress")}
                            </Button>
                        </Section>
                    ) : null}

                    {payable && invoice.payment_methods.length > 0 ? (
                        <Section title={t("payment")}>
                            {invoice.payment_methods.length === 1 ? (
                                <Gateway method={invoice.payment_methods[0]!} />
                            ) : (
                                <fieldset className="grid gap-2.5">
                                    <legend className="sr-only">{t("payment")}</legend>
                                    {invoice.payment_methods.map((method) => (
                                        <RadioCard
                                            key={method.id}
                                            name="invoice-gateway"
                                            value={method.id}
                                            checked={method.id === controller.method?.id}
                                            onChange={() => controller.chooseMethod(method.id)}
                                            className="items-center"
                                        >
                                            <Gateway method={method} />
                                        </RadioCard>
                                    ))}
                                </fieldset>
                            )}
                        </Section>
                    ) : null}

                    {text.blocker ? (
                        <Notice tone="warning" live={false} action={text.phone ? <CallShop phone={text.phone} /> : undefined}>
                            {text.blocker}
                        </Notice>
                    ) : null}

                    <div className="space-y-2 empty:hidden">
                        <PayButton controller={controller} amount={total} className="hidden lg:flex" />
                        {view.blocker === "address" ? (
                            <p className="hidden text-center text-xs text-muted-foreground lg:block">{t("addressFirst")}</p>
                        ) : null}
                        {invoice.pdf_available ? (
                            <a
                                href={`/api/invoice/${encodeURIComponent(token)}/pdf?locale=${locale}`}
                                className={buttonClass("outline", "md", "w-full")}
                            >
                                <Download aria-hidden="true" className="size-4" />
                                {t("downloadPdf")}
                            </a>
                        ) : null}
                        {text.phone && !callInBanner && !text.blocker ? <CallShop phone={text.phone} className="w-full" /> : null}
                    </div>
                </aside>

                <div className="min-w-0 space-y-4 sm:space-y-6">
                    <DocumentBuyer invoice={invoice} />
                    {invoice.notes_customer ? (
                        <Section title={t("note")}>
                            <p className="text-sm leading-7 break-words whitespace-pre-line text-foreground">
                                {invoice.notes_customer}
                            </p>
                        </Section>
                    ) : null}
                    <DocumentSeller invoice={invoice} shopName={shopName} />
                </div>
            </div>

            {actionBar ? (
                <>
                    <div className="fixed inset-x-0 bottom-[calc(3.9rem+env(safe-area-inset-bottom))] z-20 mb-0 border-t border-border bg-raised/95 px-4 py-3 shadow-bar backdrop-blur-xl md:bottom-0 lg:hidden">
                        {barHint ? <p className="mb-2 text-xs leading-5 text-muted-foreground">{barHint}</p> : null}
                        <PayButton controller={controller} amount={total} />
                    </div>
                    <div aria-hidden="true" className="h-24 lg:hidden" />
                </>
            ) : null}

            {addressSession !== null ? (
                <AddressSheet
                    key={addressSession}
                    open
                    onClose={() => setAddressSession(null)}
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
        </div>
    );
}
