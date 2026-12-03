"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { PaymentStatusBadge } from "#/components/PaymentStatusBadge";
import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordCard } from "#/components/record/record-card";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { ProviderLogo, providerName } from "#/components/ui/provider-logo";
import { Skeleton } from "#/components/ui/skeleton";
import { Undo2 } from "#/icons";
import { formatDateTime, formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { attemptDisplayStatus } from "#/lib/payment-status";
import { type OrderRefundRow, useOrderRefunds } from "#/lib/queries/orders";
import { type OrderPaymentAttempt, useOrderPaymentAttempts } from "#/lib/queries/payments";
import type { AdminOrder } from "#/lib/types";

import { paymentKind } from "../shared/order-actions";
import { type LooseT, paymentMethodName, refundReasonText } from "../shared/order-labels";

const ATTEMPT_TONE: Record<string, StatusTone> = {
    initiated: "neutral",
    awaiting_callback: "warning",
    verified: "success",
    accepted: "neutral",
    failed: "danger",
    cancelled: "neutral",
    refunded: "info",
};

interface PaymentCardProps {
    order: AdminOrder;
    /** Opens the refund dialog; `undefined` when nothing is refundable. */
    onRefund?: () => void;
}

/**
 * «پرداخت» (`docs/detail-pages.md` §3.3 (5)): the method and the money state, each payment attempt
 * (PSP reference, card, time; an offline attempt's time reads «ثبت در تسویه», never «زمان پرداخت»),
 * the reference of a hand-confirmed payment, and every refund with who issued it and what the gateway
 * did with it. «بازگشت وجه» sits in the card header while something is refundable.
 */
export function PaymentCard({ order, onRefund }: PaymentCardProps) {
    const t = useTranslations("Orders.record.payment");
    const locale = useLocale() as Locale;
    const { data: attempts = [], isPending } = useOrderPaymentAttempts(order.id);
    const { data: refundsData } = useOrderRefunds(order.id);
    const refunds = refundsData?.data ?? [];
    const name = paymentMethodName(order, locale);

    return (
        <RecordCard
            id="order-payment"
            title={t("title")}
            action={
                onRefund === undefined ? undefined : (
                    <Button type="button" variant="ghost" size="sm" onClick={onRefund} data-testid="open-refund">
                        <Undo2 aria-hidden="true" />
                        {t("refund")}
                    </Button>
                )
            }
        >
            <KeyValueList>
                <KeyValue
                    label={t("method")}
                    value={
                        name === "" ? null : (
                            <span className="inline-flex items-center gap-2">
                                <ProviderLogo code={order.paymentMethodCode} size="sm" name={name} />
                                {name}
                            </span>
                        )
                    }
                />
                <KeyValue
                    label={t("status")}
                    value={
                        <span data-testid="payment-status" className="inline-flex">
                            <PaymentStatusBadge status={order.paymentStatus} variant="short" />
                        </span>
                    }
                />
                {order.manualPayment !== null && order.manualPayment.reference !== null && (
                    <KeyValue
                        label={t("manualReference")}
                        value={<bdi dir="ltr">{order.manualPayment.reference}</bdi>}
                        copy={order.manualPayment.reference}
                    />
                )}
                {order.manualPayment !== null && (order.manualPayment.paidAt ?? order.manualPayment.recordedAt) !== null && (
                    <KeyValue
                        label={t("manualPaidAt")}
                        value={formatDateTime((order.manualPayment.paidAt ?? order.manualPayment.recordedAt) as string, locale)}
                    />
                )}
            </KeyValueList>

            <section className="flex flex-col gap-2" aria-label={t("attempts")}>
                <h3 className="font-medium text-meta text-muted-foreground">{t("attempts")}</h3>
                {isPending ? (
                    <Skeleton className="h-12 w-full" />
                ) : attempts.length === 0 ? (
                    <p className="text-muted-foreground text-ui">{t("noAttempts")}</p>
                ) : (
                    <ul className="flex flex-col divide-y divide-border-subtle rounded-md bg-inset px-3">
                        {attempts.map((attempt) => (
                            <AttemptRow key={attempt.id} attempt={attempt} locale={locale} />
                        ))}
                    </ul>
                )}
            </section>

            {refunds.length > 0 && (
                <section className="flex flex-col gap-2" aria-label={t("refunds")}>
                    <h3 className="font-medium text-meta text-muted-foreground">{t("refunds")}</h3>
                    <ul className="flex flex-col divide-y divide-border-subtle rounded-md bg-inset px-3" data-testid="refunds">
                        {refunds.map((refund) => (
                            <RefundRow key={refund.id} refund={refund} order={order} locale={locale} />
                        ))}
                    </ul>
                </section>
            )}
        </RecordCard>
    );
}

function AttemptRow({ attempt, locale }: { attempt: OrderPaymentAttempt; locale: Locale }) {
    const t = useTranslations("Orders.record.payment");
    const tStatus = useTranslations("Orders.detail.paymentsCard");
    const status = attemptDisplayStatus(attempt);
    const statusLabel = tStatus.has(`status.${status}`) ? tStatus(`status.${status}` as never) : status;
    const offline = status === "accepted";
    const facts = [
        attempt.reference_id ? (
            <span key="ref">
                {t("reference")} <bdi dir="ltr">{attempt.reference_id}</bdi>
            </span>
        ) : null,
        attempt.card_pan_masked ? (
            <span key="card">
                {t("card")} <bdi dir="ltr">{attempt.card_pan_masked}</bdi>
            </span>
        ) : null,
        attempt.verified_at ? (
            <span key="time">
                {offline ? t("settledAt") : t("paidAt")} {formatDateTime(attempt.verified_at, locale)}
            </span>
        ) : attempt.initiated_at ? (
            <span key="time">
                {t("startedAt")} {formatDateTime(attempt.initiated_at, locale)}
            </span>
        ) : null,
        attempt.error_code ? (
            <span key="error" className="text-danger">
                {attempt.error_message || attempt.error_code}
            </span>
        ) : null,
    ].filter((node) => node !== null);
    return (
        <li className="flex flex-col gap-1 py-2.5" data-testid="payment-attempt">
            <div className="flex items-center justify-between gap-3">
                <span className="inline-flex min-w-0 items-center gap-2 text-ui">
                    <ProviderLogo code={attempt.gateway_code ?? null} size="xs" name={attempt.gateway_code ?? ""} />
                    <span className="tabular-nums">{formatMoney(attempt.amount_minor, locale)}</span>
                </span>
                <StatusBadge tone={ATTEMPT_TONE[status] ?? "neutral"}>{statusLabel}</StatusBadge>
            </div>
            {facts.length > 0 && <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-meta text-muted-foreground">{facts}</p>}
        </li>
    );
}

function RefundRow({ refund, order, locale }: { refund: OrderRefundRow; order: AdminOrder; locale: Locale }) {
    const t = useTranslations("Orders.record.payment");
    const tReason = useTranslations("Orders.record.reasons");
    const gateway = providerName(order.paymentMethodCode, locale) ?? paymentMethodName(order, locale);
    const lineCount = (refund.line_items ?? []).reduce((sum, line) => sum + line.quantity, 0);
    const kind = paymentKind(order.paymentMethodCode);
    const result =
        kind !== "online" || refund.gateway_refund === null || refund.gateway_refund === undefined
            ? kind !== "online"
                ? t("refundManual")
                : null
            : refund.gateway_refund.ok
              ? t("refundPspOk", { gateway })
              : t("refundPspFailed", { gateway });
    const who = refund.refunded_by?.name ? t("by", { name: refund.refunded_by.name }) : null;
    return (
        <li className="flex flex-col gap-1 py-2.5" data-testid="refund-row">
            <div className="flex items-center justify-between gap-3 text-ui">
                <span>{t("refundNumber", { number: formatOrderNumber(refund.refund_number, locale) })}</span>
                <span className="font-medium tabular-nums">{formatMoney(refund.amount_minor, locale)}</span>
            </div>
            <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-meta text-muted-foreground">
                {lineCount > 0 && <span>{t("refundLines", { count: formatNumber(lineCount, locale) })}</span>}
                {refund.restock_requested && lineCount > 0 && <span>{t("restocked")}</span>}
                {refund.reason && <span>{refundReasonText(refund.reason, tReason as unknown as LooseT, locale)}</span>}
                {who && <span>{who}</span>}
                {refund.processed_at && <span>{formatDateTime(refund.processed_at, locale)}</span>}
            </p>
            {result !== null && (
                <p
                    className={
                        refund.gateway_refund?.ok === false && kind === "online"
                            ? "text-meta text-warning"
                            : "text-meta text-muted-foreground"
                    }
                >
                    {result}
                </p>
            )}
        </li>
    );
}
