"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { AttentionCard, BillingKpiTiles } from "#/components/billing/BillingOverview";
import { DistributionBar } from "#/components/DistributionBar";
import { Money } from "#/components/Money";
import { PageHeader } from "#/components/PageHeader";
import { Page, Panel, SectionHeader } from "#/components/Panel";
import { Reveal } from "#/components/Reveal";
import { ShopActionDialogs, type ShopActionRequest } from "#/components/shop/ShopActionDialogs";
import { BalanceCell, SelfServeChip, ShopNameCell, ShopStatusCell } from "#/components/shop/ShopCells";
import { SignupFunnelPanel } from "#/components/SignupFunnelPanel";
import { StatGrid, StatTile } from "#/components/StatTile";
import { bandLabel, HealthScore } from "#/components/StatusPill";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { ChevronEnd, Store, TriangleAlert, Wallet } from "#/icons";
import { formatCount, formatMoneyCompact, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useOverview, useTenants } from "#/lib/queries";
import { routes } from "#/lib/routes";
import type { OverviewHealth } from "#/lib/types";
import { cn } from "#/lib/utils";

/**
 * Shops by health band and by lifecycle status — two distributions in one panel, every band listed
 * with its count (zero included) and linked to the filtered shops list.
 */
function FleetPanel({
    health,
    shops,
}: {
    health: OverviewHealth;
    shops: { active: number; suspended: number; archived: number };
}) {
    const t = useTranslations("Overview");
    const th = useTranslations("Health");
    const tt = useTranslations("Tenants");
    return (
        <Panel title={t("fleetTitle")}>
            <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-2">
                    <h3 className="font-medium text-muted-foreground text-xs">{t("healthDistribution")}</h3>
                    <DistributionBar
                        label={t("healthDistribution")}
                        segments={[
                            {
                                key: "healthy",
                                label: bandLabel(th, "healthy"),
                                value: health.healthy,
                                tone: "success",
                                href: routes.tenants.list.generate(undefined, { health: "healthy" }),
                            },
                            {
                                key: "warning",
                                label: bandLabel(th, "warning"),
                                value: health.warning,
                                tone: "warning",
                                href: routes.tenants.list.generate(undefined, { health: "warning" }),
                            },
                            {
                                key: "critical",
                                label: bandLabel(th, "critical"),
                                value: health.critical,
                                tone: "danger",
                                href: routes.tenants.list.generate(undefined, { health: "critical" }),
                            },
                            {
                                key: "unknown",
                                label: bandLabel(th, "unknown"),
                                value: health.unknown,
                                tone: "muted",
                                href: routes.tenants.list.generate(undefined, { health: "unknown" }),
                            },
                        ]}
                    />
                </div>
                <div className="flex flex-col gap-2 border-border-subtle border-t pt-4">
                    <h3 className="font-medium text-muted-foreground text-xs">{t("fleetStatus")}</h3>
                    <DistributionBar
                        label={t("fleetStatus")}
                        segments={[
                            {
                                key: "active",
                                label: tt("statusActive"),
                                value: shops.active,
                                tone: "success",
                                href: routes.tenants.list.generate(undefined, { tab: "active" }),
                            },
                            {
                                key: "suspended",
                                label: tt("statusSuspended"),
                                value: shops.suspended,
                                tone: "warning",
                                href: routes.tenants.list.generate(undefined, { tab: "suspended" }),
                            },
                            {
                                key: "archived",
                                label: tt("statusArchived"),
                                value: shops.archived,
                                tone: "muted",
                                href: routes.tenants.list.generate(undefined, { tab: "archived" }),
                            },
                        ]}
                    />
                </div>
            </div>
        </Panel>
    );
}

