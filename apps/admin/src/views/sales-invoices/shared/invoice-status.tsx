"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { StatusBadge } from "#/components/StatusBadge";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { Eye } from "#/icons";
import { formatDateTime, formatNumber } from "#/lib/format";
import type { SalesInvoiceState, SalesInvoiceSummary } from "#/lib/queries/sales-invoices";

import { INVOICE_STATE_TONE, pillState } from "./invoice-display";

/**
 * The document's status pill, plus «در حال پرداخت» while the customer is at the gateway and
 * «بازپرداخت‌شده» once a paid document's order was refunded.
 */
export function InvoiceStatusBadges({ state, refunded }: { state: SalesInvoiceState; refunded: boolean }) {
    const t = useTranslations("SalesInvoices.status");
    const shown = pillState(state);
    return (
        <>
            <StatusBadge tone={INVOICE_STATE_TONE[shown]}>{t(shown)}</StatusBadge>
            {state === "paying" && (
                <StatusBadge tone="warning" dot={false}>
                    {t("paying")}
                </StatusBadge>
            )}
            {refunded && (
                <StatusBadge tone="neutral" dot={false}>
                    {t("refunded")}
                </StatusBadge>
            )}
        </>
    );
}

/** The «دیده‌شده» eye of a list row; the tooltip says when the customer last looked. */
export function InvoiceSeenMark({ view, locale }: { view: SalesInvoiceSummary["view"]; locale: Locale }) {
    const t = useTranslations("SalesInvoices.seen");
    if (view.count === 0 || view.last_viewed_at === null) return null;
    const label = t("tooltip", { count: formatNumber(view.count, locale), at: formatDateTime(view.last_viewed_at, locale) });
    return (
        <Tooltip>
            <TooltipTrigger render={<span className="inline-flex shrink-0 text-muted-foreground" />}>
                <Eye className="size-4" aria-hidden="true" />
                <span className="sr-only">{label}</span>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    );
}
