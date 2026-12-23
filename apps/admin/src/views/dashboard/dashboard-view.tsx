"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import { Button, IconButton } from "#/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { MenuTriggerChevron } from "#/components/ui/menu-item";
import { CalendarDays, Plus, RefreshCw } from "#/icons";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useDashboardSummary } from "#/lib/queries/dashboard";
import { routes } from "#/lib/routes";
import { cn } from "#/lib/utils";

import { type DashboardRange, DASHBOARD_RANGES, DEFAULT_RANGE, isDashboardRange, shopLongDate } from "./dashboard-lib";
import { KpiTiles } from "./kpi-tiles";
import { RecentOrdersCard } from "./recent-orders-card";
import { SalesTrendCard } from "./sales-trend-card";
import { DashboardDesignCard, DashboardStart, type DashboardStartProps, useDashboardStart } from "./setup-guide/dashboard-start";
import { StatusCard } from "./status-card";
import { TopProductsCard } from "./top-products-card";

/**
 * The admin dashboard, laid out as the owner-approved Calm Neutral prototype: the page header (title,
 * today's date, the window picker, Refresh and the one primary, «افزودن محصول»), a new shop's setup
 * guide while it lasts, four KPI tiles, the shop-look card, then the sales trend beside the order-status mix, and the recent orders beside the
 * best sellers.
 *
 * Everything but the guide, the recent orders and the shop look comes from one batched read
 * (`GET reports/dashboard`, computed in shop days on the API). The window (7 / 14 / 30 / 90 days)
 * is one piece of state shared by the header picker and the trend's switcher; while a new window
 * loads, the previous one stays on screen, dimmed, so the cards never collapse to skeletons.
 */
export function DashboardView({ guide: initialGuide, welcome }: DashboardStartProps) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Dashboard");
    const tCommon = useTranslations("Common");
    const queryClient = useQueryClient();
    const [days, setDays] = useState<DashboardRange>(DEFAULT_RANGE);
    /** The page's "now" (today's date, today / yesterday labels), fixed at mount so a render stays pure. */
    const [now] = useState(() => new Date());
    const summary = useDashboardSummary(days);
    const { guide, state: guideState } = useDashboardStart({ guide: initialGuide });
    const switching = summary.isPlaceholderData;

    const refresh = () => {
        void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
        void queryClient.invalidateQueries({ queryKey: ["admin", "setup-guide"] });
        void queryClient.invalidateQueries({ queryKey: ["admin", "composer", "status"] });
    };

    return (
        <section className="flex flex-col gap-4">
            <PageHeader
                title={t("title")}
                subtitle={<span suppressHydrationWarning>{t("subtitle", { date: shopLongDate(now, locale) })}</span>}
                actions={
                    <>
                        <IconButton
                            size="sm"
                            variant="ghost"
                            aria-label={tCommon("refresh")}
                            onClick={refresh}
                            data-testid="dashboard-refresh"
                        >
                            <RefreshCw aria-hidden="true" className={cn(summary.isFetching && "motion-safe:animate-spin")} />
                        </IconButton>
                        <RangePicker days={days} onChange={setDays} locale={locale} />
                    </>
                }
                primaryAction={
                    <Button variant="primary" size="sm" render={<Link href={routes.products.create.generate()} />}>
                        <Plus aria-hidden="true" />
                        {t("addProduct")}
                    </Button>
                }
            />

            <DashboardStart guide={guide} state={guideState} welcome={welcome} />

            <KpiTiles summary={summary.data} isError={summary.isError} />

            <DashboardDesignCard guide={guide} state={guideState} />

            <div
                className={cn(
                    "grid grid-cols-1 gap-4 transition-opacity duration-(--duration-regular) xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]",
                    switching && "opacity-60 delay-150",
                )}
                aria-busy={switching}
            >
                <SalesTrendCard
                    summary={summary.data}
                    isError={summary.isError}
                    onRetry={() => void summary.refetch()}
                    days={days}
                    onDaysChange={setDays}
                />
                <StatusCard summary={summary.data} isError={summary.isError} onRetry={() => void summary.refetch()} days={days} />
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
                <RecentOrdersCard now={now} />
                <TopProductsCard
                    summary={summary.data}
                    isError={summary.isError}
                    onRetry={() => void summary.refetch()}
                    days={days}
                    dimmed={switching}
                />
            </div>
        </section>
    );
}

/** The header's window picker («۱۴ روز اخیر» ▾): a secondary button opening the four windows. */
function RangePicker({
    days,
    onChange,
    locale,
}: {
    days: DashboardRange;
    onChange: (days: DashboardRange) => void;
    locale: Locale;
}) {
    const t = useTranslations("Dashboard");
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button variant="secondary" size="sm" aria-label={t("rangeLabel")} data-testid="dashboard-range">
                        <CalendarDays aria-hidden="true" />
                        {t("rangeOption", { days: formatNumber(days, locale) })}
                        <MenuTriggerChevron />
                    </Button>
                }
            />
            <DropdownMenuContent align="end">
                <DropdownMenuRadioGroup
                    value={String(days)}
                    onValueChange={(value) => {
                        if (isDashboardRange(value)) onChange(Number(value) as DashboardRange);
                    }}
                >
                    {DASHBOARD_RANGES.map((option) => (
                        <DropdownMenuRadioItem key={option} value={String(option)}>
                            {t("rangeOption", { days: formatNumber(option, locale) })}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
