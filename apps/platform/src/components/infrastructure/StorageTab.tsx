"use client";

import { useTranslations } from "next-intl";

import { InlineEmpty, Panel } from "#/components/Panel";
import { StatGrid, StatTile } from "#/components/StatTile";
import { Skeleton } from "#/components/ui/skeleton";
import { Archive, Boxes, HardDrive, ImageIcon, TriangleAlert } from "#/icons";
import { RouteLink } from "#/lib/i18n/english-scope";
import { useInfraOverview, useInfraSeries, useInfraStorage } from "#/lib/queries";
import { routes } from "#/lib/routes";
import type { InfraLevel } from "#/lib/types";

import { InfraChart, pickSeries } from "./InfraChart";
import { Facts, Mono, Unavailable, useInfraFormat, useInfraLive } from "./primitives";
import { LevelPill, SortableTable, UsageBar } from "./shared";

/** Storage & Backups: media footprint per shop (from the media table), growth, last backup. */
export function StorageTab() {
    const t = useTranslations("Infra");
    const tm = useTranslations("Monitoring");
    const f = useInfraFormat();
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
                    value={media.available ? f.bytes(total) : "—"}
                    sub={t("storage.originals")}
                    empty={!media.available}
                />
                <StatTile
                    label={t("storage.objects")}
                    icon={ImageIcon}
                    value={media.available ? f.count(media.objects ?? 0) : "—"}
                    sub={media.available ? t("storage.variants", { count: f.number(media.variants ?? 0) }) : undefined}
                    empty={!media.available}
                />
                <StatTile
                    label={t("storage.tenants")}
                    icon={Boxes}
                    value={media.available ? f.count((media.tenants ?? []).length) : "—"}
                    sub={t("storage.withMedia")}
                    empty={!media.available}
                />
                <StatTile
                    label={t("tile.backup")}
                    icon={Archive}
                    value={
                        backups.available
                            ? backups.last
                                ? t("tile.ago", { age: f.duration((backups.age_hours ?? 0) * 3600) })
                                : t("tile.never")
                            : "—"
                    }
                    sub={backups.available ? tm(`level.${level}`) : t(`reason.${backups.reason ?? "error"}`)}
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
                                        <RouteLink
                                            href={routes.tenants.detail.generate({ id: r.tenant_id })}
                                            className="font-medium hover:underline"
                                        >
                                            <bdi>{r.name ?? r.slug ?? `#${r.tenant_id}`}</bdi>
                                        </RouteLink>
                                    ),
                                },
                                {
                                    key: "objects",
                                    header: t("storage.objects"),
                                    numeric: true,
                                    sortValue: (r) => r.objects,
                                    cell: (r) => f.number(r.objects),
                                },
                                {
                                    key: "bytes",
                                    header: t("storage.bytes"),
                                    numeric: true,
                                    sortValue: (r) => r.bytes,
                                    cell: (r) => f.bytes(r.bytes),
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
                                                {f.percent(total > 0 ? r.bytes / total : 0)}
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
                                {
                                    label: t("storage.bucketName"),
                                    value: <Mono className="text-sm">{bucket.bucket ?? "—"}</Mono>,
                                },
                                {
                                    label: t("storage.endpoint"),
                                    value: <Mono className="text-sm">{bucket.endpoint_host ?? "—"}</Mono>,
                                    title: bucket.endpoint_host ?? undefined,
                                },
                                {
                                    label: t("storage.publicHost"),
                                    value: <Mono className="text-sm">{bucket.public_host ?? "—"}</Mono>,
                                    title: bucket.public_host ?? undefined,
                                },
                            ]}
                        />
                    </Panel>
                    <Panel title={t("backups.title")} action={backups.available ? <LevelPill level={level} /> : undefined}>
                        {backups.available ? (
                            backups.last ? (
                                <div className="flex flex-col gap-3">
                                    {level !== "ok" ? (
                                        <InlineEmpty icon={TriangleAlert}>
                                            {t("backups.stale", { hours: f.number(26) })}
                                        </InlineEmpty>
                                    ) : null}
                                    <Facts
                                        items={[
                                            {
                                                label: t("backups.finished"),
                                                value: f.dateTime(backups.last.finished_at),
                                            },
                                            {
                                                label: t("backups.age"),
                                                value: f.duration((backups.age_hours ?? 0) * 3600),
                                            },
                                            {
                                                label: t("backups.size"),
                                                value: backups.last.size_bytes ? f.bytes(backups.last.size_bytes) : "—",
                                            },
                                            {
                                                label: t("backups.files"),
                                                value: <Mono className="text-sm">{backups.last.files.join(", ") || "—"}</Mono>,
                                                title: backups.last.files.join("\n"),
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
                format={(v) => f.bytes(v)}
                loading={series.isLoading}
            />
        </div>
    );
}
