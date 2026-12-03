"use client";

import { useLocale, useTranslations } from "next-intl";

import { InlineEmpty, Panel } from "#/components/Panel";
import { StatGrid, StatTile } from "#/components/StatTile";
import { Skeleton } from "#/components/ui/skeleton";
import { Archive, Boxes, HardDrive, ImageIcon, TriangleAlert } from "#/icons";
import { formatBytes, formatCount, formatDateTime, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useInfraOverview, useInfraSeries, useInfraStorage } from "#/lib/queries";
import { routes } from "#/lib/routes";
import type { InfraLevel } from "#/lib/types";

import { formatDuration, formatPercent } from "./format";
import { InfraChart, pickSeries } from "./InfraChart";
import { Facts, LevelPill, SortableTable, Unavailable, UsageBar, useInfraLive } from "./primitives";

/** Storage & Backups: media footprint per shop (from the media table), growth, last backup. */
export function StorageTab() {
    const t = useTranslations("Infra");
    const locale = useLocale();
    const { paused, range } = useInfraLive();
    const query = useInfraStorage(paused);
    /** Same cached snapshot the header reads — the backup level comes from the API's thresholds, never a copy here. */
    const overview = useInfraOverview(paused);
    const series = useInfraSeries("storage", range, paused);
    const data = query.data;

    if (!data) {
        return (
            <StatGrid>
                {["a", "b", "c"].map((k) => (
                    <Skeleton key={k} className="h-[8.375rem] rounded-lg" />
                ))}
            </StatGrid>
        );
    }
    const { media, backups, bucket } = data;
    const total = media.available ? (media.bytes ?? 0) : 0;
    const level: InfraLevel = backups.available
        ? (overview.data?.status.checks.find((c) => c.key === "backup_age")?.level ?? "unknown")
        : "unknown";

    return (
        <div className="flex flex-col gap-5">
            <StatGrid className="md:grid-cols-4 2xl:grid-cols-4">
                <StatTile
                    label={t("storage.bytes")}
                    icon={HardDrive}
                    value={media.available ? formatBytes(total, locale) : "—"}
                    sub={t("storage.originals")}
                    empty={!media.available}
                />
                <StatTile
                    label={t("storage.objects")}
                    icon={ImageIcon}
                    value={media.available ? formatCount(media.objects ?? 0, locale) : "—"}
                    sub={
                        media.available ? t("storage.variants", { count: formatNumber(media.variants ?? 0, locale) }) : undefined
                    }
                    empty={!media.available}
                />
                <StatTile
                    label={t("storage.tenants")}
                    icon={Boxes}
                    value={media.available ? formatCount((media.tenants ?? []).length, locale) : "—"}
                    sub={t("storage.withMedia")}
                    empty={!media.available}
                />
                <StatTile
                    label={t("tile.backup")}
                    icon={Archive}
                    value={
                        backups.available
                            ? backups.last
                                ? t("tile.ago", { age: formatDuration((backups.age_hours ?? 0) * 3600, locale) })
                                : t("tile.never")
                            : "—"
                    }
                    sub={backups.available ? t(`level.${level}`) : t(`reason.${backups.reason ?? "error"}`)}
                    tone={level === "critical" ? "danger" : level === "warning" ? "warning" : "default"}
                    empty={!backups.available}
                />
            </StatGrid>

            <div className="grid gap-4 xl:grid-cols-3">
                <Panel title={t("storage.topTenants")} description={t("storage.topHint")} flush className="xl:col-span-2">
                    {media.available ? (
                        <SortableTable
                            label={t("storage.topTenants")}
                            rows={media.tenants ?? []}
                            rowKey={(r) => String(r.tenant_id)}
                            initialSort={{ key: "bytes", dir: "desc" }}
                            empty={<InlineEmpty>{t("storage.empty")}</InlineEmpty>}
                            columns={[
                                {
                                    key: "shop",
                                    header: t("storage.shop"),
                                    sortValue: (r) => r.name ?? r.slug ?? String(r.tenant_id),
                                    cell: (r) => (
                                        <Link
                                            href={routes.tenants.detail.generate({ id: r.tenant_id })}
                                            className="font-medium hover:underline"
                                        >
                                            <bdi>{r.name ?? r.slug ?? `#${r.tenant_id}`}</bdi>
                                        </Link>
                                    ),
                                },
                                {
                                    key: "objects",
                                    header: t("storage.objects"),
                                    numeric: true,
                                    sortValue: (r) => r.objects,
                                    cell: (r) => formatNumber(r.objects, locale),
                                },
                                {
                                    key: "bytes",
                                    header: t("storage.bytes"),
                                    numeric: true,
                                    sortValue: (r) => r.bytes,
                                    cell: (r) => formatBytes(r.bytes, locale),
                                },
                                {
                                    key: "share",
                                    header: t("storage.share"),
                                    className: "w-40",
                                    sortValue: (r) => r.bytes,
                                    cell: (r) => (
                                        <div className="flex items-center gap-2">
                                            <UsageBar ratio={total > 0 ? r.bytes / total : 0} level="unknown" />
                                            <span className="w-10 shrink-0 text-end text-muted-foreground text-xs tabular-nums">
                                                {formatPercent(total > 0 ? r.bytes / total : 0, locale)}
                                            </span>
                                        </div>
                                    ),
                                },
                            ]}
                        />
                    ) : (
                        <div className="p-4">
                            <Unavailable reason={media.reason} />
                        </div>
                    )}
                </Panel>
                <div className="flex flex-col gap-4">
                    <Panel title={t("storage.bucket")} description={t("storage.bucketHint")}>
                        <Facts
                            items={[
                                { label: t("storage.provider"), value: t(`storage.provider_${bucket.provider}`) },
                                { label: t("storage.bucketName"), value: <bdi dir="ltr">{bucket.bucket ?? "—"}</bdi> },
                                { label: t("storage.endpoint"), value: <bdi dir="ltr">{bucket.endpoint_host ?? "—"}</bdi> },
                                { label: t("storage.publicHost"), value: <bdi dir="ltr">{bucket.public_host ?? "—"}</bdi> },
                            ]}
                        />
                    </Panel>
                    <Panel title={t("backups.title")} action={backups.available ? <LevelPill level={level} /> : undefined}>
                        {backups.available ? (
                            backups.last ? (
                                <div className="flex flex-col gap-3">
                                    {level !== "ok" ? (
                                        <InlineEmpty icon={TriangleAlert}>
                                            {t("backups.stale", { hours: formatNumber(26, locale) })}
                                        </InlineEmpty>
                                    ) : null}
                                    <Facts
                                        items={[
                                            {
                                                label: t("backups.finished"),
                                                value: formatDateTime(backups.last.finished_at, locale),
                                            },
                                            {
                                                label: t("backups.age"),
                                                value: formatDuration((backups.age_hours ?? 0) * 3600, locale),
                                            },
                                            {
                                                label: t("backups.size"),
                                                value: backups.last.size_bytes
                                                    ? formatBytes(backups.last.size_bytes, locale)
                                                    : "—",
                                            },
                                            {
                                                label: t("backups.files"),
                                                value: <bdi dir="ltr">{backups.last.files.join(", ") || "—"}</bdi>,
                                            },
                                            { label: t("backups.encrypted"), value: backups.last.encrypted ? t("yes") : t("no") },
                                            { label: t("backups.offbox"), value: backups.last.offbox ? t("yes") : t("no") },
                                        ]}
                                    />
                                </div>
                            ) : (
                                <InlineEmpty icon={TriangleAlert}>{t("backups.none")}</InlineEmpty>
                            )
                        ) : (
                            <Unavailable reason={backups.reason} />
                        )}
                    </Panel>
                </div>
            </div>

            <InfraChart
                title={t("chart.media")}
                description={t("chart.mediaHint")}
                series={pickSeries(series.data?.series, "storage.media_bytes", undefined, t("chart.media"))}
                range={range}
                format={(v) => formatBytes(v, locale)}
                loading={series.isLoading}
            />
        </div>
    );
}
