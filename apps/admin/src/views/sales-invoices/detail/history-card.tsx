"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { ActivityFeed, type ActivityItem } from "#/components/record/activity-feed";
import { RecordCard } from "#/components/record/record-card";
import { Button } from "#/components/ui/button";
import { formatMoney } from "#/lib/format";
import { type SalesInvoice, type SalesInvoiceEvent, useSalesInvoiceEvents } from "#/lib/queries/sales-invoices";

import { salesInvoiceVersionSheet } from "../shared/sheets-definition";

import { historyRows, payFailureKey, updateSummary } from "./history";

const TONE: Partial<Record<SalesInvoiceEvent["type"], ActivityItem["tone"]>> = {
    sent: "info",
    resent: "info",
    renewed: "info",
    paid: "success",
    converted: "success",
    pay_failed: "danger",
    pay_blocked_stock: "warning",
    cancelled: "warning",
};

/** «تاریخچه»: who did what, newest first; an edit opens the version the customer had. */
export function InvoiceHistoryCard({ invoice }: { invoice: SalesInvoice }) {
    const t = useTranslations("SalesInvoices.history");
    const changedT = useTranslations("SalesInvoices.changed");
    const reasonT = useTranslations("SalesInvoices.payment.reasons");
    const locale = useLocale() as Locale;
    /** Views and payments do not move `updated_at` alone, so the state and the counts refresh the feed too. */
    const stamp = [invoice.updated_at, invoice.state, invoice.view.count].join("|");
    const { data: events, isPending } = useSalesInvoiceEvents(invoice.id, stamp);
    const openVersion = salesInvoiceVersionSheet.useOpen();

    const items = useMemo<ActivityItem[]>(() => {
        const body = (event: SalesInvoiceEvent) => {
            if (event.type === "updated") {
                const { fields, grandTotal } = updateSummary(event.payload);
                return (
                    <span className="flex flex-col items-start gap-0.5">
                        {fields.length === 0 ? null : <span>{fields.map((field) => changedT(field)).join("، ")}</span>}
                        {grandTotal === null ? null : (
                            <span className="tabular-nums">
                                {t("total", {
                                    before: formatMoney(grandTotal[0], locale),
                                    after: formatMoney(grandTotal[1], locale),
                                })}
                            </span>
                        )}
                        {event.version > 1 ? (
                            <Button
                                type="button"
                                variant="link"
                                size="sm"
                                className="h-auto px-0"
                                onClick={() => openVersion({ id: invoice.id, version: event.version - 1 })}
                            >
                                {t("openVersion")}
                            </Button>
                        ) : null}
                    </span>
                );
            }
            if (event.type === "pay_failed") return reasonT(payFailureKey(event.payload.reason));
            if (event.type === "cancelled" && typeof event.payload.reason === "string") return event.payload.reason;
            return undefined;
        };
        return historyRows(events ?? [], invoice).map((row) =>
            row.kind === "expired"
                ? {
                      id: "expired",
                      at: row.at,
                      actor: { kind: "system" },
                      kind: "expired",
                      title: t("expired"),
                      tone: "warning",
                  }
                : {
                      id: row.event.id,
                      at: row.at,
                      actor: actorOf(row.event, t("ai")),
                      kind: row.event.type,
                      title: t(`types.${row.event.type}`),
                      body: body(row.event),
                      tone: TONE[row.event.type] ?? "neutral",
                  },
        );
    }, [events, invoice, t, changedT, reasonT, locale, openVersion]);

    return (
        <RecordCard title={t("title")}>
            <ActivityFeed items={items} isLoading={isPending} initialCount={12} emptyText={t("empty")} />
        </RecordCard>
    );
}

function actorOf(event: SalesInvoiceEvent, ai: string): ActivityItem["actor"] {
    const { kind, name } = event.actor;
    if (kind === "ai") return { kind: "user", name: name === null ? ai : `${name} (${ai})` };
    if (kind === "member") return { kind: "user", name };
    return { kind: kind === "customer" ? "customer" : "system" };
}
