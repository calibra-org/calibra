"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { DataGridCellCount, DataGridCellPercent, DataGridCellText } from "#/components/ui/data-grid/cells";
import { Skeleton } from "#/components/ui/skeleton";
import { FlaskConical, Gauge, Info, MousePointerClick, ShieldCheck, ShoppingBag } from "#/icons";
import { formatDate, formatNumber, formatPercent, formatSignedDelta } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useRecommendationsReport } from "#/lib/queries/audience";
import {
    type RecsMaturity,
    type RecsTopProduct,
    type RecsWidgetRow,
    useRecsTopProducts,
    useRecsWidgetsReport,
} from "#/lib/queries/recommendations";
import { routes } from "#/lib/routes";

import { Gain } from "../audience/recs-card";
import { gainView, recsState } from "../audience/recs-lib";
import { useReportFreshness } from "../components/analytics-shell";
import { ReportSeriesChart } from "../components/report-series-chart";
import { type ReportStat, ReportStatCards } from "../components/report-stat-cards";
import { ReportTableCard, type TableColumn } from "../components/report-table-card";
import { reportQueryError } from "../lib/report-query-error";
import { useAnalyticsParams } from "../lib/use-analytics-params";

import { fillDaily, maturityLines, percentOf, sortWidgets } from "./recs-page-lib";

type PageT = ReturnType<typeof useTranslations<"Analytics.recsPage">>;

const DATE: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/**
 * Analytics → Recommendations (`docs/recommendations.md` §6.10, §7.2–7.3, D20): descriptive numbers
 * for the shop (clicks, viewable CTR, orders that involved a recommendation — direct, with assisted
 * beside it, never summed), the gain measured across all shops against the 10% holdout, and the
 * shop's own gain only above the minimum sample (the headline report's `shop_estimate`); a daily
 * series, one row per recommendation section with its fallback share, the most clicked recommended
 * products and the data-maturity card. Never a per-shop or per-widget gain computed from noise.
 */
export function RecommendationsView() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics.recsPage");
    const cardT = useTranslations("Analytics.recommendations");
    const { window } = useAnalyticsParams();
    const head = useRecommendationsReport(window);
    const widgets = useRecsWidgetsReport(window);
    const products = useRecsTopProducts(window);
    const headError = reportQueryError(head);
    const widgetsError = reportQueryError(widgets);
    const productsError = reportQueryError(products);
    useReportFreshness(widgets.data?.generated_at);

    const totals = widgets.data?.totals;
    const platform = gainView(head.data?.platform);
    const tiles: ReportStat[] = [
        {
            label: t("tiles.clicks"),
            value: formatNumber(totals?.clicks ?? 0, locale),
            description: t("tiles.impressions", { count: formatNumber(totals?.impressions ?? 0, locale) }),
            icon: MousePointerClick,
        },
        {
            label: t("tiles.ctr"),
            value: totals?.ctr === null || totals?.ctr === undefined ? "—" : formatPercent(totals.ctr * 100, locale),
            description: t("tiles.ctrHint"),
            icon: Gauge,
        },
        {
            label: t("tiles.orders"),
            value: formatNumber(totals?.orders_direct ?? 0, locale),
            description: t("tiles.assisted", { count: formatNumber(totals?.orders_assisted ?? 0, locale) }),
            icon: ShoppingBag,
        },
        {
            label: t("tiles.gain"),
            value: platform.kind === "ok" ? formatSignedDelta(platform.lift, locale) : "—",
            description: t("tiles.gainHint"),
            icon: FlaskConical,
        },
    ];
    const state = recsState(head.data?.personalization);
    const shopRead = head.data?.shop_estimate.status === "ok" ? head.data.shop_estimate : null;
    const range = widgets.data?.range ?? { from: window.from, to: window.to };

    return (
        <div className="flex flex-col gap-4">
            {head.data && state !== "live" ? (
                <p className="flex items-start gap-2 rounded-md border border-border p-3 text-ui">
                    <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span>
                        {state === "off" ? cardT("state.off") : cardT("state.rollout")}{" "}
                        {state === "off" ? (
                            <Link href={routes.settings.group.generate({ group: "recommendations" })} className="text-link">
                                {cardT("state.settings")}
                            </Link>
                        ) : null}
                    </span>
                </p>
            ) : null}

            <ReportStatCards items={tiles} {...widgetsError} isLoading={widgets.isPending} columns={4} />

            {head.isPending ? (
                <Skeleton className="h-24 w-full rounded-lg" />
            ) : headError.isError || !head.data ? null : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Gain
                        read={head.data.platform}
                        label={cardT("gain.platform")}
                        note={cardT("gain.platformNote")}
                        t={cardT}
                        locale={locale}
                    />
                    {shopRead ? (
                        <Gain
                            read={shopRead}
                            label={cardT("gain.shop")}
                            note={cardT("gain.shopNote")}
                            t={cardT}
                            locale={locale}
                        />
                    ) : (
                        <div className="flex flex-col gap-1 rounded-md bg-inset p-3">
                            <span className="text-muted-foreground text-meta">{cardT("gain.shop")}</span>
                            <span className="text-muted-foreground text-body">{cardT("gain.shopTooSmall")}</span>
                        </div>
                    )}
                </div>
            )}

            <ReportSeriesChart
                title={t("series")}
                data={fillDaily(range, widgets.data?.daily ?? [], (row) => row.clicks)}
                kind="number"
                currentLabel={t("seriesLabel")}
                isLoading={widgets.isPending}
                {...widgetsError}
            />

            <WidgetsTable
                rows={widgets.data?.widgets ?? []}
                isLoading={widgets.isPending}
                isRefetching={widgets.isPlaceholderData}
                error={widgetsError}
                t={t}
                locale={locale}
            />

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <TopProductsTable
                    rows={products.data?.data ?? []}
                    isLoading={products.isPending}
                    isRefetching={products.isPlaceholderData}
                    error={productsError}
                    t={t}
                    locale={locale}
                />
                <MaturityCard maturity={widgets.data?.maturity} isLoading={widgets.isPending} t={t} locale={locale} />
            </div>

            <ul className="flex flex-col gap-1.5 text-muted-foreground text-meta">
                <li className="flex items-start gap-2">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {cardT("notes.involved")}
                </li>
                <li className="flex items-start gap-2">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {t("widgets.fallbackNote")}
                </li>
                <li className="flex items-start gap-2">
                    <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {cardT("notes.staff")}
                </li>
            </ul>
        </div>
    );
}

