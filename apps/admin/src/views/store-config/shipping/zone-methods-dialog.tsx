"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { StatusBadge } from "#/components/StatusBadge";
import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { MoneyInput } from "#/components/ui/money-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "#/icons";
import { formatMoney } from "#/lib/format";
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

/**
 * Manages the methods one zone offers — exactly what checkout lists for addresses in the zone:
 * enabled methods in this order, with these titles and prices. The enable switch persists through
 * settle-then-persist (a quick on→off writes nothing); price / title edits save explicitly.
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

    const rows = instances.data ?? [];
    const offered = new Set(rows.map((row) => row.method_id));
    const available = (catalog.data ?? []).filter((method) => !offered.has(method.id));

    const move = (index: number, delta: -1 | 1) => {
        const ids = rows.map((row) => row.id);
        const target = index + delta;
        if (target < 0 || target >= ids.length) return;
        [ids[index], ids[target]] = [ids[target]!, ids[index]!];
        reorder.mutate(ids, {
            onError: (error) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } }),
        });
    };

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
                {instances.isLoading ? (
                    <div className="flex flex-col gap-2">
                        <Skeleton className="h-14 w-full rounded-md" />
                        <Skeleton className="h-14 w-full rounded-md" />
                    </div>
                ) : rows.length === 0 ? (
                    <p className="rounded-md border border-dashed px-3 py-6 text-center text-muted-foreground text-sm">
                        {t("empty")}
                    </p>
                ) : (
                    <ul className="flex flex-col divide-y rounded-md border">
                        {rows.map((row, index) => (
                            <li key={row.id} className="flex flex-col gap-3 px-3 py-3">
                                <ZoneMethodRow
                                    zoneId={zone.id}
                                    row={row}
                                    isFirst={index === 0}
                                    isLast={index === rows.length - 1}
                                    reordering={reorder.isPending}
                                    onMove={(delta) => move(index, delta)}
                                    onEdit={() => setEditingId(editingId === row.id ? null : row.id)}
                                />
                                {editingId === row.id ? (
                                    <ZoneMethodEditor zoneId={zone.id} row={row} onDone={() => setEditingId(null)} />
                                ) : null}
                            </li>
                        ))}
                    </ul>
                )}

                <div className="flex flex-wrap items-center gap-2">
                    <Select value={toAdd} onValueChange={(value) => setToAdd(String(value))} disabled={available.length === 0}>
                        <SelectTrigger className="min-w-48 flex-1" aria-label={t("addLabel")}>
                            <SelectValue>
                                {(value) =>
                                    value
                                        ? (available.find((m) => m.id === Number(value))?.title_default ?? "")
                                        : available.length === 0
                                          ? t("allAdded")
                                          : t("addPlaceholder")
                                }
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {available.map((method) => (
                                <SelectItem key={method.id} value={String(method.id)}>
                                    {method.title_default}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Button type="button" className="gap-1.5" onClick={addMethod} disabled={!toAdd} isLoading={add.isPending}>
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
    isFirst,
    isLast,
    reordering,
    onMove,
    onEdit,
}: {
    zoneId: number;
    row: AdminShippingZoneMethod;
    isFirst: boolean;
    isLast: boolean;
    reordering: boolean;
    onMove: (delta: -1 | 1) => void;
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

    return (
        <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-col">
                <IconButton
                    variant="ghost"
                    size="sm"
                    className="size-6"
                    aria-label={t("moveUp")}
                    disabled={isFirst || reordering}
                    onClick={() => onMove(-1)}
                >
                    <ArrowUp aria-hidden="true" />
                </IconButton>
                <IconButton
                    variant="ghost"
                    size="sm"
                    className="size-6"
                    aria-label={t("moveDown")}
                    disabled={isLast || reordering}
                    onClick={() => onMove(1)}
                >
                    <ArrowDown aria-hidden="true" />
                </IconButton>
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center gap-2">
                    <span className="truncate font-medium text-sm">{row.title}</span>
                    <span className="font-mono text-muted-foreground text-xs">{row.method_code}</span>
                    {!row.settings.taxable ? <StatusBadge tone="neutral">{t("untaxed")}</StatusBadge> : null}
                </div>
                <span className="text-muted-foreground text-xs">{price}</span>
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
                        variant="default"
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
                    className="text-destructive"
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
    const update = useUpdateZoneMethod(zoneId);
    const isFree = row.method_code === FREE_SHIPPING_CODE;

    const [title, setTitle] = useState(row.title_override ?? "");
    const [amount, setAmount] = useState<number>((isFree ? row.settings.min_amount : row.settings.cost) ?? 0);
    const [taxable, setTaxable] = useState(row.settings.taxable);
    const stepError = isFree && amount % FREE_SHIPPING_STEP_MINOR !== 0;

    const save = () => {
        if (stepError) return;
        update.mutate(
            {
                id: row.id,
                body: {
                    title_override: title.trim().length > 0 ? title.trim() : null,
                    settings: isFree ? { min_amount: amount, taxable } : { cost: amount, taxable },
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
        <div className="grid grid-cols-1 gap-3 rounded-md bg-muted/40 p-3 sm:grid-cols-2">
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
                    <p className="text-destructive text-xs">
                        {t("minAmountStep", { step: formatMoney(FREE_SHIPPING_STEP_MINOR, locale) })}
                    </p>
                ) : (
                    <p className="text-muted-foreground text-xs">{isFree ? t("minAmountHelp") : t("costHelp")}</p>
                )}
            </div>
            <div className="flex items-center justify-between gap-4 sm:col-span-2">
                <div className="flex flex-col gap-0.5">
                    <span className="font-medium text-sm">{t("taxable")}</span>
                    <span className="text-muted-foreground text-xs">{t("taxableHelp")}</span>
                </div>
                <Switch checked={taxable} onCheckedChange={setTaxable} aria-label={t("taxable")} />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="ghost" size="sm" onClick={onDone} disabled={update.isPending}>
                    {commonT("cancel")}
                </Button>
                <Button type="button" size="sm" onClick={save} isLoading={update.isPending} disabled={stepError}>
                    {commonT("save")}
                </Button>
            </div>
        </div>
    );
}
