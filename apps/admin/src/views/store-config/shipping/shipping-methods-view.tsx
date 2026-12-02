"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { toPersianDigits } from "@raayti/shared/digits";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { DataTable } from "#/components/DataTable";
import { PageHeader, type PageHeaderProps } from "#/components/PageHeader";
import { StatusBadge } from "#/components/StatusBadge";
import { SHIPPING_TABS, SubTabs } from "#/components/SubTabs";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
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

import { CodeChip } from "../table-cells";

import { DeliverySlotsDialog } from "./delivery-slots-dialog";
import { methodLogoCode } from "./method-delivery";
import { ShippingCalendarCard } from "./shipping-calendar-card";
import { ShippingMethodDialog } from "./shipping-method-dialog";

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

    const deliverySummary = (row: AdminShippingMethod): string => {
        if (row.delivery_mode === "scheduled") return t("slotsSummary");
        const n = (value: number) => formatNumber(value, locale);
        if (row.delivery_mode === "pickup") {
            return row.handling_days === 0 ? t("handlingNone") : t("pickupSummary", { days: n(row.handling_days) });
        }
        const parts: string[] = [];
        if (row.transit_min_days === null && row.transit_max_days === null) parts.push(t("noTransit"));
        else {
            const min = row.transit_min_days ?? row.transit_max_days ?? 0;
            const max = row.transit_max_days ?? min;
            if (max === 0) parts.push(t("sameDay"));
            else if (min === max) parts.push(t("transitSingle", { days: n(max) }));
            else parts.push(t("transitSummary", { min: n(min), max: n(max) }));
        }
        parts.push(row.handling_days === 0 ? t("handlingNone") : t("handlingSummary", { days: n(row.handling_days) }));
        if (row.dispatch_cutoff) {
            parts.push(
                t("cutoffSummary", { time: locale === "fa" ? toPersianDigits(row.dispatch_cutoff) : row.dispatch_cutoff }),
            );
        }
        return parts.join(" · ");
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
                <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card shadow-xs py-10 text-center">
                    <p className="text-muted-foreground text-ui">{commonT("errorLoading")}</p>
                    <Button variant="outline" size="sm" onClick={() => refetch()}>
                        {commonT("retry")}
                    </Button>
                </div>
            ) : (
                <DataTable<AdminShippingMethod>
                    columns={[
                        {
                            id: "title",
                            header: cols.title,
                            card: "title",
                            cell: (row) => (
                                <div className="flex items-center gap-3">
                                    <ProviderLogo code={methodLogoCode(row)} name={row.title} size="lg" />
                                    <div className="flex min-w-0 flex-col">
                                        <span className="flex items-center gap-2">
                                            <span className="truncate font-medium">{row.title}</span>
                                            {row.code === FREE_SHIPPING_CODE ? (
                                                <StatusBadge tone="info">{t("freeBadge")}</StatusBadge>
                                            ) : null}
                                        </span>
                                        <span className="text-muted-foreground text-meta">
                                            {modesT(`${row.delivery_mode}.short`)}
                                            {row.carrier_display_name ? ` · ${row.carrier_display_name}` : ""}
                                        </span>
                                    </div>
                                </div>
                            ),
                        },
                        {
                            id: "delivery",
                            header: cols.delivery,
                            cell: (row) => <span className="text-muted-foreground text-ui">{deliverySummary(row)}</span>,
                        },
                        {
                            id: "code",
                            header: cols.code,
                            cell: (row) => <CodeChip>{row.code}</CodeChip>,
                        },
                        {
                            id: "zones",
                            header: cols.zoneCount,
                            cell: (row) => formatNumber(row.zone_count ?? 0, locale),
                            className: "text-end",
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
                    emptyState={t("empty")}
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
