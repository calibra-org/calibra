"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { RevenueBarChart } from "#/components/charts/RevenueBarChart";
import { DataTable } from "#/components/DataTable";
import { PageHeader } from "#/components/PageHeader";
import { SubTabs } from "#/components/SubTabs";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "#/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { formatDate, formatMoney, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { type TopSellerRow, useTopSellers } from "#/lib/queries/reports";

/** Trailing windows the endpoint accepts (`days` is capped at 365 server-side). */
const RANGE_OPTIONS = [7, 30, 90, 365] as const;
type RangeDays = (typeof RANGE_OPTIONS)[number];

/** Bars in the chart; the table below lists the full ranked set. */
const CHART_ROWS = 10;

/**
 * Top-sellers report screen — live from `GET /admin/reports/top-products` over a trailing window the
 * operator picks (7 / 30 / 90 / 365 days). The chart shows the top ten by revenue; the table lists
 * the full ranked set with links into each product.
 */
export function TopSellersView() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Reports");
    const topT = useTranslations("Reports.topSellers");
    const commonT = useTranslations("Common");
    const cols = topT.raw("table") as Record<string, string>;
    const [days, setDays] = useState<RangeDays>(30);
    const { data, isLoading, isError, refetch } = useTopSellers(days);

    const chartData = (data?.rows ?? []).slice(0, CHART_ROWS).map((row) => ({
        label: row.name.length > 16 ? `${row.name.slice(0, 14)}…` : row.name,
        value: row.revenue,
    }));

    const rangeLabel = (value: number) => topT("range", { days: formatNumber(value, locale) });

    return (
        <section className="flex flex-col gap-6">
            <PageHeader
                title={t("title")}
                subtitle={
                    data
                        ? topT("subtitle", {
                              start: formatDate(data.range.startDate, locale),
                              end: formatDate(data.range.endDate, locale),
                          })
                        : t("subtitle")
                }
                actions={
                    <Select value={String(days)} onValueChange={(next) => setDays(Number(next) as RangeDays)}>
                        <SelectTrigger className="w-44" aria-label={topT("rangeLabel")}>
                            <SelectValue>{(value) => rangeLabel(Number(value))}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {RANGE_OPTIONS.map((option) => (
                                <SelectItem key={option} value={String(option)}>
                                    {rangeLabel(option)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                }
            />
            <SubTabs
                namespace="Reports.tabs"
                tabs={[
                    { href: "/reports", labelKey: "sales" },
                    { href: "/reports/top-sellers", labelKey: "topSellers" },
                ]}
            />

            {isError ? (
                <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed py-12 text-center">
                    <p className="text-muted-foreground text-sm">{commonT("errorLoading")}</p>
                    <Button variant="outline" size="sm" onClick={() => refetch()}>
                        {commonT("retry")}
                    </Button>
                </div>
            ) : (
                <>
                    <Card>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-base">{topT("chartTitle")}</CardTitle>
                        </CardHeader>
                        <CardContent className="pt-6">
                            {isLoading ? (
                                <Skeleton className="h-[280px] w-full rounded-md" />
                            ) : chartData.length === 0 ? (
                                <p className="py-16 text-center text-muted-foreground text-sm">{topT("empty")}</p>
                            ) : (
                                <RevenueBarChart data={chartData} />
                            )}
                        </CardContent>
                    </Card>

                    {isLoading ? (
                        <Skeleton className="h-64 w-full rounded-lg" />
                    ) : (
                        <DataTable<TopSellerRow>
                            columns={[
                                {
                                    id: "rank",
                                    header: "#",
                                    cell: (_row, index) => formatNumber(index + 1, locale),
                                    className: "w-12",
                                },
                                {
                                    id: "product",
                                    header: cols.product,
                                    cell: (row) => (
                                        <Link
                                            href={`/products/${row.productId}` as never}
                                            className="font-medium hover:underline"
                                        >
                                            {row.name}
                                        </Link>
                                    ),
                                },
                                {
                                    id: "sku",
                                    header: cols.sku,
                                    cell: (row) => (
                                        <span className="font-mono text-muted-foreground text-xs">{row.sku || "—"}</span>
                                    ),
                                },
                                {
                                    id: "units",
                                    header: cols.units,
                                    cell: (row) => formatNumber(row.units, locale),
                                    className: "text-end",
                                },
                                {
                                    id: "revenue",
                                    header: cols.revenue,
                                    cell: (row) => <span className="font-medium">{formatMoney(row.revenue, locale)}</span>,
                                    className: "text-end",
                                },
                            ]}
                            rows={data?.rows ?? []}
                            getRowKey={(row) => row.productId}
                            emptyState={topT("empty")}
                        />
                    )}
                </>
            )}
        </section>
    );
}