/** Same frame as {@link FleetPanel} (title + two labelled distributions) so its arrival never shifts the page. */
function FleetPanelSkeleton() {
    const t = useTranslations("Overview");
    return (
        <Panel title={t("fleetTitle")}>
            <div className="flex flex-col gap-5" aria-hidden="true">
                {["health", "status"].map((k, index) => (
                    <div key={k} className={cn("flex flex-col gap-2", index > 0 && "border-border-subtle border-t pt-4")}>
                        <Skeleton className="h-4 w-28" />
                        <div className="flex flex-col gap-3">
                            <Skeleton className="h-2 w-full rounded-full" />
                            <div className="flex flex-wrap gap-x-2 gap-y-0.5">
                                {["a", "b", "c"].map((c) => (
                                    <Skeleton key={c} className="h-7 w-24" />
                                ))}
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </Panel>
    );
}

export function OverviewView() {
    const t = useTranslations("Overview");
    const tt = useTranslations("Tenants");
    const tc = useTranslations("Common");
    const ta = useTranslations("Attention");
    const locale = useLocale();
    const overview = useOverview();
    const tenants = useTenants({ page: 1 });

    const gmv = overview.data?.revenue_30d ?? [];
    const [currency, setCurrency] = useState<string | null>(null);
    const [action, setAction] = useState<ShopActionRequest | null>(null);
    /** The selected currency (defaults to the largest), never a cross-currency sum (C9). */
    const activeGmv = gmv.find((g) => g.currency_code === currency) ?? gmv[0];

    /** Fleet 14-day GMV spark for the active currency, computed server-side over the whole fleet. */
    const fleetSpark =
        overview.data?.revenue_series.find((s) => s.currency_code === activeGmv?.currency_code)?.points.map((p) => p.amount) ??
        [];
    /** Week-over-week trend on the fleet spark (last 7 days vs the prior 7). */
    const lastWeek = fleetSpark.slice(7).reduce((a, b) => a + b, 0);
    const priorWeek = fleetSpark.slice(0, 7).reduce((a, b) => a + b, 0);
    const fleetTrend = priorWeek > 0 ? Math.round(((lastWeek - priorWeek) / priorWeek) * 100) : null;

    return (
        <Page>
            <PageHeader title={t("title")} description={t("subtitle")} />

            {overview.isError ? (
                <EmptyState
                    icon={TriangleAlert}
                    title={tc("errorTitle")}
                    description={tc("error")}
                    action={
                        <Button variant="outline" onClick={() => overview.refetch()}>
                            {tc("retry")}
                        </Button>
                    }
                />
            ) : (
                <Reveal>
                    <StatGrid>
                        <BillingKpiTiles billing={overview.data?.billing} />
                        {overview.isPending || !overview.data ? (
                            ["s1", "s2"].map((k) => <Skeleton key={k} className="h-[8.375rem] rounded-lg" />)
                        ) : (
                            <>
                                <StatTile
                                    href={routes.tenants.list.generate(undefined, { tab: "active" })}
                                    label={t("shopsActive")}
                                    icon={Store}
                                    countUp={{ to: overview.data.shops.active, format: (n) => formatCount(n, locale) }}
                                    empty={overview.data.shops.active === 0}
                                    sub={ta("trialing", { count: overview.data.billing.trialing_count })}
                                />
                                <StatTile
                                    label={t("gmv30d")}
                                    icon={Wallet}
                                    value={
                                        activeGmv ? (
                                            <Money value={activeGmv.amount} currency={activeGmv.currency_code} compact />
                                        ) : (
                                            formatMoneyCompact(0, locale)
                                        )
                                    }
                                    empty={!activeGmv || activeGmv.amount === 0}
                                    spark={fleetSpark}
                                    trend={
                                        fleetTrend !== null
                                            ? {
                                                  value: fleetTrend,
                                                  display: formatNumber(fleetTrend, locale),
                                                  label: t("trendVsPrev"),
                                              }
                                            : undefined
                                    }
                                    sub={
                                        gmv.length > 1 ? (
                                            <CurrencyPicker
                                                codes={gmv.map((g) => g.currency_code)}
                                                value={activeGmv?.currency_code}
                                                onChange={setCurrency}
                                                label={t("currency")}
                                            />
                                        ) : (
                                            t("orders30dShort", { n: formatNumber(overview.data.orders_30d, locale) })
                                        )
                                    }
                                />
                            </>
                        )}
                    </StatGrid>
                </Reveal>
            )}

            {overview.isError ? null : (
                <Reveal delay={0.05}>
                    <div className="grid gap-3 lg:grid-cols-2">
                        <AttentionCard onSuspend={(shop) => setAction({ action: "suspend", shop })} />
                        {overview.data ? (
                            <FleetPanel health={overview.data.health} shops={overview.data.shops} />
                        ) : (
                            <FleetPanelSkeleton />
                        )}
                    </div>
                </Reveal>
            )}

            {overview.data ? (
                <Reveal delay={0.075}>
                    <SignupFunnelPanel signup={overview.data.signup} />
                </Reveal>
            ) : null}

            <Reveal delay={0.1}>
                <section className="flex flex-col gap-3">
                    <SectionHeader
                        title={t("recentShops")}
                        action={
                            <Link
                                href={routes.tenants.list.generate()}
                                className="inline-flex items-center gap-1 text-link text-sm underline-offset-4 hover:underline"
                            >
                                {t("viewAll")}
                                <ChevronEnd className="size-3.5" aria-hidden="true" />
                            </Link>
                        }
                    />
                    <div className="mission-panel overflow-hidden">
                        <Table className="console-table">
                            <TableHeader>
                                <TableRow>
                                    <TableHead>{tt("colName")}</TableHead>
                                    <TableHead>{tt("colStatus")}</TableHead>
                                    <TableHead>{tt("colPlan")}</TableHead>
                                    <TableHead>{tt("colHealth")}</TableHead>
                                    <TableHead className="text-end">{tt("colBalance")}</TableHead>
                                    <TableHead className="text-end">{tt("colOrders")}</TableHead>
                                    <TableHead className="text-end">{tt("colRevenue")}</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {tenants.isPending ? (
                                    ["r1", "r2", "r3", "r4"].map((k) => (
                                        <TableRow key={k}>
                                            <TableCell colSpan={7}>
                                                <Skeleton className="h-5 w-full" />
                                            </TableCell>
                                        </TableRow>
                                    ))
                                ) : tenants.isError && !tenants.data ? (
                                    <TableRow>
                                        <TableCell colSpan={7} className="py-8 text-center">
                                            <div role="alert" className="flex flex-col items-center gap-3">
                                                <span className="text-muted-foreground text-sm">{tc("error")}</span>
                                                <Button size="sm" variant="outline" onClick={() => tenants.refetch()}>
                                                    {tc("retry")}
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ) : tenants.data && tenants.data.data.length > 0 ? (
                                    tenants.data.data.slice(0, 8).map((shop) => (
                                        <TableRow key={shop.id} className="transition-colors hover:bg-accent">
                                            <TableCell>
                                                <ShopNameCell
                                                    id={shop.id}
                                                    name={shop.name}
                                                    slug={shop.slug}
                                                    badge={shop.signup ? <SelfServeChip /> : undefined}
                                                />
                                            </TableCell>
                                            <TableCell>
                                                <ShopStatusCell
                                                    status={shop.status}
                                                    maintenance={shop.maintenance_mode}
                                                    maintenanceMessage={shop.maintenance_message}
                                                    pauseReason={shop.pause_reason}
                                                />
                                            </TableCell>
                                            <TableCell className="text-muted-foreground">{shop.plan.name}</TableCell>
                                            <TableCell>
                                                <HealthScore health={shop.health} />
                                            </TableCell>
                                            <TableCell className="text-end">
                                                <BalanceCell billing={shop.billing} />
                                            </TableCell>
                                            <TableCell className="text-end">
                                                {formatNumber(shop.kpis.orders_30d, locale)}
                                            </TableCell>
                                            <TableCell className="text-end">
                                                <Money value={shop.kpis.revenue_30d} currency={shop.currency_code} compact />
                                            </TableCell>
                                        </TableRow>
                                    ))
                                ) : (
                                    <TableRow>
                                        <TableCell colSpan={7} className="py-10 text-center text-muted-foreground text-sm">
                                            {t("empty")}
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </div>
                </section>
            </Reveal>
            <ShopActionDialogs request={action} onClose={() => setAction(null)} />
        </Page>
    );
}

/** Tiny currency switch for the GMV tile when the fleet sells in more than one currency. */
function CurrencyPicker({
    codes,
    value,
    onChange,
    label,
}: {
    codes: string[];
    value: string | undefined;
    onChange: (code: string) => void;
    label: string;
}) {
    return (
        <fieldset className="inline-flex gap-1">
            <legend className="sr-only">{label}</legend>
            {codes.map((code) => (
                <button
                    key={code}
                    type="button"
                    aria-pressed={code === value}
                    onClick={() => onChange(code)}
                    className={cn(
                        "rounded px-1.5 font-mono text-[10px] leading-4 ring-1 ring-border ring-inset",
                        code === value ? "bg-secondary-hover text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                >
                    {code}
                </button>
            ))}
        </fieldset>
    );
}
