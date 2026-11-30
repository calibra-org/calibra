"use client";

import { Button as BaseButton } from "@base-ui/react/button";
import { OverlayTarget } from "@calibra/panel-kit";
import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { CountTabs } from "#/components/CountTabs";
import { DataTable } from "#/components/DataTable";
import { StatusBadge } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { ExternalLink, ImagePlus, Link2, Pencil, Plus, Trash2 } from "#/icons";
import { formatDateTime, formatNumber } from "#/lib/format";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type AdminBanner,
    type AdminBannerPlacement,
    type BannerPlacementKey,
    useBannerPlacements,
    useBanners,
    useDeleteBanner,
    useReorderBanners,
    useUpdateBanner,
} from "#/lib/queries/banners";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { useSortableOrder } from "#/lib/queries/use-sortable-order";

import { aspectRatioOf, bannerStatusTone, draftFromBanner, emptyDraft, isExternalLink } from "./banner-form";
import { ArtworkFrame } from "./banner-preview";
import { BannerSheet } from "./banner-sheet";

/** Stable empty list so the order hook's committed ids don't change identity while loading. */
const EMPTY: AdminBanner[] = [];

type EditTarget = { kind: "new"; placement: BannerPlacementKey } | { kind: "edit"; banner: AdminBanner };

/**
 * Storefront → Banners. One tab per merchandising placement (home hero carousel, promo tiles, …)
 * with its layout, recommended artwork sizes and capacity; below, the placement's banners as an
 * ordered table — drag to reorder (settle-then-persist), flip the active switch (settle-then-
 * persist), edit in a sheet with a live preview, delete with a confirm.
 */
export function BannersView() {
    const t = useTranslations("Banners");
    const locale = useLocale() as Locale;
    const placements = useBannerPlacements();
    const [active, setActive] = useState<BannerPlacementKey>("home_hero");
    const [editing, setEditing] = useState<EditTarget | null>(null);

    const list = placements.data ?? [];
    const placement = list.find((row) => row.key === active) ?? null;

    if (placements.isPending) {
        return (
            <div className="flex flex-col gap-3">
                <Skeleton className="h-9 w-64 rounded-md" />
                <Skeleton className="h-24 w-full rounded-xl" />
                {["a", "b", "c"].map((row) => (
                    <Skeleton key={row} className="h-20 w-full rounded-md" />
                ))}
            </div>
        );
    }
    if (placements.data === undefined || placement === null) {
        return <LoadError onRetry={() => placements.refetch()} />;
    }

    const full = placement.banner_count >= placement.max_banners;

    return (
        <div className="flex flex-col gap-5">
            <CountTabs<BannerPlacementKey>
                tabs={list.map((row) => ({ key: row.key, label: t(`placements.${row.key}.name`), count: row.banner_count }))}
                value={active}
                onChange={setActive}
                locale={locale}
                aria-label={t("placementsLabel")}
            />
            <PlacementSummary
                placement={placement}
                locale={locale}
                onAdd={() => setEditing({ kind: "new", placement: placement.key })}
                full={full}
            />
            <BannerList placement={placement} locale={locale} onEdit={(banner) => setEditing({ kind: "edit", banner })} />

            <OverlayTarget target={editing} identity={(target) => (target.kind === "new" ? "new" : target.banner.id)}>
                {(target, { open }) => {
                    const owner = list.find(
                        (row) => row.key === (target.kind === "new" ? target.placement : target.banner.placement),
                    );
                    return owner ? (
                        <BannerSheet
                            open={open}
                            placement={owner}
                            initial={target.kind === "new" ? emptyDraft(target.placement) : draftFromBanner(target.banner)}
                            onClose={() => setEditing(null)}
                        />
                    ) : null;
                }}
            </OverlayTarget>
        </div>
    );
}

function LoadError({ onRetry }: { onRetry: () => void }) {
    const commonT = useTranslations("Common");
    return (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed py-12 text-center">
            <p className="text-muted-foreground text-sm">{commonT("errorLoading")}</p>
            <Button variant="outline" size="sm" onClick={onRetry}>
                {commonT("retry")}
            </Button>
        </div>
    );
}

