"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { MoneyInput } from "#/components/ui/money-input";
import { Skeleton } from "#/components/ui/skeleton";
import { SortableHandle, SortableItem, SortableList } from "#/components/ui/sortable-list";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { Plus, Trash2, X } from "#/icons";
import { formatDate, formatNumber } from "#/lib/format";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type AdminDeliverySlotConfig,
    type AdminDeliverySlotConfigInput,
    type AdminShippingMethod,
    useDeliverySlots,
    useSaveDeliverySlots,
} from "#/lib/queries/shipping";
import { cn } from "#/lib/utils";
import { IsoDateField } from "#/views/coupons/shared/iso-date-field";

import {
    draftFromConfig,
    draftToPayload,
    newWindow,
    reorderWindows,
    type SlotsDraft,
    validateDraft,
    WEEKDAYS_SATURDAY_FIRST,
    type WindowDraft,
} from "./delivery-slots-form";

/**
 * "Delivery times" for one shipping method: loads `GET /admin/shipping-methods/:id/delivery-slots`
 * and saves the whole calendar with one PUT on an explicit Save (a discrete commit, so no
 * settle-then-persist). API rule errors (overlap, no windows, …) come back already translated and
 * show as a toast; the same rules are checked on the rows first.
 */
export function DeliverySlotsDialog({
    open,
    method,
    onClose,
}: {
    open: boolean;
    method: AdminShippingMethod;
    onClose: () => void;
}) {
    const t = useTranslations("Shipping.deliverySlots");
    const commonT = useTranslations("Common");
    const query = useDeliverySlots(method.id);
    const save = useSaveDeliverySlots(method.id);
    const formId = `delivery-slots-${method.id}`;

    const submit = (payload: AdminDeliverySlotConfigInput) => {
        save.mutate(payload, {
            onSuccess: () => {
                toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
                onClose();
            },
            onError: (error) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 5000, data: { tone: "error" } }),
        });
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
            size="xl"
            title={t("title", { name: method.title_default })}
            description={t("description")}
            footer={
                <>
                    <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
                        {commonT("cancel")}
                    </Button>
                    <Button type="submit" form={formId} isLoading={save.isPending} disabled={!query.data}>
                        {commonT("save")}
                    </Button>
                </>
            }
        >
            {query.isPending ? (
                <div className="flex flex-col gap-3">
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-24 w-full" />
                    <Skeleton className="h-24 w-full" />
                </div>
            ) : query.isError || !query.data ? (
                <div className="flex flex-col items-center gap-3 py-8 text-center">
                    <p className="text-muted-foreground text-sm">{commonT("errorLoading")}</p>
                    <Button variant="outline" size="sm" onClick={() => query.refetch()}>
                        {commonT("retry")}
                    </Button>
                </div>
            ) : (
                <DeliverySlotsEditor formId={formId} config={query.data} onSubmit={submit} />
            )}
        </Dialog>
    );
}

/**
 * The calendar form itself — separate from the dialog so it can be tested without the query layer.
 * Windows reorder by drag and drop; the dragged order is sent as the `windows` array order on Save
 * (form-level persistence: rows may be new and id-less, so there is nothing to POST to a reorder
 * endpoint until the calendar is saved).
 */
