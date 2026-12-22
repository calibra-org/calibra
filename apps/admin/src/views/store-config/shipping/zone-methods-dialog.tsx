"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { SettingRow } from "#/components/record/setting-row";
import { StatusBadge } from "#/components/StatusBadge";
import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { MoneyInput } from "#/components/ui/money-input";
import { NumberField } from "#/components/ui/number-field";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { SortableHandle, type SortableHandleProps, SortableItem, SortableList } from "#/components/ui/sortable-list";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { Pencil, Plus, Trash2 } from "#/icons";
import { formatMoney, formatNumber } from "#/lib/format";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type AdminShippingZone,
    type AdminShippingZoneMethod,
    FREE_SHIPPING_CODE,
    FREE_SHIPPING_STEP_MINOR,
    useAddZoneMethod,
    useRemoveZoneMethod,
    useReorderZoneMethods,
    useShippingMethods,
    useUpdateZoneMethod,
    useZoneMethods,
} from "#/lib/queries/shipping";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { useSortableOrder } from "#/lib/queries/use-sortable-order";

import { methodLogoCode } from "./method-delivery";

/** Stable empty list so the order hook's committed ids don't change identity while loading. */
const NO_ROWS: AdminShippingZoneMethod[] = [];

/**
 * Manages the methods one zone offers — exactly what checkout lists for addresses in the zone:
 * enabled methods in this order, with these titles and prices. Rows reorder by drag and drop and the
 * enable switch persists, both through settle-then-persist (a burst of drags or a quick on→off
 * writes once or not at all); price / title edits save explicitly.
 */
