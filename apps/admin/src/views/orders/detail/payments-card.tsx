"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { EmptyState } from "#/components/empty-state";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { ProviderLogo, providerName } from "#/components/ui/provider-logo";
import { formatDateTime, formatMoney } from "#/lib/format";
import { attemptDisplayStatus } from "#/lib/payment-status";
import { type OrderPaymentAttempt, useOrderPaymentAttempts } from "#/lib/queries/payments";
import type { AdminOrder } from "#/lib/types";

interface PaymentsCardProps {
    order: AdminOrder;
    locale: Locale;
}

const STATUS_TONE: Record<string, StatusTone> = {
    initiated: "neutral",
    awaiting_callback: "warning",
    verified: "success",
    accepted: "neutral",
    failed: "danger",
    cancelled: "neutral",
    refunded: "info",
};

/**
 * The order's payment attempts as the payment engine recorded them: status, amount, the PSP
 * authority, and — once verified — the bank reference id and masked card number. Read-only; the
 * engine and `payments:reconcile` are the only writers.
 */
export function PaymentsCard({ order, locale }: PaymentsCardProps) {
    const t = useTranslations("Orders.detail.paymentsCard");
    const { data: attempts, isPending } = useOrderPaymentAttempts(order.id);

    if (isPending) return <p className="text-muted-foreground text-ui">…</p>;
    if (!attempts || attempts.length === 0) return <EmptyState illustration="payments" title={t("empty")} />;

    return (
        <ul className="flex flex-col gap-3">
            {attempts.map((attempt) => (
                <AttemptRow key={attempt.id} attempt={attempt} locale={locale} />
            ))}
        </ul>
    );
}

function AttemptRow({ attempt, locale }: { attempt: OrderPaymentAttempt; locale: Locale }) {
    const t = useTranslations("Orders.detail.paymentsCard");
    const status = attemptDisplayStatus(attempt);
    const statusLabel = t.has(`status.${status}`) ? t(`status.${status}` as never) : status;
    const rows: Array<{ key: string; label: string; value: string; mono?: boolean }> = [
        { key: "amount", label: t("amount"), value: formatMoney(attempt.amount_minor, locale) },
    ];
    if (attempt.gateway_authority)
        rows.push({ key: "authority", label: t("authority"), value: attempt.gateway_authority, mono: true });
    if (attempt.reference_id) rows.push({ key: "reference", label: t("reference"), value: attempt.reference_id, mono: true });
    if (attempt.card_pan_masked) rows.push({ key: "card", label: t("card"), value: attempt.card_pan_masked, mono: true });
    if (attempt.initiated_at)
        rows.push({ key: "initiated", label: t("initiatedAt"), value: formatDateTime(attempt.initiated_at, locale) });
    if (attempt.verified_at)
        rows.push({ key: "verified", label: t("verifiedAt"), value: formatDateTime(attempt.verified_at, locale) });
    if (attempt.error_code) rows.push({ key: "error", label: t("error"), value: attempt.error_code, mono: true });

    return (
        <li className="flex flex-col gap-2 rounded-md border border-border p-3 text-ui" data-testid="payment-attempt">
            <div className="flex items-center justify-between gap-2">
                {attempt.gateway_code ? (
                    <span className="inline-flex min-w-0 items-center gap-2 font-medium text-ui">
                        <ProviderLogo code={attempt.gateway_code} size="md" name={attempt.gateway_code} />
                        <span className="truncate">{providerName(attempt.gateway_code, locale) ?? attempt.gateway_code}</span>
                    </span>
                ) : (
                    <span className="font-medium font-mono text-meta">—</span>
                )}
                <StatusBadge tone={STATUS_TONE[status] ?? "neutral"}>{statusLabel}</StatusBadge>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                {rows.map((row) => (
                    <div key={row.key} className="contents">
                        <dt className="text-muted-foreground text-meta">{row.label}</dt>
                        <dd
                            className={row.mono ? "truncate text-end font-mono text-meta" : "text-end text-meta"}
                            dir={row.mono ? "ltr" : undefined}
                        >
                            {row.value}
                        </dd>
                    </div>
                ))}
            </dl>
        </li>
    );
}