export function DeliverySlotsEditor({
    formId,
    config,
    onSubmit,
}: {
    formId: string;
    config: AdminDeliverySlotConfig;
    onSubmit: (payload: AdminDeliverySlotConfigInput) => void;
}) {
    const t = useTranslations("Shipping.deliverySlots");
    const locale = useLocale() as Locale;
    const [draft, setDraft] = useState<SlotsDraft>(() => draftFromConfig(config));
    const [submitted, setSubmitted] = useState(false);
    const [closedDate, setClosedDate] = useState("");
    const errors = validateDraft(draft);
    const shown = submitted ? errors : {};

    const patch = (next: Partial<SlotsDraft>) => setDraft((current) => ({ ...current, ...next }));
    const patchWindow = (key: string, next: Partial<WindowDraft>) =>
        setDraft((current) => ({ ...current, windows: current.windows.map((w) => (w.key === key ? { ...w, ...next } : w)) }));
    const toggleDay = (day: number) =>
        patch({
            deliveryDays: draft.deliveryDays.includes(day)
                ? draft.deliveryDays.filter((d) => d !== day)
                : [...draft.deliveryDays, day],
        });
    const addClosedDate = (iso: string) => {
        setClosedDate("");
        if (iso === "" || draft.closedDates.includes(iso)) return;
        patch({ closedDates: [...draft.closedDates, iso].sort() });
    };

    const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setSubmitted(true);
        if (Object.keys(errors).length > 0) return;
        onSubmit(draftToPayload(draft));
    };

    const windowLabel = (w: WindowDraft) => `${w.startsAt}–${w.endsAt}`;

    return (
        <form id={formId} onSubmit={handleSubmit} className="flex flex-col gap-6" noValidate>
            <div className="flex items-center justify-between gap-4 rounded-md border bg-muted/30 px-3 py-3">
                <div className="flex flex-col gap-0.5">
                    <Label htmlFor={`${formId}-enabled`}>{t("enabled")}</Label>
                    <span className="text-muted-foreground text-xs">{t("enabledHelp")}</span>
                </div>
                <Switch
                    id={`${formId}-enabled`}
                    checked={draft.enabled}
                    onCheckedChange={(checked: boolean) => patch({ enabled: checked })}
                />
            </div>

            <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 font-medium text-sm">{t("days")}</legend>
                <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS_SATURDAY_FIRST.map((day) => {
                        const on = draft.deliveryDays.includes(day);
                        return (
                            <Button
                                key={day}
                                type="button"
                                size="sm"
                                variant={on ? "default" : "outline"}
                                aria-pressed={on}
                                onClick={() => toggleDay(day)}
                            >
                                {t(`weekdays.${day}`)}
                            </Button>
                        );
                    })}
                </div>
            </fieldset>

            <section className="flex flex-col gap-2" aria-labelledby={`${formId}-windows`}>
                <div className="flex items-center justify-between gap-2">
                    <h3 id={`${formId}-windows`} className="font-medium text-sm">
                        {t("windows")}
                    </h3>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="gap-1.5"
                        onClick={() => patch({ windows: [...draft.windows, newWindow(draft.windows)] })}
                    >
                        <Plus className="size-4" aria-hidden="true" />
                        {t("addWindow")}
                    </Button>
                </div>
                {draft.windows.length === 0 ? (
                    <p className="rounded-md border border-dashed px-3 py-5 text-center text-muted-foreground text-sm">
                        {t("noWindows")}
                    </p>
                ) : (
                    <SortableList
                        id={`${formId}-list`}
                        items={draft.windows}
                        getId={(w) => w.key}
                        getLabel={windowLabel}
                        onReorder={(keys) => patch({ windows: reorderWindows(draft.windows, keys) })}
                        renderOverlay={(w) => (
                            <div className="rounded-md bg-card px-3 py-3 font-medium text-sm" dir="ltr">
                                {windowLabel(w)}
                            </div>
                        )}
                    >
                        <ul className="flex flex-col divide-y rounded-md border bg-card">
                            {draft.windows.map((w, index) => (
                                <SortableItem key={w.key} id={w.key} className="flex flex-col gap-2 bg-card px-3 py-3">
                                    {(handle) => (
                                        <>
                                            <div className="flex flex-wrap items-end gap-3">
                                                <SortableHandle {...handle} />
                                                <div className="flex flex-col gap-1">
                                                    <Label htmlFor={`${formId}-start-${index}`} className="text-xs">
                                                        {t("startsAt")}
                                                    </Label>
                                                    <Input
                                                        id={`${formId}-start-${index}`}
                                                        type="time"
                                                        dir="ltr"
                                                        className="w-28"
                                                        value={w.startsAt}
                                                        aria-invalid={shown[w.key] !== undefined}
                                                        onChange={(e) => patchWindow(w.key, { startsAt: e.target.value })}
                                                    />
                                                </div>
                                                <div className="flex flex-col gap-1">
                                                    <Label htmlFor={`${formId}-end-${index}`} className="text-xs">
                                                        {t("endsAt")}
                                                    </Label>
                                                    <Input
                                                        id={`${formId}-end-${index}`}
                                                        type="time"
                                                        dir="ltr"
                                                        className="w-28"
                                                        value={w.endsAt === "24:00" ? "23:59" : w.endsAt}
                                                        aria-invalid={shown[w.key] !== undefined}
                                                        onChange={(e) =>
                                                            patchWindow(w.key, {
                                                                endsAt: e.target.value === "23:59" ? "24:00" : e.target.value,
                                                            })
                                                        }
                                                    />
                                                </div>
                                                <div className="flex flex-col gap-1">
                                                    <Label htmlFor={`${formId}-capacity-${index}`} className="text-xs">
                                                        {t("capacity")}
                                                    </Label>
                                                    <Input
                                                        id={`${formId}-capacity-${index}`}
                                                        type="number"
                                                        inputMode="numeric"
                                                        min={1}
                                                        dir="ltr"
                                                        className="w-24"
                                                        placeholder={t("unlimited")}
                                                        value={w.capacity ?? ""}
                                                        onChange={(e) => {
                                                            const value = Number(e.target.value);
                                                            patchWindow(w.key, {
                                                                capacity:
                                                                    e.target.value === "" || value < 1 ? null : Math.round(value),
                                                            });
                                                        }}
                                                    />
                                                </div>
                                                <div className="flex min-w-40 flex-1 flex-col gap-1">
                                                    <Label htmlFor={`${formId}-surcharge-${index}`} className="text-xs">
                                                        {t("surcharge")}
                                                    </Label>
                                                    <MoneyInput
                                                        id={`${formId}-surcharge-${index}`}
                                                        valueMinor={w.surcharge}
                                                        onChangeMinor={(next) => patchWindow(w.key, { surcharge: next ?? 0 })}
                                                    />
                                                </div>
                                                <IconButton
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    tone="danger"
                                                    aria-label={t("removeWindow", { window: windowLabel(w) })}
                                                    onClick={() =>
                                                        patch({ windows: draft.windows.filter((row) => row.key !== w.key) })
                                                    }
                                                >
                                                    <Trash2 aria-hidden="true" />
                                                </IconButton>
                                            </div>
                                            {shown[w.key] ? (
                                                <p className="text-destructive text-xs" role="alert">
                                                    {t(`errors.${shown[w.key]}`)}
                                                </p>
                                            ) : null}
                                        </>
                                    )}
                                </SortableItem>
                            ))}
                        </ul>
                    </SortableList>
                )}
                <p className="text-muted-foreground text-xs">{t("windowsHelp")}</p>
            </section>

            <div className="grid gap-4 sm:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${formId}-lead`}>{t("leadTime")}</Label>
                    <Input
                        id={`${formId}-lead`}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        dir="ltr"
                        value={draft.leadTimeMinutes}
                        onChange={(e) => patch({ leadTimeMinutes: Math.max(0, Number(e.target.value) || 0) })}
                    />
                    <span className="text-muted-foreground text-xs">
                        {t("leadTimeHelp", { hours: formatNumber(Math.round((draft.leadTimeMinutes / 60) * 10) / 10, locale) })}
                    </span>
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${formId}-cutoff`}>{t("cutoff")}</Label>
                    <div className="flex items-center gap-1">
                        <Input
                            id={`${formId}-cutoff`}
                            type="time"
                            dir="ltr"
                            value={draft.sameDayCutoff ?? ""}
                            aria-invalid={shown.cutoff !== undefined}
                            onChange={(e) => patch({ sameDayCutoff: e.target.value === "" ? null : e.target.value })}
                        />
                        {draft.sameDayCutoff !== null ? (
                            <IconButton
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={t("clearCutoff")}
                                onClick={() => patch({ sameDayCutoff: null })}
                            >
                                <X aria-hidden="true" />
                            </IconButton>
                        ) : null}
                    </div>
                    <span className="text-muted-foreground text-xs">{t("cutoffHelp")}</span>
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${formId}-ahead`}>{t("daysAhead")}</Label>
                    <Input
                        id={`${formId}-ahead`}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={30}
                        dir="ltr"
                        value={draft.daysAhead}
                        onChange={(e) => patch({ daysAhead: Math.min(30, Math.max(1, Number(e.target.value) || 1)) })}
                    />
                    <span className="text-muted-foreground text-xs">{t("daysAheadHelp")}</span>
                </div>
            </div>

            <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 font-medium text-sm">{t("daySurcharges")}</legend>
                <p className="text-muted-foreground text-xs">{t("daySurchargesHelp")}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                    {WEEKDAYS_SATURDAY_FIRST.map((day) => (
                        <div key={day} className="flex items-center gap-2">
                            <Label htmlFor={`${formId}-day-${day}`} className="w-20 shrink-0 text-xs">
                                {t(`weekdays.${day}`)}
                            </Label>
                            <MoneyInput
                                id={`${formId}-day-${day}`}
                                nullable
                                valueMinor={draft.daySurcharges[String(day)] ?? null}
                                onChangeMinor={(next) =>
                                    patch({ daySurcharges: { ...draft.daySurcharges, [String(day)]: next ?? 0 } })
                                }
                            />
                        </div>
                    ))}
                </div>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 font-medium text-sm">{t("closedDates")}</legend>
                <div className="max-w-xs">
                    <IsoDateField label={t("addClosedDate")} value={closedDate} onChange={addClosedDate} />
                </div>
                {draft.closedDates.length === 0 ? (
                    <p className="text-muted-foreground text-xs">{t("noClosedDates")}</p>
                ) : (
                    <ul className="flex flex-wrap gap-1.5" aria-label={t("closedDates")}>
                        {draft.closedDates.map((date) => (
                            <li
                                key={date}
                                className={cn("flex items-center gap-1 rounded-full border bg-muted/40 py-0.5 ps-3 pe-1 text-xs")}
                            >
                                <span>{formatDate(`${date}T12:00:00`, locale, { dateStyle: "medium" })}</span>
                                <IconButton
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="size-6"
                                    aria-label={t("removeClosedDate")}
                                    onClick={() => patch({ closedDates: draft.closedDates.filter((d) => d !== date) })}
                                >
                                    <X aria-hidden="true" />
                                </IconButton>
                            </li>
                        ))}
                    </ul>
                )}
            </fieldset>

            {shown.form ? (
                <p
                    className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-destructive text-sm"
                    role="alert"
                >
                    {t(`errors.${shown.form}`)}
                </p>
            ) : null}
            <p className="text-muted-foreground text-xs">{t("timezoneNote")}</p>
        </form>
    );
}
