"use client";

import { toPersianDigits } from "@raayti/shared/digits";
import type { Locale } from "@raayti/shared/i18n";
import { normalizeIranianMobile } from "@raayti/shared/phone";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";

import { CopyField } from "#/components/record/copy-field";
import { Field, fieldDescribedBy } from "#/components/record/field";
import { SettingRow } from "#/components/record/setting-row";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { Anchor, Button } from "#/components/ui/button";
import { useCopyToClipboard } from "#/components/ui/data-grid/cells";
import { Input } from "#/components/ui/input";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "#/components/ui/sheet";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { ExternalLink, FileDown } from "#/icons";
import { formatMoney, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import {
    type SalesInvoice,
    type SalesInvoiceLink,
    type SalesInvoiceSendResult,
    useSalesInvoice,
    useSendSalesInvoice,
} from "#/lib/queries/sales-invoices";
import { routes } from "#/lib/routes";
import { SheetBackButton, SheetLoading, SheetNotFound, useCloseSheet } from "#/lib/sheets";

import { normalizePhoneInput } from "../editor/customer-card";
import { useBlockerText, WithReason } from "../editor/editor-parts";
import { formFromInvoice, sendBlocker, warningsByLine } from "../editor/sales-invoice-form";
import { useWarmInvoicePdf } from "../export/use-warm-invoice-pdf";
import { InvoiceGatewayWarning } from "../shared/gateway-warning";
import { invoiceTitle } from "../shared/invoice-display";
import { salesInvoicePdfSheet, salesInvoiceSendSheet } from "../shared/sheets-definition";

import { BALE_URL, isSmsSettled, SMS_POLL_FOR_MS, SMS_POLL_MS } from "./share";

/** Content of `?sheets=sales-invoices.send~<id>`: the recipient and the exact SMS, then the link to share (§6.4). */
export function SendSheet(): ReactNode {
    const params = salesInvoiceSendSheet.useParams();
    const query = useSalesInvoice(params?.id ?? null);
    const [result, setResult] = useState<SalesInvoiceSendResult | null>(null);
    if (query.isError && proxyErrorStatus(query.error) === 404) return <SheetNotFound />;
    if (query.data === undefined) return <SheetLoading />;
    const invoice = query.data;
    return (
        <>
            <SendHeader invoice={invoice} sent={result !== null} />
            {result === null || result.link === null ? (
                <SendForm invoice={invoice} onSent={setResult} />
            ) : (
                <SentPanel
                    invoice={invoice}
                    link={result.link}
                    sms={result.sms}
                    refetch={() => void query.refetch()}
                    onAgain={() => setResult(null)}
                />
            )}
        </>
    );
}

function SendHeader({ invoice, sent }: { invoice: SalesInvoice; sent: boolean }) {
    const t = useTranslations("SalesInvoices");
    const locale = useLocale() as Locale;
    return (
        <SheetHeader>
            <div className="flex min-w-0 items-center gap-1">
                <SheetBackButton />
                <SheetTitle>{t(sent ? "send.sentTitle" : "send.title")}</SheetTitle>
            </div>
            <SheetDescription>
                {invoiceTitle(invoice, t as never, locale)} · {formatMoney(invoice.grand_total, locale)}
            </SheetDescription>
        </SheetHeader>
    );
}

function SendForm({ invoice, onSent }: { invoice: SalesInvoice; onSent: (result: SalesInvoiceSendResult) => void }) {
    const t = useTranslations("SalesInvoices.send");
    const locale = useLocale() as Locale;
    const close = useCloseSheet();
    const blockerText = useBlockerText();
    const send = useSendSalesInvoice();
    const smsAvailable = !invoice.warnings.some((warning) => warning.code === "sms_unavailable");
    const [phone, setPhone] = useState(() => normalizePhoneInput(invoice.sms_recipient ?? invoice.buyer.phone ?? ""));
    const [sms, setSms] = useState(smsAvailable);
    const [saveProfile, setSaveProfile] = useState(true);
    const withSms = sms && smsAvailable;
    const phoneOk = normalizeIranianMobile(phone) !== null;
    const phoneError = withSms && phone !== "" && !phoneOk ? t("phoneInvalid") : undefined;

    const blocker = sendBlocker(formFromInvoice(invoice), {
        paying: invoice.state === "paying",
        warnings: warningsByLine(invoice),
    });
    const reason = ((): string | null => {
        if (invoice.state === "paid" || invoice.state === "cancelled" || invoice.state === "expired") {
            return t(`closed.${invoice.state}`);
        }
        if (blocker !== null) return blockerText(blocker);
        return withSms && !phoneOk ? t("phoneNeeded") : null;
    })();

    const submit = () =>
        send.mutate(
            {
                id: invoice.id,
                body: {
                    sms: withSms,
                    phone: phoneOk ? phone : undefined,
                    ...(invoice.status === "draft" ? { save_buyer_profile: saveProfile } : {}),
                },
            },
            {
                onSuccess: onSent,
                onError: (error) =>
                    toast.add({
                        title: t("failed"),
                        description: proxyErrorMessage(error) ?? undefined,
                        timeout: 6000,
                        data: { tone: "error" },
                    }),
            },
        );

    return (
        <>
            <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
                <InvoiceGatewayWarning invoice={invoice} />
                <Field label={t("recipient")} htmlFor="invoice-send-phone" error={phoneError} hint={t("recipientHint")}>
                    <Input
                        id="invoice-send-phone"
                        type="tel"
                        inputMode="tel"
                        dir="ltr"
                        className="text-start tabular-nums"
                        value={locale === "fa" ? toPersianDigits(phone) : phone}
                        disabled={!withSms}
                        aria-invalid={phoneError !== undefined}
                        aria-describedby={fieldDescribedBy("invoice-send-phone", { error: phoneError, hint: true })}
                        onChange={(event) => setPhone(normalizePhoneInput(event.target.value))}
                    />
                </Field>
                <div className="flex flex-col gap-2">
                    <SettingRow
                        htmlFor="invoice-send-sms"
                        label={t("sms")}
                        control={
                            <WithReason reason={smsAvailable ? null : t("smsUnavailable")}>
                                <Switch
                                    id="invoice-send-sms"
                                    checked={withSms}
                                    disabled={!smsAvailable}
                                    onCheckedChange={(checked) => setSms(checked === true)}
                                />
                            </WithReason>
                        }
                    />
                    {smsAvailable ? null : (
                        <p className="text-meta text-muted-foreground">
                            {t("smsUnavailable")}.{" "}
                            <Link
                                href={`${routes.settings.group.generate({ group: "notifications" })}?tab=sms`}
                                className="text-link underline-offset-4 hover:underline"
                            >
                                {t("smsSettings")}
                            </Link>
                        </p>
                    )}
                    {withSms && invoice.sms_preview !== null ? <SmsPreview preview={invoice.sms_preview} /> : null}
                </div>
                {invoice.status === "draft" ? (
                    <SettingRow
                        htmlFor="invoice-send-profile"
                        label={t("saveProfile")}
                        hint={t("saveProfileHint")}
                        control={
                            <Switch
                                id="invoice-send-profile"
                                checked={saveProfile}
                                onCheckedChange={(checked) => setSaveProfile(checked === true)}
                            />
                        }
                    />
                ) : null}
            </div>
            <SheetFooter>
                <Button variant="outline" onClick={() => close({ discard: true })} disabled={send.isPending}>
                    {t("cancel")}
                </Button>
                <WithReason reason={reason}>
                    <Button
                        variant="primary"
                        onClick={submit}
                        disabled={reason !== null}
                        isLoading={send.isPending}
                        data-testid="invoice-send-submit"
                    >
                        {t(withSms ? "submit" : "submitLinkOnly")}
                    </Button>
                </WithReason>
            </SheetFooter>
        </>
    );
}

/** The SMS exactly as it goes out, with what it costs («۱۲۳ نویسه · ۲ پیامک»). */
export function SmsPreview({ preview }: { preview: NonNullable<SalesInvoice["sms_preview"]> }) {
    const t = useTranslations("SalesInvoices.send");
    const locale = useLocale() as Locale;
    return (
        <figure className="flex flex-col gap-1.5" data-testid="sms-preview">
            <blockquote className="whitespace-pre-line text-start [unicode-bidi:plaintext] break-words rounded-lg bg-inset px-3 py-2.5 text-foreground text-ui leading-6">
                {preview.text}
            </blockquote>
            <figcaption className="text-meta text-muted-foreground tabular-nums">
                {t("characters", { count: formatNumber(preview.characters, locale) })} ·{" "}
                {t("parts", { count: formatNumber(preview.parts, locale) })}
                {preview.exact ? null : ` · ${t("notExact")}`}
            </figcaption>
        </figure>
    );
}

const SMS_TONE: Record<NonNullable<SalesInvoice["last_sms"]>["status"], StatusTone> = {
    queued: "neutral",
    sent: "info",
    delivered: "success",
    failed: "danger",
    suppressed: "warning",
};

/** The delivery state of the last SMS, with the reason of a failed one. */
export function SmsStatus({ sms }: { sms: NonNullable<SalesInvoice["last_sms"]> }) {
    const t = useTranslations("SalesInvoices.smsStatus");
    const known = sms.error_code !== null && t.has(`errors.${sms.error_code}` as never);
    return (
        <span className="inline-flex flex-wrap items-center gap-2 text-ui">
            <StatusBadge tone={SMS_TONE[sms.status]}>{t(sms.status)}</StatusBadge>
            {sms.status === "failed" ? (
                <span className="text-muted-foreground">
                    {known ? t(`errors.${sms.error_code}` as never) : t("errors.unknown")}
                </span>
            ) : null}
        </span>
    );
}

function SentPanel({
    invoice,
    link,
    sms,
    refetch,
    onAgain,
}: {
    invoice: SalesInvoice;
    link: SalesInvoiceLink;
    sms: SalesInvoiceSendResult["sms"];
    refetch: () => void;
    onAgain: () => void;
}) {
    const t = useTranslations("SalesInvoices.send");
    const actionsT = useTranslations("SalesInvoices.actions");
    const close = useCloseSheet();
    const openPdf = salesInvoicePdfSheet.useOpen();
    const warmPdf = useWarmInvoicePdf(invoice);
    const texted = "delivery_id" in sms;
    const settled = isSmsSettled(invoice.last_sms);

    /** Watches the delivery for a minute; a provider's report can arrive seconds after the send. */
    useSmsPolling(texted && !settled, refetch);

    return (
        <>
            <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4" data-testid="invoice-sent">
                <CopyField value={link.url} label={t("link")} copyLabel={actionsT("copyLink")} />
                <ShareRow link={link} />
                <div className="flex flex-col gap-2">
                    <span className="font-medium text-foreground text-ui">{t("smsState")}</span>
                    {texted && invoice.last_sms !== null ? (
                        <span className="flex flex-wrap items-center justify-between gap-2">
                            <SmsStatus sms={invoice.last_sms} />
                            <Button type="button" variant="ghost" size="sm" onClick={onAgain}>
                                {actionsT("resend")}
                            </Button>
                        </span>
                    ) : (
                        <p className="text-muted-foreground text-ui">
                            {t(`noSms.${"reason" in sms ? sms.reason : "not_requested"}`)}
                        </p>
                    )}
                </div>
                <Button
                    type="button"
                    variant="outline"
                    className="self-start"
                    onPointerEnter={warmPdf}
                    onFocus={warmPdf}
                    onClick={() => openPdf({ id: invoice.id })}
                >
                    <FileDown aria-hidden="true" />
                    {actionsT("exportPdf")}
                </Button>
            </div>
            <SheetFooter>
                <Button variant="primary" onClick={() => close({ discard: true })}>
                    {t("done")}
                </Button>
            </SheetFooter>
        </>
    );
}

function useSmsPolling(active: boolean, refetch: () => void): void {
    useEffect(() => {
        if (!active) return;
        const until = Date.now() + SMS_POLL_FOR_MS;
        const timer = setInterval(() => {
            if (Date.now() > until) clearInterval(timer);
            else refetch();
        }, SMS_POLL_MS);
        return () => clearInterval(timer);
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- `refetch` is a new closure each render; restarting on it would never let the minute run out
    }, [active]);
}

/** WhatsApp and Telegram open with the text filled in; Bale gets it on the clipboard; phones add the system sheet. */
function ShareRow({ link }: { link: SalesInvoiceLink }) {
    const t = useTranslations("SalesInvoices.send");
    const copy = useCopyToClipboard();
    const { share } = link;
    const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
    return (
        <div className="flex flex-col gap-2">
            <span className="font-medium text-foreground text-ui">{t("share")}</span>
            <div className="flex flex-wrap gap-2">
                <Button
                    variant="outline"
                    size="sm"
                    render={<Anchor href={share.whatsapp_url} target="_blank" rel="noreferrer" />}
                >
                    <ProviderLogo code="whatsapp" size="xs" />
                    {t("whatsapp")}
                </Button>
                <Button
                    variant="outline"
                    size="sm"
                    render={<Anchor href={share.telegram_url} target="_blank" rel="noreferrer" />}
                >
                    <ProviderLogo code="telegram" size="xs" />
                    {t("telegram")}
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                        void copy(share.message);
                        window.open(BALE_URL, "_blank", "noreferrer");
                    }}
                >
                    <ProviderLogo code="bale" size="xs" />
                    {t("bale")}
                </Button>
                {canShare ? (
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void navigator.share({ text: share.message }).catch(() => undefined)}
                    >
                        <ExternalLink aria-hidden="true" />
                        {t("systemShare")}
                    </Button>
                ) : null}
            </div>
            <p className="text-meta text-muted-foreground">{t("baleHint")}</p>
        </div>
    );
}
