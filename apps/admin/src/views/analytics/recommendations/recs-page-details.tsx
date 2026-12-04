"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { DataGridCellCount, DataGridCellPercent, DataGridCellText } from "#/components/ui/data-grid/cells";
import { Skeleton } from "#/components/ui/skeleton";
import { formatDate, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import type {
    RecsMaturity,
    RecsSearchTerm,
    RecsSearchTermsReport,
    RecsTopProduct,
    RecsWidgetRow,
    RecsWidgetsReport,
} from "#/lib/queries/recommendations";
import { routes } from "#/lib/routes";

import { ReportTableCard, type TableColumn } from "../components/report-table-card";
import type { reportQueryError } from "../lib/report-query-error";

import { maturityLines, percentOf, sortWidgets } from "./recs-page-lib";

type PageT = ReturnType<typeof useTranslations<"Analytics.recsPage">>;

const DATE: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/**
 * Analytics → Recommendations below the fold (loaded lazily by `RecommendationsView`): one row per
 * recommendation section with its fallback share, the most clicked recommended products, the
 * data-maturity card and the shop's most searched terms (with how often each found nothing).
 */
export function RecsPageDetails({
    widgets,
    widgetsPending,
    widgetsRefetching,
    widgetsError,
    products,
    productsPending,
    productsRefetching,
    productsError,
    terms,
    termsPending,
    termsRefetching,
    termsError,
}: {
    terms: RecsSearchTermsReport | undefined;
    termsPending: boolean;
    termsRefetching: boolean;
    termsError: ErrorProps;
    widgets: RecsWidgetsReport | undefined;
    widgetsPending: boolean;
    widgetsRefetching: boolean;
    widgetsError: ErrorProps;
    products: RecsTopProduct[];
    productsPending: boolean;
    productsRefetching: boolean;
    productsError: ErrorProps;
}) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics.recsPage");
    return (
        <div className="flex flex-col gap-4">
            <WidgetsTable
                rows={widgets?.widgets ?? []}
                isLoading={widgetsPending}
                isRefetching={widgetsRefetching}
                error={widgetsError}
                t={t}
                locale={locale}
            />
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <TopProductsTable
                    rows={products}
                    isLoading={productsPending}
                    isRefetching={productsRefetching}
                    error={productsError}
                    t={t}
                    locale={locale}
                />
                <MaturityCard maturity={widgets?.maturity} isLoading={widgetsPending} t={t} locale={locale} />
            </div>
            <SearchTermsTable
                report={terms}
                isLoading={termsPending}
                isRefetching={termsRefetching}
                error={termsError}
                t={t}
                locale={locale}
            />
        </div>
    );
}

/**
 * The shop's most searched terms over the window (Phase 2, §6.10): searches and how many found
 * nothing, a gap in the catalog worth filling. Aggregates only; no shopper behind a row.
 */
function SearchTermsTable({
    report,
    isLoading,
    isRefetching,
    error,
    t,
    locale,
}: {
    report: RecsSearchTermsReport | undefined;
    isLoading: boolean;
    isRefetching: boolean;
    error: ErrorProps;
    t: PageT;
    locale: Locale;
}) {
    const columns: TableColumn<RecsSearchTerm>[] = [
        { id: "term", header: t("searchTerms.term"), cell: (r) => <DataGridCellText value={r.term} /> },
        {
            id: "searches",
            header: t("searchTerms.searches"),
            className: "text-end",
            cell: (r) => <DataGridCellCount value={r.searches} locale={locale} />,
        },
        {
            id: "zero",
            header: t("searchTerms.zeroResults"),
            className: "text-end",
            cell: (r) => <DataGridCellCount value={r.zero_results} locale={locale} />,
        },
    ];
    const totals = report?.totals;
    return (
        <ReportTableCard<RecsSearchTerm>
            title={t("searchTerms.title")}
            footer={
                totals ? (
                    <p className="text-muted-foreground text-meta">
                        {t("searchTerms.summary", {
                            searches: formatNumber(totals.searches, locale),
                            zero: formatNumber(totals.zero_results, locale),
                            terms: formatNumber(totals.terms, locale),
                        })}
                    </p>
                ) : undefined
            }
            columns={columns}
            rows={report?.data ?? []}
            getRowKey={(r) => r.term}
            isLoading={isLoading}
            isRefetching={isRefetching}
            {...error}
        />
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
