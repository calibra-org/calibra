"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { toPersianDigits } from "@raayti/shared/digits";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { DataTable } from "#/components/DataTable";
import { EmptyState } from "#/components/empty-state";
import { PageHeader, type PageHeaderProps } from "#/components/PageHeader";
import { SHIPPING_TABS, SubTabs } from "#/components/SubTabs";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { CellStack, DataGridCellCode, DataGridCellCount, DataGridCellEntity, TypeCircle } from "#/components/ui/data-grid/cells";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { Pencil, Plus, Timer, Trash2 } from "#/icons";
import { formatNumber } from "#/lib/format";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type AdminShippingMethod,
    FREE_SHIPPING_CODE,
    useDeleteShippingMethod,
    useShippingMethods,
} from "#/lib/queries/shipping";
import { defaultSortFor } from "#/lib/table-view";

import { DeliverySlotsDialog } from "./delivery-slots-dialog";
import { methodLogoCode } from "./method-delivery";
import { ShippingCalendarCard } from "./shipping-calendar-card";
import { ShippingMethodDialog } from "./shipping-method-dialog";
import { SHIPPING_METHOD_TYPE_INDICATOR } from "./type-indicator";

/**
 * Shipping-methods screen — every way an order reaches the shopper, from `GET /admin/shipping-methods`:
 * each row shows the carrier's logo, the checkout title, its delivery mode and what the shopper is
 * promised (transit range / time-slot booking / pickup readiness). Above it, the shop's working days
 * and holidays the estimates are computed from. Prices live per zone on the zones tab; a method still
 * offered in a zone can't be deleted, so its delete action is `aria-disabled`.
 */
