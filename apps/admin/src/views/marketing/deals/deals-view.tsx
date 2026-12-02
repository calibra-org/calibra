"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { CountTabs } from "#/components/CountTabs";
import { DataTable } from "#/components/DataTable";
import { PageHeader } from "#/components/PageHeader";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { Progress } from "#/components/ui/progress";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { Package, Pencil, Plus, Trash2 } from "#/icons";
import { useMoney } from "#/lib/currency/provider";
import { formatDateTime, formatNumber } from "#/lib/format";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type AdminDeal,
    type AdminDealStatus,
    type DealFilter,
    useDeals,
    useDeleteDeal,
    useReorderDeals,
    useUpdateDeal,
} from "#/lib/queries/marketing";
import { useSettingsGroup, useUpdateSettingsGroup } from "#/lib/queries/settings-groups";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { useSortableOrder } from "#/lib/queries/use-sortable-order";

import { BulkDealSheet } from "./bulk-deal-sheet";
import { DealSheet } from "./deal-sheet";

/** Stable empty list so the order hook's committed ids don't change identity while loading. */
const NO_DEALS: AdminDeal[] = [];

const FILTERS: readonly DealFilter[] = ["all", "live", "scheduled", "sold_out", "ended", "inactive"];

const STATUS_TONE: Record<AdminDealStatus, StatusTone> = {
    live: "success",
    scheduled: "info",
    sold_out: "warning",
    ended: "neutral",
    inactive: "neutral",
};

/**
 * Marketing → Deals: the curated «شگفت‌انگیز» offers in their storefront order. Rows drag to reorder
 * (on the "all" tab, where the whole set is visible), show the deal price against the regular price
 * with the discount, the window, a sold / cap bar and a status pill; the active switch and the
 * "fall back to on-sale products" switch write through settle-then-persist.
 */
export function DealsView() {
    const t = useTranslations("Marketing.deals");
    const commonT = useTranslations("Common");
    const locale = useLocale() as Locale;
    const money = useMoney();
    const [filter, setFilter] = useState<DealFilter>("all");
    const deals = useDeals(filter);
    const reorderMutation = useReorderDeals();
    const remove = useDeleteDeal();
    const order = useSortableOrder({
        items: deals.data?.data ?? NO_DEALS,
        getId: (row: AdminDeal) => row.id,
        persist: reorderMutation.mutateAsync,
    });
    const [editing, setEditing] = useState<AdminDeal | null>(null);
    const [deleting, setDeleting] = useState<AdminDeal | null>(null);
    const [adding, setAdding] = useState(false);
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
                    <Button variant="primary" size="sm" onClick={() => setAdding(true)}>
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
                emptyState={deals.isPending ? t("loading") : t("empty")}
                columns={[
                    {
                        id: "product",
                        header: t("columns.product"),
                        card: "title",
                        lines: 2,
                        cell: (row) => (
                            <div className="flex w-64 min-w-0 items-center gap-2.5 sm:w-72">
                                <div className="grid size-7 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-muted">
                                    {row.product.image_url ? (
                                        // oxlint-disable-next-line nextjs/no-img-element -- media-bucket thumbnail; next/image remote patterns differ per tenant bucket
                                        <img src={row.product.image_url} alt="" className="size-full object-cover" />
                                    ) : (
                                        <Package aria-hidden="true" className="size-4 text-muted-foreground" />
                                    )}
                                </div>
                                <div className="flex min-w-0 flex-col">
                                    <span className="truncate font-medium" title={row.product.name ?? undefined}>
                                        {row.product.name ?? `#${row.product.id}`}
                                    </span>
                                    <span className="truncate text-meta text-muted-foreground">
                                        {row.variation?.label ?? row.variation?.sku ?? row.product.sku ?? ""}
                                    </span>
                                </div>
                            </div>
                        ),
                    },
                    {
                        id: "price",
                        header: t("columns.price"),
                        lines: 2,
                        cell: (row) => (
                            <div className="flex flex-col whitespace-nowrap tabular-nums">
                                <span className="font-medium">{money.format(row.deal_price)}</span>
                                <span className="flex items-center gap-1.5 text-meta text-muted-foreground">
                                    {row.regular_price !== null ? (
                                        <span className="text-muted-foreground line-through">
                                            {money.format(row.regular_price)}
                                        </span>
                                    ) : null}
                                    <span>{t("percentOff", { percent: formatNumber(row.discount_percent, locale) })}</span>
                                </span>
                            </div>
                        ),
                    },
                    {
                        id: "window",
                        header: t("columns.window"),
                        lines: 2,
                        cell: (row) => (
                            <div className="flex flex-col whitespace-nowrap tabular-nums">
                                <span>{formatDateTime(row.starts_at, locale)}</span>
                                <span className="text-meta text-muted-foreground">{formatDateTime(row.ends_at, locale)}</span>
                            </div>
                        ),
                    },
                    {
                        id: "sold",
                        header: t("columns.sold"),
                        className: "w-40",
                        lines: 2,
                        cell: (row) => <SoldCell deal={row} locale={locale} />,
                    },
                    {
                        id: "status",
                        header: t("columns.status"),
                        cell: (row) => <StatusBadge tone={STATUS_TONE[row.status]}>{t(`status.${row.status}`)}</StatusBadge>,
                    },
                    {
                        id: "active",
                        header: t("columns.active"),
                        cell: (row) => <ActiveSwitch deal={row} />,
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

            <BulkDealSheet open={adding} onOpenChange={setAdding} />

            <OverlayTarget target={editing} identity={(row) => row.id}>
                {(row, { open }) => <DealSheet open={open} deal={row} onClose={() => setEditing(null)} />}
            </OverlayTarget>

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

/** Sold / cap with a bar (panel-kit `Progress`); uncapped deals show the units sold only. */
function SoldCell({ deal, locale }: { deal: AdminDeal; locale: Locale }) {
    const t = useTranslations("Marketing.deals");
    if (deal.quantity_cap === null) {
        return (
            <span className="text-meta text-muted-foreground">
                {t("soldUncapped", { sold: formatNumber(deal.quantity_sold, locale) })}
            </span>
        );
    }
    const percent = deal.sold_percent ?? 0;
    return (
        <div className="flex flex-col gap-1">
            <span className="text-ui tabular-nums">
                {t("soldOfCap", { sold: formatNumber(deal.quantity_sold, locale), cap: formatNumber(deal.quantity_cap, locale) })}
            </span>
            <Progress
                value={percent}
                className="h-1 bg-muted"
                aria-label={t("soldPercent", { percent: formatNumber(percent, locale) })}
            />
        </div>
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
        <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-card shadow-xs px-4 py-2.5">
            <div className="flex min-w-0 flex-col">
                <span className="font-medium text-ui">{t("fallbackTitle")}</span>
                <span className="text-meta text-muted-foreground">{t("fallbackBody")}</span>
            </div>
            <Switch
                checked={pending}
                disabled={group.isPending}
                onCheckedChange={(next) => setPending(next)}
                aria-label={t("fallbackTitle")}
            />
        </div>
    );
}
