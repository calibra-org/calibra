"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { FlaskConical, Info, ShieldCheck } from "#/icons";
import { formatNumber, formatPercent, formatSignedDelta } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { type RecommendationsReport, useRecommendationsReport } from "#/lib/queries/audience";
import { routes } from "#/lib/routes";
import { cn } from "#/lib/utils";

import { reportQueryError } from "../lib/report-query-error";
import { useAnalyticsParams } from "../lib/use-analytics-params";

import { AudienceCard } from "./audience-cards";
import { ctrPercent, fallbackPercent, gainView, recsState } from "./recs-lib";

export type RecsCardT = ReturnType<typeof useTranslations<"Analytics.recommendations">>;
type T = RecsCardT;

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
    return (
        <div className="flex min-w-0 flex-col gap-1 rounded-md border border-border p-3">
            <span className="truncate text-muted-foreground text-meta">{label}</span>
            <span className="font-semibold text-kpi tabular-nums">{value}</span>
            {hint ? <span className="truncate text-muted-foreground text-micro">{hint}</span> : null}
        </div>
    );
}

/** One measured gain (platform or shop): the value with its 95% interval, or why there is none yet. */
export function Gain({
    read,
    label,
    note,
    t,
    locale,
}: {
    read: RecommendationsReport["shop_estimate"] | null;
    label: string;
    note: string;
    t: T;
    locale: Locale;
}) {
    const view = gainView(read);
    const text = () => {
        if (view.kind === "collecting") return t("gain.collecting");
        if (view.kind === "paused") return t("gain.paused");
        return t("gain.value", {
            lift: formatSignedDelta(view.lift, locale),
            low: formatSignedDelta(view.low, locale),
            high: formatSignedDelta(view.high, locale),
        });
    };
    return (
        <div className="flex flex-col gap-1 rounded-md bg-inset p-3">
            <span className="text-muted-foreground text-meta">{label}</span>
            <span className={cn("font-medium text-body", view.kind !== "ok" && "text-muted-foreground")}>{text()}</span>
            {view.kind === "ok" && view.uncertain ? (
                <span className="text-muted-foreground text-micro">{t("gain.uncertain")}</span>
            ) : null}
            <span className="text-muted-foreground text-micro">{note}</span>
        </div>
    );
}

function Report({ report, t, locale }: { report: RecommendationsReport; t: T; locale: Locale }) {
    const { totals } = report;
    const ctr = ctrPercent(totals);
    const fallback = fallbackPercent(totals);
    const state = recsState(report.personalization);
    const shopRead = report.shop_estimate.status === "ok" ? report.shop_estimate : null;
    return (
        <div className="flex flex-col gap-4">
            {state === "live" ? null : (
                <p className="flex items-start gap-2 rounded-md border border-border p-3 text-ui">
                    <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span>
                        {state === "off" ? t("state.off") : t("state.rollout")}{" "}
                        {state === "off" ? (
                            <Link href={routes.settings.group.generate({ group: "recommendations" })} className="text-link">
                                {t("state.settings")}
                            </Link>
                        ) : null}
                    </span>
                </p>
            )}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Tile
                    label={t("tiles.impressions")}
                    value={formatNumber(totals.impressions, locale)}
                    hint={t("tiles.viewable", { count: formatNumber(totals.viewable, locale) })}
                />
                <Tile
                    label={t("tiles.clicks")}
                    value={formatNumber(totals.clicks, locale)}
                    hint={t("tiles.adds", { count: formatNumber(totals.adds, locale) })}
                />
                <Tile
                    label={t("tiles.ctr")}
                    value={ctr === null ? "—" : formatPercent(ctr, locale)}
                    hint={fallback === null ? undefined : t("tiles.fallback", { share: formatPercent(fallback, locale, 0) })}
                />
                <Tile
                    label={t("tiles.orders")}
                    value={formatNumber(totals.orders_direct, locale)}
                    hint={t("tiles.assisted", { count: formatNumber(totals.orders_assisted, locale) })}
                />
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Gain read={report.platform} label={t("gain.platform")} note={t("gain.platformNote")} t={t} locale={locale} />
                {shopRead ? (
                    <Gain read={shopRead} label={t("gain.shop")} note={t("gain.shopNote")} t={t} locale={locale} />
                ) : (
                    <div className="flex flex-col gap-1 rounded-md bg-inset p-3">
                        <span className="text-muted-foreground text-meta">{t("gain.shop")}</span>
                        <span className="text-muted-foreground text-body">{t("gain.shopTooSmall")}</span>
                    </div>
                )}
            </div>
            <ul className="flex flex-col gap-1.5 text-muted-foreground text-meta">
                <li className="flex items-start gap-2">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {t("notes.involved")}
                </li>
                <li className="flex items-start gap-2">
                    <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {t("notes.staff")}
                </li>
            </ul>
        </div>
    );
}

/**
 * The Recommendations card of Analytics → Audience ("Deals for you", `docs/recommendations-reference.md`,
 * D20): descriptive numbers for the shop (impressions, clicks, CTR on viewable impressions, orders
 * that involved a recommendation: direct, with assisted beside it, never summed), the gain measured
 * across all shops against the 10% holdout, and the shop's own estimate only once its sample is big
 * enough. Says that the owner's own browser and test orders never count.
 */
export function RecommendationsCard() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics.recommendations");
    const { window } = useAnalyticsParams();
    const query = useRecommendationsReport(window);
    const error = reportQueryError(query);
    const body = () => {
        if (query.isPending) return <Skeleton className="h-64 w-full rounded-md" />;
        if (error.isError || !query.data) {
            return (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                    <span className="text-muted-foreground text-ui">{t("error")}</span>
                    <Button variant="outline" size="sm" onClick={error.onRetry} disabled={error.isRetrying}>
                        {t("retry")}
                    </Button>
                </div>
            );
        }
        return <Report report={query.data} t={t} locale={locale} />;
    };
    return (
        <AudienceCard
            title={t("title")}
            subtitle={t("subtitle")}
            action={<FlaskConical className="size-4 text-muted-foreground" aria-hidden="true" />}
            className={cn("transition-opacity", query.isPlaceholderData && "opacity-60")}
        >
            {body()}
        </AudienceCard>
    );
}