export function ShippingMethodsView({ header }: { header: Pick<PageHeaderProps, "title" | "subtitle"> }) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Shipping.methods");
    const modesT = useTranslations("Shipping.modes");
    const commonT = useTranslations("Common");
    const cols = t.raw("table") as Record<string, string>;
    const { data, isPending, isError, refetch } = useShippingMethods();
    const remove = useDeleteShippingMethod();
    const [editing, setEditing] = useState<AdminShippingMethod | "new" | null>(null);
    const [deleting, setDeleting] = useState<AdminShippingMethod | null>(null);
    const [scheduling, setScheduling] = useState<AdminShippingMethod | null>(null);

    const confirmDelete = () => {
        if (deleting === null) return;
        remove.mutate(deleting.id, {
            onSuccess: () => toast.add({ title: t("deleted"), timeout: 2500, data: { tone: "success" } }),
            onError: (error) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("deleteError"), timeout: 4000, data: { tone: "error" } }),
            onSettled: () => setDeleting(null),
        });
    };

    /**
     * What the shopper is promised, as two lines: the transit range on top («۲ تا ۴ روز کاری»), the
     * preparation and the dispatch cutoff muted under it.
     */
    const deliverySummary = (row: AdminShippingMethod): { primary: string; secondary?: string } => {
        if (row.delivery_mode === "scheduled") return { primary: t("slotsSummary") };
        const n = (value: number) => formatNumber(value, locale);
        if (row.delivery_mode === "pickup") {
            return { primary: row.handling_days === 0 ? t("handlingNone") : t("pickupSummary", { days: n(row.handling_days) }) };
        }
        let primary: string;
        if (row.transit_min_days === null && row.transit_max_days === null) primary = t("noTransit");
        else {
            const min = row.transit_min_days ?? row.transit_max_days ?? 0;
            const max = row.transit_max_days ?? min;
            if (max === 0) primary = t("sameDay");
            else if (min === max) primary = t("transitSingle", { days: n(max) });
            else primary = t("transitSummary", { min: n(min), max: n(max) });
        }
        const parts = [row.handling_days === 0 ? t("handlingNone") : t("handlingSummary", { days: n(row.handling_days) })];
        if (row.dispatch_cutoff) {
            parts.push(
                t("cutoffSummary", { time: locale === "fa" ? toPersianDigits(row.dispatch_cutoff) : row.dispatch_cutoff }),
            );
        }
        return { primary, secondary: parts.join(" · ") };
    };

    return (
        <>
            <PageHeader
                title={header.title}
                subtitle={header.subtitle}
                primaryAction={
                    <Button variant="primary" size="sm" onClick={() => setEditing("new")}>
                        <Plus aria-hidden="true" />
                        {t("add")}
                    </Button>
                }
            />
            <SubTabs namespace="Shipping.tabs" tabs={SHIPPING_TABS} />

            {isPending ? (
                <div className="flex flex-col gap-3">
                    {["a", "b", "c"].map((row) => (
                        <Skeleton key={row} className="h-12 w-full rounded-md" />
                    ))}
                </div>
            ) : isError || data === undefined ? (
                <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card py-10 text-center">
                    <p className="text-muted-foreground text-ui">{commonT("errorLoading")}</p>
                    <Button variant="outline" size="sm" onClick={() => refetch()}>
                        {commonT("retry")}
                    </Button>
                </div>
            ) : (
                <DataTable<AdminShippingMethod>
                    sort={{ column: "title", direction: defaultSortFor("admin/shipping_methods").dir }}
                    columns={[
                        {
                            id: "title",
                            header: cols.title,
                            card: "title",
                            lines: 2,
                            /**
                             * The carrier's 28px logo, the method's name (500) over its mode and carrier. The
                             * free-shipping method shows the success Truck circle in place of a logo.
                             */
                            cell: (row) => (
                                <DataGridCellEntity
                                    media={
                                        row.code === FREE_SHIPPING_CODE ? (
                                            <span className="grid size-7 shrink-0 place-items-center">
                                                <TypeCircle
                                                    indicator={SHIPPING_METHOD_TYPE_INDICATOR.free_shipping}
                                                    size="md"
                                                    label={t("freeBadge")}
                                                />
                                            </span>
                                        ) : (
                                            <ProviderLogo
                                                code={methodLogoCode(row)}
                                                name={row.title}
                                                size="md"
                                                className="size-7"
                                            />
                                        )
                                    }
                                    name={row.title}
                                    secondary={[modesT(`${row.delivery_mode}.short`), row.carrier_display_name]
                                        .filter(Boolean)
                                        .join(" · ")}
                                />
                            ),
                        },
                        {
                            id: "delivery",
                            header: cols.delivery,
                            lines: 2,
                            cell: (row) => {
                                const summary = deliverySummary(row);
                                return (
                                    <CellStack
                                        primary={<span className="truncate text-ui">{summary.primary}</span>}
                                        secondary={summary.secondary}
                                    />
                                );
                            },
                        },
                        {
                            id: "code",
                            header: cols.code,
                            cell: (row) => <DataGridCellCode value={row.code} />,
                        },
                        {
                            id: "zones",
                            header: cols.zoneCount,
                            cell: (row) => <DataGridCellCount value={row.zone_count ?? 0} locale={locale} emphasis={false} />,
                        },
                        {
                            id: "actions",
                            revealOnHover: true,
                            header: <span className="sr-only">{commonT("actions")}</span>,
                            cell: (row) => (
                                <div className="flex justify-end gap-0.5">
                                    {row.delivery_mode === "scheduled" ? (
                                        <IconButton
                                            variant="ghost"
                                            size="xs"
                                            aria-label={t("deliveryTimes", { name: row.title })}
                                            title={t("deliveryTimes", { name: row.title })}
                                            onClick={() => setScheduling(row)}
                                        >
                                            <Timer aria-hidden="true" />
                                        </IconButton>
                                    ) : null}
                                    <IconButton
                                        variant="ghost"
                                        size="xs"
                                        aria-label={commonT("edit")}
                                        onClick={() => setEditing(row)}
                                    >
                                        <Pencil aria-hidden="true" />
                                    </IconButton>
                                    {(row.zone_count ?? 0) > 0 ? (
                                        <IconButton
                                            variant="ghost"
                                            size="xs"
                                            aria-label={t("deleteBlocked")}
                                            aria-disabled="true"
                                            className="cursor-not-allowed opacity-50 hover:bg-transparent hover:text-muted-foreground"
                                        >
                                            <Trash2 aria-hidden="true" />
                                        </IconButton>
                                    ) : (
                                        <IconButton
                                            variant="ghost"
                                            size="xs"
                                            tone="danger"
                                            aria-label={commonT("delete")}
                                            onClick={() => setDeleting(row)}
                                        >
                                            <Trash2 aria-hidden="true" />
                                        </IconButton>
                                    )}
                                </div>
                            ),
                            className: "w-32 text-end",
                            pinned: "end",
                            card: "actions",
                        },
                    ]}
                    stackOnMobile
                    rows={data}
                    getRowKey={(row) => row.id}
                    onRowOpen={(row) => setEditing(row)}
                    emptyState={
                        <EmptyState
                            illustration="shipping"
                            title={t("empty")}
                            description={t("emptyDescription")}
                            action={{ label: t("add"), onClick: () => setEditing("new") }}
                        />
                    }
                />
            )}

            <ShippingCalendarCard />

            <OverlayTarget target={editing} identity={(row) => (row === "new" ? "new" : row.id)}>
                {(target, { open }) => (
                    <ShippingMethodDialog
                        open={open}
                        method={target === "new" ? null : target}
                        onClose={() => setEditing(null)}
                        onOpenSlots={(row) => {
                            setEditing(null);
                            setScheduling(row);
                        }}
                    />
                )}
            </OverlayTarget>

            <OverlayTarget target={scheduling} identity={(row) => row.id}>
                {(row, { open }) => <DeliverySlotsDialog open={open} method={row} onClose={() => setScheduling(null)} />}
            </OverlayTarget>

            <OverlayTarget target={deleting}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setDeleting(null);
                        }}
                        title={t("deleteTitle", { name: row.title })}
                        description={t("deleteBody")}
                        confirmLabel={commonT("delete")}
                        cancelLabel={commonT("cancel")}
                        tone="danger"
                        isConfirming={remove.isPending}
                        onConfirm={confirmDelete}
                    />
                )}
            </OverlayTarget>
        </>
    );
}
