"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { OrderStatusBadge } from "#/components/OrderStatusBadge";
import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordCard } from "#/components/record/record-card";
import { ProviderLogo, providerName } from "#/components/ui/provider-logo";
import { formatDateTime, formatOrderNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import type { SalesInvoice } from "#/lib/queries/sales-invoices";
import { routes } from "#/lib/routes";
import type { OrderStatus } from "#/lib/types";

import { SmsStatus } from "../send/send-sheet";

import { payFailureKey } from "./history";

/** «وضعیت پرداخت»: where the money stands, the last attempt, the order it became, and the last SMS. */
export function InvoicePaymentCard({ invoice }: { invoice: SalesInvoice }) {
    const t = useTranslations("SalesInvoices.payment");
    const locale = useLocale() as Locale;
    const { payment, order } = invoice;
    const gateway = payment?.gateway_code ?? null;
    return (
        <RecordCard title={t("title")}>
            <p className="text-foreground text-ui">{t(sentence(invoice))}</p>
            <KeyValueList>
                {attemptFailed(invoice) && invoice.state !== "paid" ? (
                    <KeyValue label={t("lastAttempt")} value={t(`reasons.${payFailureKey(payment?.reason)}`)} />
                ) : null}
                {gateway === null ? null : (
                    <KeyValue
                        label={t("gateway")}
                        value={
                            <span className="inline-flex items-center gap-1.5">
                                <ProviderLogo code={gateway} size="xs" />
                                {providerName(gateway, locale) ?? gateway}
                            </span>
                        }
                    />
                )}
                {invoice.paid_at === null ? null : (
                    <KeyValue label={t("paidAt")} value={formatDateTime(invoice.paid_at, locale)} />
                )}
                {order === null ? null : (
                    <KeyValue
                        label={t("order")}
                        value={
                            <span className="inline-flex flex-wrap items-center gap-2">
                                <Link
                                    href={routes.orders.detail.generate({ id: order.id }) as never}
                                    className="font-medium text-link underline-offset-4 hover:underline"
                                >
                                    #{formatOrderNumber(order.number, locale)}
                                </Link>
                                <OrderStatusBadge status={order.status as OrderStatus} />
                            </span>
                        }
                    />
                )}
                {invoice.last_sms === null ? null : <KeyValue label={t("sms")} value={<SmsStatus sms={invoice.last_sms} />} />}
                {invoice.cancel_reason === null ? null : (
                    <KeyValue label={t("cancelReason")} value={<bdi>{invoice.cancel_reason}</bdi>} />
                )}
            </KeyValueList>
        </RecordCard>
    );
}

/** The last attempt ended unpaid: refused, or cancelled at the bank. */
function attemptFailed({ payment }: SalesInvoice): boolean {
    return payment?.status === "failed" || payment?.status === "cancelled";
}

/** The one sentence the card opens with, as a key under `SalesInvoices.payment`. */
function sentence(invoice: SalesInvoice): string {
    if (invoice.state === "open") return attemptFailed(invoice) ? "state.failed" : "state.waiting";
    return `state.${invoice.state}`;
}
