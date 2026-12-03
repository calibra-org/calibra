"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useMemo, useState } from "react";

import { CountTabs } from "#/components/CountTabs";
import { DataTable } from "#/components/DataTable";
import { EmptyState } from "#/components/empty-state";
import { PageHeader } from "#/components/PageHeader";
import { SettingRow } from "#/components/record/setting-row";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import {
    DataGridCellDate,
    DataGridCellEntity,
    DataGridCellImage,
    DataGridCellMeter,
    DataGridCellMoney,
    DataGridCellStatus,
} from "#/components/ui/data-grid/cells";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { Package, Pencil, Plus, Trash2 } from "#/icons";
import { formatDate } from "#/lib/format";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type AdminDeal,
    type DealFilter,
    useDeals,
    useDeleteDeal,
    useReorderDeals,
    useUpdateDeal,
} from "#/lib/queries/marketing";
import { useSettingsGroup, useUpdateSettingsGroup } from "#/lib/queries/settings-groups";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { useSortableOrder } from "#/lib/queries/use-sortable-order";

import { bulkDealSheet, dealSheet } from "./deal-sheet-definition";
import { DEAL_STATUS_TONE } from "./deal-status";

/** Stable empty list so the order hook's committed ids don't change identity while loading. */
const NO_DEALS: AdminDeal[] = [];

const FILTERS: readonly DealFilter[] = ["all", "live", "scheduled", "sold_out", "ended", "inactive"];

/**
 * Marketing → Deals: the curated «شگفت‌انگیز» offers in their storefront order. Rows drag to reorder
 * (on the "all" tab, where the whole set is visible), show the deal price against the regular price
 * with the discount, the window, a sold / cap bar and a status pill; the active switch and the
 * "fall back to on-sale products" switch write through settle-then-persist.
 */
