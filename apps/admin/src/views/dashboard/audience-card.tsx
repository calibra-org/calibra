"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { ArrowUpRight, MousePointerClick } from "#/icons";
import { formatNumber, formatPercent } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useAudienceSummary } from "#/lib/queries/audience";
import { DEVICE_COLOR, DEVICE_ICON, DEVICE_ORDER, roundedShares } from "#/views/analytics/audience/audience-lib";
import { ShareBar, type ShareSegment, Swatch } from "#/views/analytics/audience/share-parts";

/**
 * Dashboard "Audience" card: the last 30 days' visitors and visits over the device split (the
 * report's share bar, same entity colours), with a link into Analytics → Audience. Shops with no
 * recorded visits see a one-line empty note instead of a bar of zeros.
 */
export function AudienceCard() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Dashboard.audience");
    const tA = useTranslations("Analytics.audience");
    const tCommon = useTranslations("Common");
    const { data, isPending, isError, refetch } = useAudienceSummary(30);

    const devices = DEVICE_ORDER.map((key) => ({ key, row: data?.devices.find((r) => r.key === key) }));
    const percents = roundedShares(devices.map(({ row }) => row?.sessions ?? 0));
    const segments: ShareSegment[] = devices.map(({ key, row }) => ({
        key,
        label: tA(`devices.${key}`),
        value: row?.sessions ?? 0,
        color: DEVICE_COLOR[key],
        icon: DEVICE_ICON[key],
        detail: (
            <span>
                {tA(`devices.${key}`)} · {tA("deviceSplit.visits", { count: formatNumber(row?.sessions ?? 0, locale) })}
            </span>
        ),
    }));

    return (
        <Card className="h-full">
            <CardHeader className="flex items-center justify-between pb-2">
                <div className="flex items-center gap-2">
                    <span className="grid size-8 place-items-center rounded-md bg-primary/10 text-primary">
                        <MousePointerClick className="size-4" aria-hidden="true" />
                    </span>
                    <div>
                        <CardTitle className="text-base">{t("title")}</CardTitle>
                        <CardDescription>{t("subtitle")}</CardDescription>
                    </div>
                </div>
                <Button asChild variant="link" size="sm" className="h-auto p-0 text-xs">
                    <Link href="/analytics/audience">
                        {t("viewReport")}
                        <ArrowUpRight className="size-3.5 rtl:-scale-x-100" aria-hidden="true" />
                    </Link>
                </Button>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-1">
                {isPending ? (
                    <div className="flex flex-col gap-4">
                        <Skeleton className="h-9 w-40" />
                        <Skeleton className="h-12 w-full rounded-lg" />
                        <Skeleton className="h-4 w-full" />
                    </div>
                ) : isError ? (
                    <div className="flex flex-col items-center gap-2 py-6 text-muted-foreground text-sm">
                        <span>{tCommon("errorLoading")}</span>
                        <Button variant="outline" size="sm" onClick={() => void refetch()}>
                            {tCommon("retry")}
                        </Button>
                    </div>
                ) : !data.has_data ? (
                    <p className="py-6 text-center text-muted-foreground text-sm">{t("empty")}</p>
                ) : (
                    <>
                        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                            <span className="flex items-baseline gap-1.5">
                                <span className="font-semibold text-3xl tracking-tight">
                                    {formatNumber(data.totals.visitors, locale)}
                                </span>
                                <span className="text-muted-foreground text-sm">{t("visitors")}</span>
                            </span>
                            <span className="text-muted-foreground text-sm">
                                {formatNumber(data.totals.sessions, locale)} {t("visits")}
                            </span>
                        </div>
                        <ShareBar
                            segments={segments}
                            label={tA("deviceSplit.ariaBar")}
                            formatShare={(p) => formatPercent(p, locale, 0)}
                        />
                        <ul className="grid grid-cols-3 gap-2 text-sm">
                            {devices.map(({ key }, index) => (
                                <li key={key} className="flex min-w-0 flex-col gap-0.5">
                                    <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
                                        <Swatch color={DEVICE_COLOR[key]} />
                                        <span className="truncate">{tA(`devices.${key}`)}</span>
                                    </span>
                                    <span className="font-semibold tabular-nums">
                                        {formatPercent(percents[index] ?? 0, locale, 0)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                        <dl className="grid grid-cols-2 gap-2 border-border border-t pt-3 text-sm">
                            <div className="flex flex-col gap-0.5">
                                <dt className="text-muted-foreground text-xs">{tA("kpi.memberShare")}</dt>
                                <dd className="font-semibold tabular-nums">
                                    {formatPercent(data.totals.member_share * 100, locale, 1)}
                                </dd>
                            </div>
                            <div className="flex flex-col gap-0.5">
                                <dt className="text-muted-foreground text-xs">{tA("kpi.conversion")}</dt>
                                <dd className="font-semibold tabular-nums">
                                    {formatPercent(data.totals.conversion_rate * 100, locale, 1)}
                                </dd>
                            </div>
                        </dl>
                    </>
                )}
            </CardContent>
        </Card>
    );
}
