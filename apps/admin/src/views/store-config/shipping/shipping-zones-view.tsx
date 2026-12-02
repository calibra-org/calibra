"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { DataTable } from "#/components/DataTable";
import { PageHeader, type PageHeaderProps } from "#/components/PageHeader";
import { StatusBadge } from "#/components/StatusBadge";
import { SHIPPING_TABS, SubTabs } from "#/components/SubTabs";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { Pencil, Plus, Trash2, Truck } from "#/icons";
import { formatNumber } from "#/lib/format";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { useGeneralSettings } from "#/lib/queries/general-settings";
import { type AdminShippingZone, useDeleteShippingZone, useShippingZones } from "#/lib/queries/shipping";

import { type LocationOptions, useLocationLabel } from "./location-label";
import { ZoneDialog } from "./zone-dialog";
import { ZoneMethodsDialog } from "./zone-methods-dialog";

/**
 * Shipping-zones screen — live zones from `GET /admin/shipping-zones`. Each zone owns a set of
 * address rules (country / province / postcode) and the methods it offers; checkout picks the most
 * specific matching zone and falls back to the single fallback zone. Row actions edit the zone,
 * manage its methods (price, availability, order), or delete it (never the fallback).
 */
export function ShippingZonesView({ header }: { header: Pick<PageHeaderProps, "title" | "subtitle"> }) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Shipping.zones");
    const commonT = useTranslations("Common");
    const cols = t.raw("table") as Record<string, string>;
    const { data, isPending, isError, refetch } = useShippingZones();
    const settings = useGeneralSettings();
    const options: LocationOptions = {
        countries: settings.data?.options.countries ?? [],
        provinces: settings.data?.options.provinces ?? [],
    };
    const locationLabel = useLocationLabel(options);
    const remove = useDeleteShippingZone();

    const [editing, setEditing] = useState<AdminShippingZone | "new" | null>(null);
    const [managing, setManaging] = useState<AdminShippingZone | null>(null);
    const [deleting, setDeleting] = useState<AdminShippingZone | null>(null);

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
                <DataTable<AdminShippingZone>
                    columns={[
                        {
                            id: "name",
                            header: cols.name,
                            card: "title",
                            cell: (row) => (
                                <div className="flex items-center gap-2">
                                    <span className="font-medium">{row.name}</span>
                                    {row.is_fallback ? <StatusBadge tone="info">{t("fallback")}</StatusBadge> : null}
                                </div>
                            ),
                        },
                        {
                            id: "locations",
                            header: cols.locations,
                            cell: (row) => {
                                if (row.locations.length === 0) {
                                    return (
                                        <span className="text-muted-foreground">
                                            {row.is_fallback ? t("noCountries") : t("noLocations")}
                                        </span>
                                    );
                                }
                                const labels = row.locations.map(locationLabel);
                                const rest = labels.length - 3;
                                return (
                                    <span className="text-ui">
                                        {labels.slice(0, 3).join("، ")}
                                        {rest > 0 ? (
                                            <span className="text-muted-foreground">
                                                {" "}
                                                {t("more", { count: formatNumber(rest, locale) })}
                                            </span>
                                        ) : null}
                                    </span>
                                );
                            },
                        },
                        {
                            id: "methods",
                            header: cols.methodCount,
                            cell: (row) => formatNumber(row.method_count ?? 0, locale),
                            className: "text-end",
                        },
                        {
                            id: "actions",
                            revealOnHover: true,
                            header: <span className="sr-only">{commonT("actions")}</span>,
                            cell: (row) => (
                                <div className="flex justify-end gap-0.5">
                                    <IconButton
                                        variant="ghost"
                                        size="xs"
                                        aria-label={t("manageMethods")}
                                        onClick={() => setManaging(row)}
                                    >
                                        <Truck aria-hidden="true" />
                                    </IconButton>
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
                                        disabled={row.is_fallback}
                                        onClick={() => setDeleting(row)}
                                    >
                                        <Trash2 aria-hidden="true" />
                                    </IconButton>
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

            <OverlayTarget target={editing}>
                {(target, { open }) => (
                    <ZoneDialog
                        open={open}
                        zone={target === "new" ? null : target}
                        options={options}
                        onClose={() => setEditing(null)}
                    />
                )}
            </OverlayTarget>

            <OverlayTarget target={managing}>
                {(zone, { open }) => <ZoneMethodsDialog open={open} zone={zone} onClose={() => setManaging(null)} />}
            </OverlayTarget>

            <OverlayTarget target={deleting}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setDeleting(null);
                        }}
                        title={t("deleteTitle", { name: row.name })}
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