export function DealsView() {
    const t = useTranslations("Marketing.deals");
    const commonT = useTranslations("Common");
    const tShared = useTranslations("EmptyState");
    const locale = useLocale() as Locale;
    const [filter, setFilter] = useState<DealFilter>("all");
    const deals = useDeals(filter);
    const reorderMutation = useReorderDeals();
    const remove = useDeleteDeal();
    const order = useSortableOrder({
        items: deals.data?.data ?? NO_DEALS,
        getId: (row: AdminDeal) => row.id,
        persist: reorderMutation.mutateAsync,
    });
    const [deleting, setDeleting] = useState<AdminDeal | null>(null);
    /** The deal sheet and «افزودن» are `?sheets=` layers: Back closes them, and leaving and coming Back reopens them. */
    const openDeal = dealSheet.useOpen();
    const openBulk = bulkDealSheet.useOpen();
    const setEditing = useCallback((row: AdminDeal) => openDeal({ id: row.id }), [openDeal]);
    const setAdding = useCallback(() => openBulk({}), [openBulk]);
    /** J / K inside the deal sheet walk the rows in the order on screen. */
    dealSheet.usePublishSequence(useMemo(() => order.ordered.map((row) => ({ id: row.id })), [order.ordered]));
    const counts = deals.data?.meta.counts;

    const confirmDelete = () => {
        if (deleting === null) return;
        remove.mutate(deleting.id, {
            onSuccess: () => toast.add({ title: t("deleted"), timeout: 2500, data: { tone: "success" } }),
            onError: (error) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("deleteError"), timeout: 4000, data: { tone: "error" } }),
            onSettled: () => setDeleting(null),
        });
    };

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                primaryAction={
                    <Button variant="primary" size="sm" onClick={setAdding}>
                        <Plus aria-hidden="true" />
                        {t("add")}
                    </Button>
                }
            />
            <FallbackSwitch />
            <CountTabs
                tabs={FILTERS.map((key) => ({ key, label: t(`filters.${key}`), count: counts?.[key] }))}
                value={filter}
                onChange={setFilter}
                locale={locale}
                aria-label={t("filtersLabel")}
            />
            <DataTable
                isRefetching={deals.isPlaceholderData}
                stackOnMobile
                rows={order.ordered}
                onRowOpen={setEditing}
                getRowKey={(row) => row.id}
                sortable={
                    filter === "all"
                        ? {
                              id: "deals",
                              getLabel: (row) => row.product.name ?? `#${row.product.id}`,
                              onReorder: (ids) => order.reorder(ids as number[]),
                              disabled: order.isSaving,
                          }
                        : undefined
                }
                isLoading={deals.isPending}
                emptyState={
                    filter === "all" ? (
                        <EmptyState
                            size="page"
                            illustration="coupons"
                            title={t("empty")}
                            description={t("emptyDescription")}
                            action={{ label: t("add"), onClick: setAdding }}
                        />
                    ) : (
                        <EmptyState
                            size="page"
                            intent="no-results"
                            illustration="coupons"
                            title={t("emptyFiltered", { filter: t(`filters.${filter}`) })}
                            description={t("emptyFilteredDescription")}
                            filters={[{ key: "tab", label: t(`filters.${filter}`), onRemove: () => setFilter("all") }]}
                            action={{ label: tShared("showAll"), onClick: () => setFilter("all") }}
                        />
                    )
                }
                columns={[
                    {
                        id: "product",
                        header: t("columns.product"),
                        card: "title",
                        lines: 2,
                        /** The product entity: a 32px tile, the name at 500 over the variation or SKU. */
                        cell: (row) => (
                            <div className="w-64 min-w-0 sm:w-72">
                                <DataGridCellEntity
                                    media={<DataGridCellImage src={row.product.image_url} size={8} icon={Package} />}
                                    name={row.product.name ?? `#${row.product.id}`}
                                    secondary={dealSecondary(row)}
                                />
                            </div>
                        ),
                    },
                    {
                        id: "price",
                        header: t("columns.price"),
                        lines: 2,
                        /** The deal price (500: the deal is its price) over the struck regular price and the discount (no chip, no red). */
                        cell: (row) => (
                            <DataGridCellMoney value={row.deal_price} compareAt={row.regular_price} locale={locale} anchor />
                        ),
                    },
                    {
                        id: "window",
                        header: t("columns.window"),
                        lines: 2,
                        cell: (row) => <WindowCell deal={row} locale={locale} />,
                    },
                    {
                        id: "sold",
                        header: t("columns.sold"),
                        className: "w-40",
                        lines: 2,
                        /** Sold against the cap on a neutral meter: «تمام‌شده» is the status pill's job, not the bar's. */
                        cell: (row) => (
                            <DataGridCellMeter value={row.quantity_sold} max={row.quantity_cap} locale={locale} neutral />
                        ),
                    },
                    {
                        id: "status",
                        header: t("columns.status"),
                        cell: (row) => (
                            <DataGridCellStatus tone={DEAL_STATUS_TONE[row.status]}>
                                {t(`status.${row.status}`)}
                            </DataGridCellStatus>
                        ),
                    },
                    {
                        id: "active",
                        header: t("columns.active"),
                        /** An ended deal can't be switched back on from here: its pill says so, and the sheet offers «تمدید». */
                        cell: (row) =>
                            row.status === "ended" ? (
                                <DataGridCellStatus tone="neutral">{t("status.ended")}</DataGridCellStatus>
                            ) : (
                                <ActiveSwitch deal={row} />
                            ),
                    },
                    {
                        id: "actions",
                        header: <span className="sr-only">{commonT("actions")}</span>,
                        className: "w-20 text-end",
                        pinned: "end",
                        card: "actions",
                        revealOnHover: true,
                        cell: (row) => (
                            <div className="flex justify-end gap-0.5">
                                <IconButton
                                    variant="ghost"
                                    size="xs"
                                    aria-label={commonT("edit")}
                                    onClick={() => setEditing(row)}
                                >
                                    <Pencil aria-hidden="true" />
                                </IconButton>
                                <IconButton
                                    variant="ghost"
                                    size="xs"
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
            />

            <dealSheet.Host />
            <bulkDealSheet.Host />

            <OverlayTarget target={deleting}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setDeleting(null);
                        }}
                        title={t("deleteTitle", { name: row.product.name ?? `#${row.product.id}` })}
                        description={t("deleteBody")}
                        confirmLabel={commonT("delete")}
                        cancelLabel={commonT("cancel")}
                        tone="danger"
                        isConfirming={remove.isPending}
                        onConfirm={confirmDelete}
                    />
                )}
            </OverlayTarget>
        </FillPage>
    );
}