type ErrorProps = ReturnType<typeof reportQueryError>;

function WidgetsTable({
    rows,
    isLoading,
    isRefetching,
    error,
    t,
    locale,
}: {
    rows: RecsWidgetRow[];
    isLoading: boolean;
    isRefetching: boolean;
    error: ErrorProps;
    t: PageT;
    locale: Locale;
}) {
    const columns: TableColumn<RecsWidgetRow>[] = [
        { id: "widget", header: t("widgets.widget"), cell: (r) => <DataGridCellText value={t(`widgets.names.${r.widget}`)} /> },
        {
            id: "impressions",
            header: t("widgets.impressions"),
            className: "text-end",
            cell: (r) => <DataGridCellCount value={r.impressions} locale={locale} />,
        },
        {
            id: "ctr",
            header: t("widgets.ctr"),
            className: "text-end",
            cell: (r) => <DataGridCellPercent value={percentOf(r.ctr)} locale={locale} />,
        },
        {
            id: "addRate",
            header: t("widgets.addRate"),
            className: "text-end",
            cell: (r) => <DataGridCellPercent value={percentOf(r.add_rate)} locale={locale} />,
        },
        {
            id: "direct",
            header: t("widgets.direct"),
            className: "text-end",
            cell: (r) => <DataGridCellCount value={r.orders_direct} locale={locale} />,
        },
        {
            id: "assisted",
            header: t("widgets.assisted"),
            className: "text-end",
            cell: (r) => <DataGridCellCount value={r.orders_assisted} locale={locale} />,
        },
        {
            id: "fallback",
            header: t("widgets.fallback"),
            className: "text-end",
            cell: (r) => <DataGridCellPercent value={percentOf(r.fallback_share)} locale={locale} fractionDigits={0} />,
        },
    ];
    return (
        <ReportTableCard<RecsWidgetRow>
            title={t("widgets.title")}
            columns={columns}
            rows={sortWidgets(rows)}
            getRowKey={(r) => r.widget}
            isLoading={isLoading}
            isRefetching={isRefetching}
            {...error}
        />
    );
}