interface PlacementSummaryProps {
    placement: AdminBannerPlacement;
    locale: Locale;
    full: boolean;
    onAdd: () => void;
}

function PlacementSummary({ placement, locale, full, onAdd }: PlacementSummaryProps) {
    const t = useTranslations("Banners");
    const n = (value: number) => formatNumber(value, locale);
    return (
        <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
                <h2 className="font-semibold text-base">{t(`placements.${placement.key}.name`)}</h2>
                <p className="text-muted-foreground text-sm">{t(`placements.${placement.key}.description`)}</p>
                <p className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs">
                    <span>{t(`layouts.${placement.layout}`)}</span>
                    <span>
                        {t("sizes", {
                            width: n(placement.desktop.width),
                            height: n(placement.desktop.height),
                            mobileWidth: n(placement.mobile.width),
                            mobileHeight: n(placement.mobile.height),
                        })}
                    </span>
                    <span>
                        {t("capacity", {
                            count: n(placement.banner_count),
                            max: n(placement.max_banners),
                            live: n(placement.live_count),
                        })}
                    </span>
                </p>
            </div>
            <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
                <Button onClick={onAdd} disabled={full}>
                    <Plus className="size-4" aria-hidden="true" />
                    {t("add")}
                </Button>
                {full ? <span className="text-muted-foreground text-xs">{t("full")}</span> : null}
            </div>
        </div>
    );
}

interface BannerListProps {
    placement: AdminBannerPlacement;
    locale: Locale;
    onEdit: (banner: AdminBanner) => void;
}

function BannerList({ placement, locale, onEdit }: BannerListProps) {
    const t = useTranslations("Banners");
    const sortableT = useTranslations("Sortable");
    const commonT = useTranslations("Common");
    const { data, isPending, isPlaceholderData, refetch } = useBanners(placement.key);
    const reorder = useReorderBanners(placement.key);
    const remove = useDeleteBanner();
    const [deleting, setDeleting] = useState<AdminBanner | null>(null);
    const order = useSortableOrder({
        items: data ?? EMPTY,
        getId: (row: AdminBanner) => row.id,
        persist: reorder.mutateAsync,
    });
    const aspect = aspectRatioOf(placement.desktop);
    const label = (row: AdminBanner) =>
        row.translations.find((tr) => tr.locale === locale)?.alt || t("untitled", { id: formatNumber(row.id, locale) });

    if (isPending) {
        return (
            <div className="flex flex-col gap-3">
                {["a", "b", "c"].map((row) => (
                    <Skeleton key={row} className="h-20 w-full rounded-md" />
                ))}
            </div>
        );
    }
    if (data === undefined) return <LoadError onRetry={() => refetch()} />;
    if (data.length === 0) {
        return (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed py-12 text-center">
                <ImagePlus className="size-6 text-muted-foreground" aria-hidden="true" />
                <p className="font-medium text-sm">{t("empty.title")}</p>
                <p className="max-w-md text-muted-foreground text-xs">{t(`empty.${placement.key}`)}</p>
            </div>
        );
    }

    return (
        <>
            <p className="-mb-2 text-muted-foreground text-xs">{sortableT("hint")}</p>
            <DataTable<AdminBanner>
                columns={[
                    {
                        id: "artwork",
                        header: t("columns.artwork"),
                        card: "title",
                        className: "w-48",
                        cell: (row) => (
                            <BaseButton
                                onClick={() => onEdit(row)}
                                className="block w-40 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label={t("editAria", { name: label(row) })}
                            >
                                <ArtworkFrame url={row.desktop_media?.preview_url ?? null} aspectRatio={aspect} alt="" />
                            </BaseButton>
                        ),
                    },
                    {
                        id: "details",
                        header: t("columns.details"),
                        cell: (row) => (
                            <div className="flex min-w-0 flex-col gap-1">
                                <span className="truncate font-medium">{label(row)}</span>
                                <LinkSummary link={row.link_url} />
                                <span className="text-muted-foreground text-xs">{scheduleSummary(row, locale, t)}</span>
                            </div>
                        ),
                    },
                    {
                        id: "status",
                        header: t("columns.status"),
                        cell: (row) => <StatusBadge tone={bannerStatusTone(row.status)}>{t(`status.${row.status}`)}</StatusBadge>,
                    },
                    {
                        id: "active",
                        header: t("columns.active"),
                        cell: (row) => <ActiveSwitch banner={row} label={label(row)} />,
                    },
                    {
                        id: "actions",
                        header: <span className="sr-only">{commonT("actions")}</span>,
                        className: "w-24 text-end",
                        pinned: "end",
                        card: "actions",
                        cell: (row) => (
                            <div className="flex justify-end gap-1">
                                <IconButton variant="ghost" size="sm" aria-label={commonT("edit")} onClick={() => onEdit(row)}>
                                    <Pencil aria-hidden="true" />
                                </IconButton>
                                <IconButton
                                    variant="ghost"
                                    size="sm"
                                    tone="danger"
                                    aria-label={commonT("delete")}
                                    onClick={() => setDeleting(row)}
                                >
                                    <Trash2 aria-hidden="true" />
                                </IconButton>
                            </div>
                        ),
                    },
                ]}
                stackOnMobile
                rows={order.ordered}
                getRowKey={(row) => row.id}
                isRefetching={isPlaceholderData}
                sortable={{
                    id: `banners-${placement.key}`,
                    getLabel: label,
                    onReorder: (ids) => order.reorder(ids as number[]),
                    disabled: order.isSaving,
                }}
                emptyState="—"
            />
            <OverlayTarget target={deleting} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setDeleting(null);
                        }}
                        title={t("delete.title")}
                        description={t("delete.description", { name: label(row) })}
                        confirmLabel={commonT("delete")}
                        cancelLabel={commonT("cancel")}
                        tone="danger"
                        onConfirm={async () => {
                            try {
                                await remove.mutateAsync(row.id);
                                setDeleting(null);
                            } catch (error) {
                                toast.add({
                                    title: proxyErrorMessage(error) ?? commonT("deleteFailed"),
                                    timeout: 4000,
                                    data: { tone: "error" },
                                });
                                throw error;
                            }
                        }}
                    />
                )}
            </OverlayTarget>
        </>
    );
}

