"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { levelOf } from "#/components/charts/severity";
import { SeverityMarker } from "#/components/charts/SeverityMarker";
import { Panel } from "#/components/Panel";
import { RatedVital } from "#/components/shop/vitals-parts";
import { Sparkline } from "#/components/Sparkline";
import { StatGrid, StatTile } from "#/components/StatTile";
import { Skeleton } from "#/components/ui/skeleton";
import { Activity, Database, HardDrive, TriangleAlert } from "#/icons";
import { formatBytes, formatCount, formatDateTime, formatMoneyCompact, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useFleetVitals, useInfraTenants } from "#/lib/queries";
import { routes } from "#/lib/routes";
import type { InfraTenantUsage, InfraThreshold } from "#/lib/types";
import { cn } from "#/lib/utils";
import { vitalChangePct } from "#/lib/vitals";

import { formatMs, formatPercent } from "./format";
import { SortableTable, Unavailable, useInfraLive } from "./primitives";

/** Categorical slots for the share bars; a shop keeps its slot by id order (colour follows the entity). */
const SLOT_BG = ["bg-viz-1", "bg-viz-2", "bg-viz-3", "bg-viz-4", "bg-viz-5"];
const SHARE_SHOPS = 4;

/** A graded figure: the value in text ink, plus the status shape + word when it is past a threshold. */
export function GradedValue({ text, value, band }: { text: string; value: number | null; band: InfraThreshold | undefined }) {
    const t = useTranslations("Infra");
    const level = levelOf(value, band);
    const flagged = level === "warning" || level === "critical";
    return (
        <span className="inline-flex items-center justify-end gap-1.5">
            {flagged ? (
                <span
                    className={cn(
                        "inline-flex items-center gap-1 text-xs",
                        level === "critical" ? "text-danger" : "text-warning",
                    )}
                >
                    <SeverityMarker level={level} className="size-2.5" />
                    <span className="sr-only">{t(`level.${level}`)}</span>
                </span>
            ) : null}
            <span className={cn(flagged && "font-medium")}>{text}</span>
        </span>
    );
}

/**
 * Stacked share of one resource across the {@link SHARE_SHOPS} heaviest shops + everyone else.
 * Shops keep one colour across all three bars (slot by id), the legend above names them, and each
 * bar carries its own figures as text, so the colour is never the only cue.
 */
function ShareBar({
    label,
    total,
    parts,
    format,
}: {
    label: string;
    total: number;
    parts: Array<{ id: number; slot: number; value: number }>;
    format: (n: number) => string;
}) {
    const t = useTranslations("Infra");
    const locale = useLocale();
    const shown = parts.reduce((s, p) => s + p.value, 0);
    const rest = Math.max(0, total - shown);
    const top = parts[0];
    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-medium">{label}</span>
                <span className="text-muted-foreground tabular-nums">
                    {total > 0 && top
                        ? t("shops.topShare", { share: formatPercent(top.value / total, locale), total: format(total) })
                        : format(total)}
                </span>
            </div>
            <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                {total > 0
                    ? parts
                          .filter((p) => p.value > 0)
                          .map((p) => (
                              <span
                                  key={p.id}
                                  className={cn("h-full first:rounded-s-full", SLOT_BG[p.slot % SLOT_BG.length])}
                                  style={{ flexGrow: Math.max(p.value, total * 0.02), flexBasis: 0 }}
                              />
                          ))
                    : null}
                {rest > 0 ? (
                    <span className="h-full rounded-e-full bg-border-strong" style={{ flexGrow: rest, flexBasis: 0 }} />
                ) : null}
            </div>
        </div>
    );
}

/**
 * Infrastructure → Shops: which shop is using the box. A sortable table of every shop with its
 * request volume (sparkline over the range), 5xx rate and mean latency graded by the API's bands,
 * real-user speed (LCP p75 over the last 7 days, graded, with the week-over-week change), DB-size
 * estimate, media storage, recent jobs / messages / gateway payments and business counts;
 * above it, share-of-platform bars for DB, media and requests. Each row opens that shop's Usage tab.
 */
