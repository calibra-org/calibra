"use client";

import type { Locale } from "@raayti/shared/i18n";
import { Bell, FileText, Mail, ShoppingBag, UserCog } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { EmptyState } from "#/components/empty-state";
import { OrderStatusBadge } from "#/components/OrderStatusBadge";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { formatMoney, formatOrderNumber, formatRelativeTime } from "#/lib/format";
import { useCustomerTimeline } from "#/lib/queries/customers";
import type { AdminCustomerTimelineEntry, MoneyMinor, OrderStatus } from "#/lib/types";

const ORDER_STATUSES: readonly OrderStatus[] = [
    "draft",
    "pending",
    "on_hold",
    "processing",
    "completed",
    "cancelled",
    "refunded",
    "failed",
];

function isOrderStatus(value: string): value is OrderStatus {
    return (ORDER_STATUSES as readonly string[]).includes(value);
}

const KINDS: AdminCustomerTimelineEntry["kind"][] = ["order", "note", "status", "marketing", "impersonation"];

function iconForKind(kind: AdminCustomerTimelineEntry["kind"]) {
    switch (kind) {
        case "order":
            return ShoppingBag;
        case "note":
            return FileText;
        case "status":
            return UserCog;
        case "marketing":
            return Mail;
        case "impersonation":
            return Bell;
    }
}

type DetailT = ReturnType<typeof useTranslations>;

/**
 * Renders a one-line, locale-aware summary for one timeline row's payload. Falls back to the raw
 * JSON only when the kind is unknown — every known kind has a tailored line that reads naturally
 * in both fa and en.
 */
function describePayload(entry: AdminCustomerTimelineEntry, locale: Locale, t: DetailT): React.ReactNode {
    const p = entry.payload;
    if (entry.kind === "order") {
        const rawNumber = Number(p.number ?? p.order_id ?? Number.NaN);
        const number = Number.isFinite(rawNumber) ? formatOrderNumber(rawNumber, locale) : String(p.number ?? "");
        const total = Number(p.grand_total_minor ?? 0) as MoneyMinor;
        const status = String(p.status ?? "");
        return (
            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                <bdi>{t("timelineSection.order.summary", { number })}</bdi>
                <bdi className="tabular-nums">{formatMoney(total, locale)}</bdi>
                {isOrderStatus(status) ? <OrderStatusBadge status={status} /> : null}
            </span>
        );
    }
    if (entry.kind === "note") {
        return <span className="whitespace-pre-wrap break-words">{String(p.body ?? "")}</span>;
    }
    if (entry.kind === "status") {
        const from = p.from === null || p.from === undefined ? "—" : String(p.from);
        const to = String(p.to ?? "");
        const reason = p.reason !== null && p.reason !== undefined && p.reason !== "" ? String(p.reason) : null;
        return reason
            ? t("timelineSection.status.summaryWithReason", { from, to, reason })
            : t("timelineSection.status.summary", { from, to });
    }
    if (entry.kind === "marketing") {
        const channel = String(p.channel ?? "");
        const opt = p.opt_in === true;
        const onOff = opt ? t("channelEnabled") : t("channelDisabled");
        return t("timelineSection.marketing.summary", { channel, onOff });
    }
    if (entry.kind === "impersonation") {
        return t("timelineSection.impersonation.summary");
    }
    return <code className="text-meta">{JSON.stringify(p)}</code>;
}

interface TimelineCardProps {
    customerId: number;
    locale: Locale;
}

/**
 * Pulls its own `useTranslations` instead of accepting a `t` prop. The descriptions take ICU
 * placeholders ({number}, {total}, {from}, …) and next-intl's narrowed `t` type doesn't survive
 * being threaded through a `(key, values?) => string` prop — the values argument would be dropped
 * silently at runtime.
 */
export function TimelineCard({ customerId, locale }: TimelineCardProps) {
    const t = useTranslations("Customers.detail");
    const [filter, setFilter] = useState<AdminCustomerTimelineEntry["kind"] | null>(null);
    const tShared = useTranslations("EmptyState");
    const types = filter === null ? [] : [filter];
    const { data: rows = [] } = useCustomerTimeline(customerId, types);

    return (
        <div className="flex flex-col gap-3 text-ui">
            <div className="flex flex-wrap items-center gap-1">
                <Button type="button" variant={filter === null ? "secondary" : "ghost"} size="sm" onClick={() => setFilter(null)}>
                    {t("timelineSection.filter.all")}
                </Button>
                {KINDS.map((kind) => (
                    <Button
                        type="button"
                        key={kind}
                        variant={filter === kind ? "secondary" : "ghost"}
                        size="sm"
                        onClick={() => setFilter(kind)}
                    >
                        {t(`timelineSection.kind.${kind}` as never)}
                    </Button>
                ))}
            </div>
            <ul className="flex flex-col gap-2">
                {rows.length === 0 ? (
                    <li>
                        <EmptyState
                            intent={filter === null ? "first-use" : "no-results"}
                            illustration="activity"
                            title={t(filter === null ? "timelineSection.empty" : "timelineSection.emptyFiltered")}
                            action={filter === null ? undefined : { label: tShared("showAll"), onClick: () => setFilter(null) }}
                        />
                    </li>
                ) : null}
                {rows.map((row) => {
                    const Icon = iconForKind(row.kind);
                    const stableKey = `${row.kind}:${row.occurredAt}:${JSON.stringify(row.payload)}`;
                    return (
                        <li key={stableKey} className="flex items-start gap-3 rounded-md border bg-inset p-3">
                            <span className="mt-0.5 grid size-7 place-items-center rounded-full bg-inset ring-1 ring-border">
                                <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />
                            </span>
                            <div className="flex min-w-0 flex-1 flex-col gap-1">
                                <div className="flex items-center justify-between gap-2">
                                    <Badge variant="outline" className="text-meta">
                                        {t(`timelineSection.kind.${row.kind}` as never)}
                                    </Badge>
                                    <span className="text-muted-foreground text-meta">
                                        {formatRelativeTime(row.occurredAt, locale)}
                                    </span>
                                </div>
                                <div className="text-foreground text-ui">{describePayload(row, locale, t)}</div>
                                {row.actor !== null && <span className="text-muted-foreground text-meta">{row.actor.email}</span>}
                            </div>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
