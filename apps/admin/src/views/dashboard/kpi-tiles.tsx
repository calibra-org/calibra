"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { StatCard } from "#/components/StatCard";
import { StatusBadge } from "#/components/StatusBadge";
import { Skeleton } from "#/components/ui/skeleton";
import { ReceiptText, Truck, UserPlus, Wallet } from "#/icons";
import { formatNumber } from "#/lib/format";
import type { DashboardSummary } from "#/lib/queries/dashboard";

import { Sparkline } from "./sparkline";
import { useCompactMoney } from "./use-compact-money";

type Delta = DashboardSummary["kpis"]["orders_today"];

const LOADING_FOOT = <Skeleton className="h-3 w-24" />;
const LOADING_CHART = <Skeleton className="h-6 w-[72px]" />;

/**
 * The four KPI tiles (prototype `.kpi`): today's orders and revenue against yesterday, the
 * fulfilment queue with its overdue chip, and today's new customers against the same day last
 * week, each with a sparkline of the window. Equal-width tiles that wrap on their own width
 * (spec §6.5). Loading keeps the final shape: label and icon stay, the value, delta and line are
 * skeletons of their own size.
 */
export function KpiTiles({ summary, isError }: { summary: DashboardSummary | undefined; isError: boolean }) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Dashboard.kpi");
    const money = useCompactMoney();
    const loading = summary === undefined && !isError;
    const kpis = summary?.kpis;
    const revenue = kpis ? money.parts(kpis.revenue_today.value) : null;

    /** The delta chip against `comparison`, or a quiet "—" when there was nothing to compare with. */
    const deltaOf = (delta: Delta | undefined, comparison: string) =>
        delta !== undefined && delta.change !== null ? { value: delta.change * 100, comparison } : undefined;
    const noDelta = (delta: Delta | undefined, comparison: string) =>
        delta !== undefined && delta.change === null ? (
            <span className="truncate text-faint">
                <span aria-hidden="true">—</span> {comparison}
            </span>
        ) : undefined;
    /** The queue's third line: a warning chip naming the overdue orders, else a quiet "all on time". */
    const overdueContext = () => {
        if (kpis === undefined) return undefined;
        if (kpis.awaiting_shipment.overdue === 0) return <span className="truncate text-faint">{t("onTime")}</span>;
        return (
            <StatusBadge tone="warning">
                {t("overdue", { count: formatNumber(kpis.awaiting_shipment.overdue, locale) })}
            </StatusBadge>
        );
    };
    const value = (n: number | undefined) => (n === undefined ? (isError ? "—" : "") : formatNumber(n, locale));

    return (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3" data-testid="dashboard-kpis">
            <StatCard
                label={t("ordersToday")}
                icon={ReceiptText}
                loading={loading}
                value={value(kpis?.orders_today.value)}
                delta={deltaOf(kpis?.orders_today, t("vsYesterday"))}
                context={loading ? LOADING_FOOT : noDelta(kpis?.orders_today, t("vsYesterday"))}
                chart={loading ? LOADING_CHART : <Sparkline values={kpis?.orders_today.series ?? []} />}
            />
            <StatCard
                label={t("revenueToday")}
                icon={Wallet}
                loading={loading}
                value={revenue === null ? value(undefined) : `${revenue.amount} ${revenue.unit}`}
                delta={deltaOf(kpis?.revenue_today, t("vsYesterday"))}
                context={loading ? LOADING_FOOT : noDelta(kpis?.revenue_today, t("vsYesterday"))}
                chart={loading ? LOADING_CHART : <Sparkline values={kpis?.revenue_today.series ?? []} />}
            />
            <StatCard
                label={t("awaitingShipment")}
                icon={Truck}
                loading={loading}
                value={value(kpis?.awaiting_shipment.value)}
                context={loading ? LOADING_FOOT : overdueContext()}
                chart={loading ? LOADING_CHART : <Sparkline values={kpis?.awaiting_shipment.series ?? []} muted />}
            />
            <StatCard
                label={t("newCustomers")}
                icon={UserPlus}
                loading={loading}
                value={value(kpis?.new_customers.value)}
                delta={deltaOf(kpis?.new_customers, t("vsLastWeek"))}
                context={loading ? LOADING_FOOT : noDelta(kpis?.new_customers, t("vsLastWeek"))}
                chart={loading ? LOADING_CHART : <Sparkline values={kpis?.new_customers.series ?? []} />}
            />
        </div>
    );
}