export function ZoneMethodsDialog({ open, zone, onClose }: { open: boolean; zone: AdminShippingZone; onClose: () => void }) {
    const t = useTranslations("Shipping.zoneMethods");
    const commonT = useTranslations("Common");
    const instances = useZoneMethods(zone.id);
    const catalog = useShippingMethods();
    const add = useAddZoneMethod(zone.id);
    const reorder = useReorderZoneMethods(zone.id);
    const [toAdd, setToAdd] = useState("");
    const [editingId, setEditingId] = useState<number | null>(null);

    const order = useSortableOrder({
        items: instances.data ?? NO_ROWS,
        getId: (row: AdminShippingZoneMethod) => row.id,
        persist: reorder.mutateAsync,
    });
    const rows = order.ordered;
    const offered = new Set(rows.map((row) => row.method_id));
    const available = (catalog.data ?? []).filter((method) => !offered.has(method.id));

    const addMethod = () => {
        const methodId = Number(toAdd);
        if (!methodId) return;
        add.mutate(
            { method_id: methodId, settings: { cost: 0 } },
            {
                onSuccess: (res) => {
                    setToAdd("");
                    setEditingId(res.data.id);
                },
                onError: (error) =>
                    toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } }),
            },
        );
    };

    return (
        <Dialog
            open={open}
            size="lg"
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title={t("title", { zone: zone.name })}
            description={t("subtitle")}
            footer={
                <Button type="button" variant="outline" onClick={onClose}>
                    {commonT("dismiss")}
                </Button>
            }
        >
            <div className="flex flex-col gap-4">
                {instances.isPending ? (
                    <div className="flex flex-col gap-2">
                        <Skeleton className="h-14 w-full rounded-md" />
                        <Skeleton className="h-14 w-full rounded-md" />
                    </div>
                ) : rows.length === 0 ? (
                    <p className="rounded-md border border-dashed px-3 py-6 text-center text-muted-foreground text-ui">
                        {t("empty")}
                    </p>
                ) : (
                    <SortableList
                        id={`zone-methods-${zone.id}`}
                        items={rows}
                        getId={(row) => row.id}
                        getLabel={(row) => row.title}
                        onReorder={(ids) => order.reorder(ids as number[])}
                        disabled={order.isSaving}
                        renderOverlay={(row) => (
                            <div className="flex items-center gap-3 rounded-md bg-card px-3 py-3">
                                <ProviderLogo code={methodLogoCode(row)} name={row.title} size="md" />
                                <span className="truncate font-medium text-ui">{row.title}</span>
                                <span className="font-mono text-muted-foreground text-meta">{row.method_code}</span>
                            </div>
                        )}
                    >
                        <ul className="flex flex-col divide-y rounded-md border bg-card">
                            {rows.map((row) => (
                                <SortableItem key={row.id} id={row.id} className="flex flex-col gap-3 bg-card px-3 py-3">
                                    {(handle) => (
                                        <>
                                            <ZoneMethodRow
                                                zoneId={zone.id}
                                                row={row}
                                                handle={handle}
                                                onEdit={() => setEditingId(editingId === row.id ? null : row.id)}
                                            />
                                            {editingId === row.id ? (
                                                <ZoneMethodEditor zoneId={zone.id} row={row} onDone={() => setEditingId(null)} />
                                            ) : null}
                                        </>
                                    )}
                                </SortableItem>
                            ))}
                        </ul>
                    </SortableList>
                )}

                <div className="flex flex-wrap items-center gap-2">
                    <Select value={toAdd} onValueChange={(value) => setToAdd(String(value))} disabled={available.length === 0}>
                        <SelectTrigger className="min-w-48 flex-1" aria-label={t("addLabel")}>
                            <SelectValue>
                                {(value) =>
                                    value
                                        ? (available.find((m) => m.id === Number(value))?.title ?? "")
                                        : available.length === 0
                                          ? t("allAdded")
                                          : t("addPlaceholder")
                                }
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {available.map((method) => (
                                <SelectItem key={method.id} value={String(method.id)}>
                                    <span className="inline-flex items-center gap-2">
                                        <ProviderLogo code={methodLogoCode(method)} name={method.title} size="sm" />
                                        {method.title}
                                    </span>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Button
                        type="button"
                        className="gap-1.5"
                        onClick={addMethod}
                        disabledReason={available.length === 0 ? t("allAdded") : toAdd ? undefined : t("methodRequired")}
                        isLoading={add.isPending}
                    >
                        <Plus className="size-4" aria-hidden="true" />
                        {t("add")}
                    </Button>
                </div>
            </div>
        </Dialog>
    );
}

function ZoneMethodRow({
    zoneId,
    row,
    handle,
    onEdit,
}: {
    zoneId: number;
    row: AdminShippingZoneMethod;
    handle: SortableHandleProps;
    onEdit: () => void;
}) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Shipping.zoneMethods");
    const commonT = useTranslations("Common");
    const update = useUpdateZoneMethod(zoneId);
    const remove = useRemoveZoneMethod(zoneId);
    const [confirming, setConfirming] = useState(false);

    const enabled = useSettleMutation({
        committedValue: row.enabled,
        mutate: (next: boolean) => update.mutateAsync({ id: row.id, body: { enabled: next } }),
    });

    const isFree = row.method_code === FREE_SHIPPING_CODE;
    const price = isFree
        ? t("freeOver", { amount: formatMoney(row.settings.min_amount ?? 0, locale) })
        : (row.settings.cost ?? 0) === 0
          ? t("noCost")
          : formatMoney(row.settings.cost ?? 0, locale);

    const transit =
        row.delivery_mode === "carrier" && row.transit_min_days !== null && row.transit_max_days !== null
            ? t("transitOverride", {
                  min: formatNumber(row.transit_min_days, locale),
                  max: formatNumber(row.transit_max_days, locale),
              })
            : null;

    return (
        <div className="flex flex-wrap items-center gap-3">
            <SortableHandle {...handle} />
            <ProviderLogo code={methodLogoCode(row)} name={row.title} size="lg" />
            <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center gap-2">
                    <span className="truncate font-medium text-ui">{row.title}</span>
                    <span className="font-mono text-muted-foreground text-meta">{row.method_code}</span>
                    {!row.settings.taxable ? <StatusBadge tone="neutral">{t("untaxed")}</StatusBadge> : null}
                </div>
                <span className="text-muted-foreground text-meta">
                    {price}
                    {transit ? ` · ${transit}` : ""}
                </span>
            </div>
            <Switch
                checked={enabled.pending}
                onCheckedChange={(next) => enabled.setPending(next)}
                aria-label={commonT("enabled")}
            />
            <IconButton variant="ghost" size="sm" aria-label={commonT("edit")} onClick={onEdit}>
                <Pencil aria-hidden="true" />
            </IconButton>
            {confirming ? (
                <div className="flex items-center gap-1">
                    <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        tone="danger"
                        isLoading={remove.isPending}
                        onClick={() =>
                            remove.mutate(row.id, {
                                onError: (error) =>
                                    toast.add({
                                        title: proxyErrorMessage(error) ?? t("saveError"),
                                        timeout: 4000,
                                        data: { tone: "error" },
                                    }),
                                onSettled: () => setConfirming(false),
                            })
                        }
                    >
                        {t("confirmRemove")}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                        {commonT("cancel")}
                    </Button>
                </div>
            ) : (
                <IconButton
                    variant="ghost"
                    size="sm"
                    tone="danger"
                    aria-label={commonT("remove")}
                    onClick={() => setConfirming(true)}
                >
                    <Trash2 aria-hidden="true" />
                </IconButton>
            )}
        </div>
    );
}

/** Inline editor for one instance's checkout title and price; saves explicitly. */
function ZoneMethodEditor({ zoneId, row, onDone }: { zoneId: number; row: AdminShippingZoneMethod; onDone: () => void }) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Shipping.zoneMethods");
    const commonT = useTranslations("Common");
    const tEditor = useTranslations("Shipping.editor");
    const update = useUpdateZoneMethod(zoneId);
    const isFree = row.method_code === FREE_SHIPPING_CODE;

    const [title, setTitle] = useState(row.title_override ?? "");
    const [amount, setAmount] = useState<number>((isFree ? row.settings.min_amount : row.settings.cost) ?? 0);
    const [taxable, setTaxable] = useState(row.settings.taxable);
    const [transitMin, setTransitMin] = useState<number | null>(row.transit_min_days);
    const [transitMax, setTransitMax] = useState<number | null>(row.transit_max_days);
    const stepError = isFree && amount % FREE_SHIPPING_STEP_MINOR !== 0;
    const transitError = transitMin !== null && transitMax !== null && transitMin > transitMax;
    const isCarrier = row.delivery_mode === "carrier";
    const defaultRange =
        row.method_transit_min_days !== null && row.method_transit_max_days !== null
            ? `${formatNumber(row.method_transit_min_days, locale)}–${formatNumber(row.method_transit_max_days, locale)}`
            : "—";

    const save = () => {
        if (stepError || transitError) return;
        update.mutate(
            {
                id: row.id,
                body: {
                    title_override: title.trim().length > 0 ? title.trim() : null,
                    settings: isFree ? { min_amount: amount, taxable } : { cost: amount, taxable },
                    ...(isCarrier ? { transit_min_days: transitMin, transit_max_days: transitMax } : {}),
                },
            },
            {
                onSuccess: () => {
                    toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
                    onDone();
                },
                onError: (error) =>
                    toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } }),
            },
        );
    };

    return (
        <div className="grid grid-cols-1 gap-3 rounded-md bg-inset p-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`zm-title-${row.id}`}>{t("titleOverride")}</Label>
                <Input
                    id={`zm-title-${row.id}`}
                    value={title}
                    placeholder={row.title}
                    onChange={(e) => setTitle(e.target.value)}
                />
            </div>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`zm-amount-${row.id}`}>{isFree ? t("minAmount") : t("cost")}</Label>
                <MoneyInput
                    id={`zm-amount-${row.id}`}
                    valueMinor={amount}
                    onChangeMinor={(next) => setAmount(next ?? 0)}
                    aria-invalid={stepError}
                />
                {stepError ? (
                    <p className="text-danger text-meta">
                        {t("minAmountStep", { step: formatMoney(FREE_SHIPPING_STEP_MINOR, locale) })}
                    </p>
                ) : (
                    <p className="text-muted-foreground text-meta">{isFree ? t("minAmountHelp") : t("costHelp")}</p>
                )}
            </div>
            {isCarrier ? (
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <span className="font-medium text-ui">{t("transit")}</span>
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="w-32">
                            <NumberField
                                value={transitMin}
                                onValueChange={setTransitMin}
                                nullable
                                min={0}
                                max={60}
                                placeholder={row.method_transit_min_days === null ? "" : String(row.method_transit_min_days)}
                                aria-invalid={transitError}
                            />
                        </div>
                        <span className="text-muted-foreground text-ui">–</span>
                        <div className="w-32">
                            <NumberField
                                value={transitMax}
                                onValueChange={setTransitMax}
                                nullable
                                min={0}
                                max={60}
                                placeholder={row.method_transit_max_days === null ? "" : String(row.method_transit_max_days)}
                                aria-invalid={transitError}
                            />
                        </div>
                    </div>
                    <p className={transitError ? "text-danger text-meta" : "text-muted-foreground text-meta"}>
                        {transitError ? tEditor("transitRange") : t("transitHelp", { range: defaultRange })}
                    </p>
                </div>
            ) : null}
            <SettingRow
                className="sm:col-span-2"
                htmlFor="zone-method-taxable"
                label={t("taxable")}
                hint={t("taxableHelp")}
                control={
                    <Switch
                        id="zone-method-taxable"
                        aria-describedby="zone-method-taxable-hint"
                        checked={taxable}
                        onCheckedChange={setTaxable}
                    />
                }
            />
            <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="ghost" size="sm" onClick={onDone} disabled={update.isPending}>
                    {commonT("cancel")}
                </Button>
                <Button
                    variant="primary"
                    type="button"
                    size="sm"
                    onClick={save}
                    isLoading={update.isPending}
                    disabledReason={
                        stepError
                            ? t("minAmountStep", { step: formatMoney(FREE_SHIPPING_STEP_MINOR, locale) })
                            : transitError
                              ? tEditor("transitRange")
                              : undefined
                    }
                >
                    {commonT("save")}
                </Button>
            </div>
        </div>
    );
}