function LinkSummary({ link }: { link: string | null }) {
    const t = useTranslations("Banners");
    if (!link) return <span className="text-muted-foreground text-xs">{t("noLink")}</span>;
    const Icon = isExternalLink(link) ? ExternalLink : Link2;
    return (
        <span className="inline-flex min-w-0 items-center gap-1 text-muted-foreground text-xs">
            <Icon className="size-3 shrink-0" aria-hidden="true" />
            <bdi dir="ltr" className="truncate">
                {link}
            </bdi>
        </span>
    );
}

function scheduleSummary(row: AdminBanner, locale: Locale, t: ReturnType<typeof useTranslations<"Banners">>): string {
    const start = row.starts_at ? formatDateTime(row.starts_at, locale) : null;
    const end = row.ends_at ? formatDateTime(row.ends_at, locale) : null;
    if (start && end) return t("schedule.between", { start, end });
    if (start) return t("schedule.from", { start });
    if (end) return t("schedule.until", { end });
    return t("schedule.always");
}

/**
 * The row's active switch, settle-then-persist: the switch flips at once, the PATCH fires once the
 * operator stops toggling, and only when the settled value differs from the server's.
 */
function ActiveSwitch({ banner, label }: { banner: AdminBanner; label: string }) {
    const t = useTranslations("Banners");
    const update = useUpdateBanner();
    const { pending, setPending } = useSettleMutation({
        committedValue: banner.is_active,
        mutate: async (next: boolean) => {
            try {
                await update.mutateAsync({ id: banner.id, body: { is_active: next } });
            } catch (error) {
                toast.add({ title: proxyErrorMessage(error) ?? t("toggleError"), timeout: 4000, data: { tone: "error" } });
                throw error;
            }
        },
    });
    return (
        <Switch checked={pending} onCheckedChange={(next) => setPending(next)} aria-label={t("activeAria", { name: label })} />
    );
}