function TopProductsTable({
    rows,
    isLoading,
    isRefetching,
    error,
    t,
    locale,
}: {
    rows: RecsTopProduct[];
    isLoading: boolean;
    isRefetching: boolean;
    error: ErrorProps;
    t: PageT;
    locale: Locale;
}) {
    const columns: TableColumn<RecsTopProduct>[] = [
        {
            id: "product",
            header: t("products.product"),
            cell: (r) =>
                r.name === null ? (
                    <DataGridCellText value={t("products.deleted")} className="text-muted-foreground" />
                ) : (
                    <Link
                        href={routes.products.detail.generate({ id: r.product_id })}
                        className="block truncate text-link"
                        title={r.name}
                    >
                        <bdi>{r.name}</bdi>
                    </Link>
                ),
        },
        {
            id: "clicks",
            header: t("products.clicks"),
            className: "text-end",
            cell: (r) => <DataGridCellCount value={r.clicks} locale={locale} />,
        },
        {
            id: "adds",
            header: t("products.adds"),
            className: "text-end",
            cell: (r) => <DataGridCellCount value={r.adds} locale={locale} />,
        },
    ];
    return (
        <ReportTableCard<RecsTopProduct>
            title={t("products.title")}
            columns={columns}
            rows={rows}
            getRowKey={(r) => r.product_id}
            isLoading={isLoading}
            isRefetching={isRefetching}
            {...error}
        />
    );
}

function MaturityCard({
    maturity,
    isLoading,
    t,
    locale,
}: {
    maturity: RecsMaturity | undefined;
    isLoading: boolean;
    t: PageT;
    locale: Locale;
}) {
    const n = (value: number) => formatNumber(value, locale);
    return (
        <Card>
            <CardHeader className="pb-2">
                <CardTitle>{t("maturity.title")}</CardTitle>
                {maturity?.last_run_at ? (
                    <CardDescription>
                        {t("maturity.lastRun", { date: formatDate(maturity.last_run_at, locale, DATE) })}
                    </CardDescription>
                ) : null}
            </CardHeader>
            <CardContent className="flex flex-col gap-2 pt-0 text-ui">
                {isLoading ? <Skeleton className="h-28 w-full rounded-md" /> : null}
                {isLoading
                    ? null
                    : maturityLines(maturity).map((line) => {
                          if (line.key === "unknown")
                              return (
                                  <p key="unknown" className="text-muted-foreground">
                                      {t("maturity.unknown")}
                                  </p>
                              );
                          if (line.key === "tier") {
                              return (
                                  <div key="tier" className="flex flex-col gap-0.5">
                                      <span className="font-medium">{t("maturity.tier", { tier: n(line.tier) })}</span>
                                      <span className="text-muted-foreground">{t(`maturity.tiers.${line.tier}` as never)}</span>
                                  </div>
                              );
                          }
                          if (line.key === "nextViews") {
                              return (
                                  <p key="next">
                                      {t("maturity.nextViews", { tier: n(line.tier), count: n(line.count) })}
                                      {line.sellable > 0 ? ` ${t("maturity.nextSellable", { count: n(line.sellable) })}` : null}
                                  </p>
                              );
                          }
                          if (line.key === "top") return <p key="top">{t("maturity.top")}</p>;
                          if (line.key === "bestSellersReady") return <p key="best">{t("maturity.bestSellersReady")}</p>;
                          return (
                              <p key="best">{t("maturity.bestSellersNeed", { orders: n(line.orders), items: n(line.items) })}</p>
                          );
                      })}
                {maturity && maturity.tier !== null ? (
                    <ul className="flex flex-col gap-1 text-muted-foreground text-meta">
                        <li>{t("maturity.views", { count: n(maturity.views_90d) })}</li>
                        <li>{t("maturity.lists", { count: n(maturity.products_with_lists) })}</li>
                        <li>
                            {t("maturity.pairs", {
                                view: n(maturity.pairs.co_view),
                                cart: n(maturity.pairs.co_cart),
                                buy: n(maturity.pairs.co_buy),
                            })}
                        </li>
                        <li>{t("maturity.alsoViewed")}</li>
                    </ul>
                ) : null}
            </CardContent>
        </Card>
    );
}
