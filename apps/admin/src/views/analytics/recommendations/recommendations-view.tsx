"use client";

import { lazyComponent } from "@raayti/panel-kit/lazy-module";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Skeleton } from "#/components/ui/skeleton";
import { Gauge, Info, MousePointerClick, PlusCircle, ShieldCheck, ShoppingBag } from "#/icons";
import { formatNumber, formatPercent } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useRecommendationsReport } from "#/lib/queries/audience";
import { useRecsSearchTerms, useRecsTopProducts, useRecsWidgetsReport } from "#/lib/queries/recommendations";
import { routes } from "#/lib/routes";

import { recsState } from "../audience/recs-lib";
import { useReportFreshness } from "../components/analytics-shell";
import { ReportSeriesChart } from "../components/report-series-chart";
import { type ReportStat, ReportStatCards } from "../components/report-stat-cards";
import { reportQueryError } from "../lib/report-query-error";
import { useAnalyticsParams } from "../lib/use-analytics-params";

import { fillDaily } from "./recs-page-lib";

/**
 * The tables and the data-maturity card sit below the fold and carry the data table: they ship in
 * their own chunk (`recs-page-details.tsx`) behind a placeholder of their height.
 */
const RecsDetails = lazyComponent(() => import("./recs-page-details").then((m) => m.RecsPageDetails), DetailsSkeleton);

function DetailsSkeleton() {
    return <Skeleton className="h-[40rem] w-full rounded-lg" />;
}

/**
 * Analytics → Recommendations (`docs/recommendations-reference.md`, D20): descriptive numbers
 * for the shop (clicks, viewable CTR, orders that involved a recommendation — direct, with assisted
 * beside it, never summed) and adds to cart after a click; a daily series, one row per
 * recommendation section with its fallback share, the most clicked recommended products, the
 * data-maturity card and the shop's most searched terms. Only the shop's own descriptive numbers:
 * nothing about how recommendations are measured or how other shops do.
 */
export function RecommendationsView() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics.recsPage");
    const cardT = useTranslations("Analytics.recommendations");
    const { window } = useAnalyticsParams();
    const head = useRecommendationsReport(window);
    const widgets = useRecsWidgetsReport(window);
    const products = useRecsTopProducts(window);
    const terms = useRecsSearchTerms(window);
    const widgetsError = reportQueryError(widgets);
    const productsError = reportQueryError(products);
    const termsError = reportQueryError(terms);
    useReportFreshness(widgets.data?.generated_at);

    const totals = widgets.data?.totals;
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
            label: t("tiles.adds"),
            value: formatNumber(totals?.adds ?? 0, locale),
            description: t("tiles.addsHint"),
            icon: PlusCircle,
        },
    ];
    const state = recsState(head.data?.personalization);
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

            <ReportSeriesChart
                title={t("series")}
                data={fillDaily(range, widgets.data?.daily ?? [], (row) => row.clicks)}
                kind="number"
                currentLabel={t("seriesLabel")}
                isLoading={widgets.isPending}
                {...widgetsError}
            />

            <RecsDetails
                widgets={widgets.data}
                widgetsPending={widgets.isPending}
                widgetsRefetching={widgets.isPlaceholderData}
                widgetsError={widgetsError}
                products={products.data?.data ?? []}
                productsPending={products.isPending}
                productsRefetching={products.isPlaceholderData}
                productsError={productsError}
                terms={terms.data}
                termsPending={terms.isPending}
                termsRefetching={terms.isPlaceholderData}
                termsError={termsError}
            />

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