/** The variation's label (or its SKU, then the product's SKU) for the entity's second line; a SKU is LTR. */
function dealSecondary(deal: AdminDeal): ReactNode {
    if (deal.variation?.label) return deal.variation.label;
    const sku = deal.variation?.sku ?? deal.product.sku;
    return sku ? <bdi dir="ltr">{sku}</bdi> : null;
}

/**
 * The deal's window as a deadline (CELLS.md kind 8): when it ends, relative within a week
 * («۲ روز دیگر», warning) or the Jalali date, over when it starts. A deal that is over, sold out or
 * switched off already says so in its status pill, so its end date stays quiet. A scheduled deal leads
 * with its start instead: that is the date the operator is waiting for.
 */
function WindowCell({ deal, locale }: { deal: AdminDeal; locale: Locale }) {
    const t = useTranslations("Marketing.deals");
    if (deal.status === "scheduled") {
        return (
            <DataGridCellDate
                value={deal.starts_at}
                locale={locale}
                secondary={t("window.until", { date: formatDate(deal.ends_at, locale) })}
            />
        );
    }
    return (
        <DataGridCellDate
            value={deal.ends_at}
            locale={locale}
            kind="deadline"
            signalledElsewhere={deal.status !== "live"}
            tone={deal.status === "live" ? undefined : null}
            secondary={t("window.from", { date: formatDate(deal.starts_at, locale) })}
        />
    );
}

/** The row's on/off switch: optimistic, one PATCH after the operator stops toggling (no-op when unchanged). */
function ActiveSwitch({ deal }: { deal: AdminDeal }) {
    const t = useTranslations("Marketing.deals");
    const update = useUpdateDeal();
    const { pending, setPending } = useSettleMutation({
        committedValue: deal.is_active,
        mutate: (next: boolean) =>
            update.mutateAsync({ id: deal.id, body: { is_active: next } }).catch((error: unknown) => {
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } });
                throw error;
            }),
    });
    return (
        <Switch
            checked={pending}
            onCheckedChange={(next) => setPending(next)}
            aria-label={t("activeLabel", { name: deal.product.name ?? `#${deal.product.id}` })}
        />
    );
}

/** "When no deal is live, show today's on-sale products" — the shop's deals fallback (settle-then-persist). */
function FallbackSwitch() {
    const t = useTranslations("Marketing.deals");
    const group = useSettingsGroup("merchandising");
    const update = useUpdateSettingsGroup("merchandising");
    const committed = group.data?.values.deals_fallback !== false;
    const { pending, setPending } = useSettleMutation({
        committedValue: committed,
        mutate: (next: boolean) => update.mutateAsync({ deals_fallback: next }),
    });
    return (
        <div className="rounded-lg border border-border bg-card px-4 py-3">
            <SettingRow
                htmlFor="deals-fallback"
                label={t("fallbackTitle")}
                hint={t("fallbackBody")}
                control={
                    <Switch
                        id="deals-fallback"
                        checked={pending}
                        disabled={group.isPending}
                        onCheckedChange={(next) => setPending(next)}
                        aria-describedby="deals-fallback-hint"
                    />
                }
            />
        </div>
    );
}
