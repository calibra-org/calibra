"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { AttentionCard, BillingKpiTiles } from "#/components/billing/BillingOverview";
import { PageHeader } from "#/components/PageHeader";
import { Reveal } from "#/components/Reveal";
import { bandLabel } from "#/components/shop/HealthTab";
import { ShopActionDialogs, type ShopActionRequest } from "#/components/shop/ShopActionDialogs";
import { StatCard } from "#/components/StatCard";
import { healthBandTone, StatusPill, tenantStatusTone } from "#/components/StatusPill";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { Store, TriangleAlert, Wallet } from "#/icons";
import { formatMoney, formatMoneyExact, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useOverview, useTenants } from "#/lib/queries";
import type { OverviewHealth } from "#/lib/types";
import { cn } from "#/lib/utils";

/** Segmented bar of the fleet by lifecycle status — active / suspended / archived. */
function FleetStatusStrip({ active, suspended, archived }: { active: number; suspended: number; archived: number }) {
    const t = useTranslations("Overview");
    const tt = useTranslations("Tenants");
    const locale = useLocale();
    const total = Math.max(1, active + suspended + archived);
    const segments = [
        { key: "active", value: active, bar: "bg-success", label: tt("statusActive") },
        { key: "suspended", value: suspended, bar: "bg-warning", label: tt("statusSuspended") },
        { key: "archived", value: archived, bar: "bg-muted-foreground/50", label: tt("statusArchived") },
    ];

    return (
        <div className="mission-panel p-4">
            <p className="mb-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">{t("fleetStatus")}</p>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
                {segments.map((segment) => (
                    <div
                        key={segment.key}
                        className={cn("h-full transition-[width] duration-500", segment.bar)}
                        style={{ width: `${(segment.value / total) * 100}%` }}
                    />
                ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
                {segments.map((segment) => (
                    <span key={segment.key} className="inline-flex items-center gap-1.5 text-sm">
                        <span className={cn("size-2 rounded-full", segment.bar)} aria-hidden="true" />
                        <span className="text-muted-foreground">{segment.label}</span>
                        <span className="font-medium tabular-nums">{formatNumber(segment.value, locale)}</span>
                    </span>
                ))}
            </div>
        </div>
    );
}

/**
 * Fleet health distribution (§6.2): a segmented bar of live shops by band, each segment and legend
 * entry linking to the shops list filtered to that band. Never-scored shops count as unknown.
 */
function HealthDistribution({ health }: { health: OverviewHealth }) {
    const t = useTranslations("Overview");
    const th = useTranslations("Health");
    const locale = useLocale();
    const total = Math.max(1, health.healthy + health.warning + health.critical + health.unknown);
    const segments = [
        { key: "healthy", value: health.healthy, bar: "bg-success" },
        { key: "warning", value: health.warning, bar: "bg-warning" },
        { key: "critical", value: health.critical, bar: "bg-danger" },
        { key: "unknown", value: health.unknown, bar: "bg-muted-foreground/40" },
    ] as const;

    return (
        <div className="mission-panel p-4">
            <p className="mb-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">{t("healthDistribution")}</p>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
                {segments.map((segment) =>
                    segment.value > 0 ? (
                        <Link
                            key={segment.key}
                            href={`/tenants?health=${segment.key}`}
                            aria-label={`${bandLabel(th, segment.key)}: ${formatNumber(segment.value, locale)}`}
                            className={cn("h-full transition-[width] duration-500 hover:opacity-80", segment.bar)}
                            style={{ width: `${(segment.value / total) * 100}%` }}
                        />
                    ) : null,
                )}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
                {segments.map((segment) => (
                    <Link
                        key={segment.key}
                        href={`/tenants?health=${segment.key}`}
                        className="inline-flex items-center gap-1.5 text-sm hover:underline"
                    >
                        <span className={cn("size-2 rounded-full", segment.bar)} aria-hidden="true" />
                        <span className="text-muted-foreground">{bandLabel(th, segment.key)}</span>
                        <span className="font-medium tabular-nums">{formatNumber(segment.value, locale)}</span>
                    </Link>
                ))}
            </div>
        </div>
    );
}

export function OverviewView() {
    const t = useTranslations("Overview");
    const tt = useTranslations("Tenants");
    const tc = useTranslations("Common");
    const ta = useTranslations("Attention");
    const th = useTranslations("Health");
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
        <div className="flex flex-col gap-6">
            <PageHeader title={t("title")} />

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
                    {/* Row 1 (§6.2): MRR · Overdue · Due for suspension · Collected 30d · Active shops · Fleet GMV 30d (3 per row below 2xl so exact toman never wraps). */}
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
                        <BillingKpiTiles billing={overview.data?.billing} />
                        {overview.isPending || !overview.data ? (
                            ["s1", "s2"].map((k) => <Skeleton key={k} className="h-28 rounded-lg" />)
                        ) : (
                            <>
                                <Link href="/tenants?tab=active" className="block rounded-lg focus-visible:outline-2">
                                    <StatCard
                                        label={t("shopsActive")}
                                        countUp={{ to: overview.data.shops.active, format: (n) => formatNumber(n, locale) }}
                                        sublabel={ta("trialing", { count: overview.data.billing.trialing_count })}
                                        icon={Store}
                                    />
                                </Link>
                                <StatCard
                                    label={t("gmv30d")}
                                    value={activeGmv ? formatMoney(activeGmv.amount, activeGmv.currency_code, locale) : "—"}
                                    sublabel={
                                        gmv.length > 1 ? (
                                            <fieldset className="inline-flex gap-1">
                                                <legend className="sr-only">{t("currency")}</legend>
                                                {gmv.map((g) => (
                                                    <button
                                                        key={g.currency_code}
                                                        type="button"
                                                        aria-pressed={g.currency_code === activeGmv?.currency_code}
                                                        onClick={() => setCurrency(g.currency_code)}
                                                        className={cn(
                                                            "rounded px-1.5 py-0.5 font-mono text-[10px] ring-1 ring-border ring-inset",
                                                            g.currency_code === activeGmv?.currency_code
                                                                ? "bg-accent text-foreground"
                                                                : "text-muted-foreground hover:text-foreground",
                                                        )}
                                                    >
                                                        {g.currency_code}
                                                    </button>
                                                ))}
                                            </fieldset>
                                        ) : (
                                            t("orders30dShort", { n: formatNumber(overview.data.orders_30d, locale) })
                                        )
                                    }
                                    trend={fleetTrend !== null ? { value: fleetTrend, label: t("trendVsPrev") } : undefined}
                                    spark={fleetSpark}
                                    icon={Wallet}
                                />
                            </>
                        )}
                    </div>
                </Reveal>
            )}

            {overview.data ? (
                <Reveal delay={0.05}>
                    <div className="grid gap-3 lg:grid-cols-2">
                        <AttentionCard onSuspend={(shop) => setAction({ action: "suspend", shop })} />
                        <div className="flex flex-col gap-3">
                            <HealthDistribution health={overview.data.health} />
                            <FleetStatusStrip
                                active={overview.data.shops.active}
                                suspended={overview.data.shops.suspended}
                                archived={overview.data.shops.archived}
                            />
                        </div>
                    </div>
                </Reveal>
            ) : null}

            <Reveal delay={0.1}>
                <section>
                    <div className="mb-3 flex items-center justify-between">
                        <h2 className="font-medium text-sm">{t("recentShops")}</h2>
                        <Link href="/tenants" className="text-primary text-sm underline-offset-4 hover:underline">
                            {tt("title")}
                        </Link>
                    </div>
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
                                ) : tenants.data && tenants.data.data.length > 0 ? (
                                    tenants.data.data.slice(0, 8).map((shop) => (
                                        <TableRow key={shop.id} className="transition-colors hover:bg-accent/40">
                                            <TableCell>
                                                <Link href={`/tenants/${shop.id}`} className="font-medium hover:underline">
                                                    {shop.name}
                                                </Link>
                                                <div className="font-mono text-muted-foreground text-xs">{shop.slug}</div>
                                            </TableCell>
                                            <TableCell>
                                                <StatusPill tone={tenantStatusTone(shop.status)}>
                                                    {tt(`status${cap(shop.status)}` as "statusActive")}
                                                </StatusPill>
                                            </TableCell>
                                            <TableCell className="text-muted-foreground text-sm">{shop.plan.name}</TableCell>
                                            <TableCell>
                                                {shop.health ? (
                                                    <StatusPill tone={healthBandTone(shop.health.band)}>
                                                        <span className="tabular-nums">
                                                            {shop.health.score === null
                                                                ? bandLabel(th, shop.health.band)
                                                                : formatNumber(shop.health.score, locale)}
                                                        </span>
                                                    </StatusPill>
                                                ) : (
                                                    <span className="text-muted-foreground/50 text-xs">—</span>
                                                )}
                                            </TableCell>
                                            <TableCell
                                                className={cn(
                                                    "text-end tabular-nums",
                                                    shop.billing.overdue_since ? "text-danger" : undefined,
                                                )}
                                            >
                                                {shop.billing.balance_due > 0 ? (
                                                    formatMoneyExact(shop.billing.balance_due, locale)
                                                ) : (
                                                    <span className="text-muted-foreground/50">—</span>
                                                )}
                                            </TableCell>
                                            <TableCell className="text-end tabular-nums">
                                                {formatNumber(shop.kpis.orders_30d, locale)}
                                            </TableCell>
                                            <TableCell className="text-end tabular-nums">
                                                {formatMoney(shop.kpis.revenue_30d, shop.currency_code, locale)}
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
        </div>
    );
}

function cap(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
}