export function ShopsTab() {
    const t = useTranslations("Infra");
    const locale = useLocale();
    const { paused, range } = useInfraLive();
    const query = useInfraTenants(range, paused);
    const data = query.data;
    const vitals = useFleetVitals();
    const lcpByShop = useMemo(() => {
        const map = new Map<number, { p75: number | null; rating: string | null; change: number | null }>();
        for (const row of vitals.data?.items ?? []) {
            const lcp = row.metrics.find((m) => m.metric === "LCP");
            if (lcp)
                map.set(row.tenant_id, { p75: lcp.p75, rating: lcp.rating, change: vitalChangePct(lcp.p75, lcp.previous_p75) });
        }
        return map;
    }, [vitals.data]);
    const errorBand = data?.thresholds.find((b) => b.key === "tenant.error_rate");
    const latencyBand = data?.thresholds.find((b) => b.key === "tenant.latency_ms");

    const share = useMemo(() => {
        const items = data?.items ?? [];
        const sum = (pick: (i: InfraTenantUsage) => number) => items.reduce((s, i) => s + pick(i), 0);
        const totals = { db: sum((i) => i.db_bytes), media: sum((i) => i.media_bytes), requests: sum((i) => i.requests) };
        const weight = (i: InfraTenantUsage) =>
            (totals.db ? i.db_bytes / totals.db : 0) +
            (totals.media ? i.media_bytes / totals.media : 0) +
            (totals.requests ? i.requests / totals.requests : 0);
        const heavy = [...items]
            .sort((a, b) => weight(b) - weight(a))
            .slice(0, SHARE_SHOPS)
            .filter((i) => weight(i) > 0);
        const slots = new Map([...heavy].sort((a, b) => a.tenant_id - b.tenant_id).map((i, index) => [i.tenant_id, index]));
        return { totals, heavy, slots };
    }, [data]);

    if (query.isError && !data) return <Unavailable reason="unreachable" />;
    if (!data) {
        return (
            <div className="flex flex-col gap-4">
                <StatGrid>
                    {["a", "b", "c", "d"].map((k) => (
                        <Skeleton key={k} className="h-[8.375rem] rounded-lg" />
                    ))}
                </StatGrid>
                <Skeleton className="h-72 w-full rounded-lg" />
            </div>
        );
    }

    const flagged = data.items.filter((i) => i.level === "warning" || i.level === "critical");
    const parts = (pick: (i: InfraTenantUsage) => number) =>
        share.heavy.map((i) => ({ id: i.tenant_id, slot: share.slots.get(i.tenant_id) ?? 0, value: pick(i) }));
    const busiest = [...data.items].sort((a, b) => b.requests - a.requests)[0];

    return (
        <div className={cn("flex flex-col gap-5 transition-opacity", query.isPlaceholderData && "opacity-60")}>
            <StatGrid className="md:grid-cols-4 2xl:grid-cols-4">
                <StatTile
                    label={t("shops.requests")}
                    icon={Activity}
                    value={formatCount(share.totals.requests, locale)}
                    sub={
                        busiest && busiest.requests > 0
                            ? t("shops.busiest", { name: busiest.name })
                            : t(`shops.rangeOf.${data.range}`)
                    }
                />
                <StatTile
                    label={t("shops.db")}
                    icon={Database}
                    value={formatBytes(share.totals.db, locale)}
                    sub={t("shops.dbEstimate")}
                />
                <StatTile
                    label={t("shops.media")}
                    icon={HardDrive}
                    value={formatBytes(share.totals.media, locale)}
                    sub={t("shops.shopsCount", { count: formatNumber(data.items.length, locale) })}
                />
                <StatTile
                    label={t("shops.flagged")}
                    icon={TriangleAlert}
                    value={formatCount(flagged.length, locale)}
                    sub={flagged.length > 0 ? flagged.map((i) => i.name).join("، ") : t("shops.noneFlagged")}
                    tone={flagged.some((i) => i.level === "critical") ? "danger" : flagged.length > 0 ? "warning" : "default"}
                />
            </StatGrid>

            {share.heavy.length > 0 ? (
                <Panel title={t("shops.shareTitle")} description={t("shops.shareHint")}>
                    <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label={t("shops.shareTitle")}>
                        {[...share.heavy]
                            .sort((a, b) => a.tenant_id - b.tenant_id)
                            .map((i) => (
                                <li key={i.tenant_id} className="flex items-center gap-1.5">
                                    <span
                                        aria-hidden
                                        className={cn(
                                            "size-2 rounded-full",
                                            SLOT_BG[(share.slots.get(i.tenant_id) ?? 0) % SLOT_BG.length],
                                        )}
                                    />
                                    <bdi>{i.name}</bdi>
                                </li>
                            ))}
                        <li className="flex items-center gap-1.5 text-muted-foreground">
                            <span aria-hidden className="size-2 rounded-full bg-border-strong" />
                            {t("shops.others")}
                        </li>
                    </ul>
                    <div className="grid gap-4 md:grid-cols-3">
                        <ShareBar
                            label={t("shops.db")}
                            total={share.totals.db}
                            parts={parts((i) => i.db_bytes)}
                            format={(n) => formatBytes(n, locale)}
                        />
                        <ShareBar
                            label={t("shops.media")}
                            total={share.totals.media}
                            parts={parts((i) => i.media_bytes)}
                            format={(n) => formatBytes(n, locale)}
                        />
                        <ShareBar
                            label={t("shops.requests")}
                            total={share.totals.requests}
                            parts={parts((i) => i.requests)}
                            format={(n) => formatCount(n, locale)}
                        />
                    </div>
                </Panel>
            ) : null}

            <Panel
                title={t("shops.title")}
                description={
                    data.usage_sampled_at
                        ? t("shops.hint", { at: formatDateTime(data.usage_sampled_at, locale) })
                        : t("shops.hintNoSnapshot")
                }
                flush
            >
                <SortableTable
                    label={t("shops.title")}
                    rows={data.items}
                    rowKey={(r) => String(r.tenant_id)}
                    initialSort={{ key: "requests", dir: "desc" }}
                    columns={[
                        {
                            key: "shop",
                            header: t("shops.shop"),
                            sortValue: (r) => r.name,
                            cell: (r) => (
                                <Link
                                    href={routes.tenants.detail.generate({ id: r.tenant_id }, { tab: "usage" })}
                                    className="flex min-w-0 flex-col outline-none hover:underline focus-visible:underline"
                                >
                                    <bdi className="font-medium">{r.name}</bdi>
                                    <bdi className="text-muted-foreground text-xs" dir="ltr">
                                        {r.slug}
                                    </bdi>
                                </Link>
                            ),
                        },
                        {
                            key: "requests",
                            header: t("shops.requests"),
                            numeric: true,
                            sortValue: (r) => r.requests,
                            cell: (r) => (
                                <span className="inline-flex items-center justify-end gap-2">
                                    {r.spark.some((v) => v > 0) ? (
                                        <Sparkline data={r.spark} width={64} height={20} strokeClass="stroke-chart-1" />
                                    ) : null}
                                    <span className="min-w-12">{formatCount(r.requests, locale)}</span>
                                </span>
                            ),
                        },
                        {
                            key: "error_rate",
                            header: t("shops.errorRate"),
                            numeric: true,
                            sortValue: (r) => r.error_rate,
                            cell: (r) => (
                                <GradedValue
                                    text={r.error_rate === null ? "—" : formatPercent(r.error_rate, locale, 1)}
                                    value={r.error_rate}
                                    band={errorBand}
                                />
                            ),
                        },
                        {
                            key: "latency",
                            header: t("shops.latency"),
                            numeric: true,
                            sortValue: (r) => r.avg_latency_ms,
                            cell: (r) => (
                                <GradedValue
                                    text={formatMs(r.avg_latency_ms, locale)}
                                    value={r.requests >= data.method.min_requests_for_rate ? r.avg_latency_ms : null}
                                    band={latencyBand}
                                />
                            ),
                        },
                        {
                            key: "speed",
                            header: t("shops.speed"),
                            numeric: true,
                            sortValue: (r) => lcpByShop.get(r.tenant_id)?.p75 ?? null,
                            cell: (r) => {
                                const lcp = lcpByShop.get(r.tenant_id);
                                if (!lcp || lcp.p75 === null) return <span className="text-muted-foreground">—</span>;
                                return (
                                    <span className="inline-flex flex-col items-end">
                                        <RatedVital metric="LCP" value={lcp.p75} rating={lcp.rating} />
                                        {lcp.change !== null && lcp.change !== 0 ? (
                                            <span
                                                className={cn(
                                                    "text-xs",
                                                    lcp.change > 0 ? "text-danger" : "text-muted-foreground",
                                                )}
                                            >
                                                {t(lcp.change > 0 ? "shops.speedSlower" : "shops.speedFaster", {
                                                    percent: formatPercent(Math.abs(lcp.change) / 100, locale),
                                                })}
                                            </span>
                                        ) : null}
                                    </span>
                                );
                            },
                        },
                        {
                            key: "db",
                            header: t("shops.dbShort"),
                            numeric: true,
                            sortValue: (r) => r.db_bytes,
                            cell: (r) => formatBytes(r.db_bytes, locale),
                        },
                        {
                            key: "media",
                            header: t("shops.mediaShort"),
                            numeric: true,
                            sortValue: (r) => r.media_bytes,
                            cell: (r) => formatBytes(r.media_bytes, locale),
                        },
                        {
                            key: "jobs",
                            header: t("shops.jobs"),
                            numeric: true,
                            sortValue: (r) => r.jobs,
                            cell: (r) => formatCount(r.jobs, locale),
                        },
                        {
                            key: "messages",
                            header: t("shops.messages"),
                            numeric: true,
                            sortValue: (r) => r.sms + r.emails,
                            cell: (r) =>
                                t("shops.messagesValue", {
                                    sms: formatCount(r.sms, locale),
                                    email: formatCount(r.emails, locale),
                                }),
                        },
                        {
                            key: "payments",
                            header: t("shops.payments"),
                            numeric: true,
                            sortValue: (r) => r.payment_amount,
                            cell: (r) =>
                                r.payments > 0
                                    ? t("shops.paymentsValue", {
                                          count: formatCount(r.payments, locale),
                                          amount: formatMoneyCompact(r.payment_amount, locale),
                                      })
                                    : formatCount(0, locale),
                        },
                        {
                            key: "orders",
                            header: t("shops.orders"),
                            numeric: true,
                            sortValue: (r) => r.orders,
                            cell: (r) => formatCount(r.orders, locale),
                        },
                        {
                            key: "products",
                            header: t("shops.products"),
                            numeric: true,
                            sortValue: (r) => r.products,
                            cell: (r) => formatCount(r.products, locale),
                        },
                        {
                            key: "customers",
                            header: t("shops.customers"),
                            numeric: true,
                            sortValue: (r) => r.customers,
                            cell: (r) => formatCount(r.customers, locale),
                        },
                    ]}
                />
                <details className="group border-border-subtle border-t px-4 py-3 text-muted-foreground text-xs">
                    <summary className="cursor-pointer select-none font-medium text-muted-foreground">
                        {t("shops.methodTitle")}
                    </summary>
                    <ul className="mt-2 flex list-disc flex-col gap-1 ps-4">
                        <li>
                            {t("shops.methodDb", { count: formatNumber(data.method.db_tables.length, locale) })}{" "}
                            <bdi dir="ltr" className="font-mono">
                                {data.method.db_tables.join(", ")}
                            </bdi>
                        </li>
                        <li>{t("shops.methodTraffic", { minutes: formatNumber(data.method.traffic_window_minutes, locale) })}</li>
                        <li>{t("shops.methodRate", { n: formatNumber(data.method.min_requests_for_rate, locale) })}</li>
                        <li>{t("shops.methodRecent", { hours: formatNumber(data.method.recent_hours, locale) })}</li>
                        <li>{t("shops.methodSpeed")}</li>
                    </ul>
                </details>
            </Panel>
        </div>
    );
}
