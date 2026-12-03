"use client";

import { TimePicker } from "@raayti/panel-kit/date-picker";
import { formatDeliveryDay, formatDeliveryRange } from "@raayti/shared/delivery-estimate";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";

import {
    displayLocalized,
    LocalizedInput,
    LocalizedTextarea,
    readLocalized,
    useEditingLocale,
    writeLocalized,
} from "#/components/localized";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { SheetBody, SheetFooter, SheetHeader, SheetTitle } from "#/components/ui/sheet";
import { toast } from "#/components/ui/toast";
import { CalendarDays } from "#/icons";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import {
    type AdminShippingEstimatePreviewInput,
    type AdminShippingMethod,
    type DeliveryMode,
    useCreateShippingMethod,
    useEstimatePreview,
    useShippingCarriers,
    useShippingMethods,
    useUpdateShippingMethod,
} from "#/lib/queries/shipping";
import { SheetBackButton, SheetLoading, SheetNotFound, useCloseSheet } from "#/lib/sheets";
import { SheetGuard } from "#/lib/sheets/guard";
import { cn } from "#/lib/utils";

import {
    draftFromMethod,
    draftToPayload,
    type MethodDraft,
    methodLogoCode,
    suggestedTitles,
    validateMethodDraft,
} from "./method-delivery";
import { shippingMethodSheet } from "./shipping-method-sheet-definition";

const MODES: DeliveryMode[] = ["carrier", "scheduled", "pickup"];

/** Debounce a value so the estimate preview asks the API once the operator stops typing. */
function useDebounced<T>(value: T, delay = 350): T {
    const [settled, setSettled] = useState(value);
    useEffect(() => {
        const timer = setTimeout(() => setSettled(value), delay);
        return () => clearTimeout(timer);
    }, [value, delay]);
    return settled;
}

/**
 * The shipping-method editor: how the method delivers (scheduled courier / carrier / pickup, each
 * explained), who delivers (carrier tiles with official logos, the shop's own courier, or a named
 * "other"), the checkout title + short description per locale, and — for carrier and pickup methods —
 * handling time, daily cutoff and transit range with a live preview of the line shoppers will see,
 * computed by the API against the shop calendar. Scheduled methods link to the delivery-times editor.
 * Saves explicitly (a discrete commit). A record sheet (640px, `docs/detail-pages.md` §1.1) with the
 * sticky footer: ghost Cancel and the one primary Save.
 */
export function ShippingMethodDialog({ onOpenSlots }: { onOpenSlots: (method: AdminShippingMethod) => void }): ReactNode {
    const params = shippingMethodSheet.useParams();
    const methods = useShippingMethods();
    if (params === null) return <SheetNotFound />;
    if (params.id === null) return <ShippingMethodEditor method={null} onOpenSlots={onOpenSlots} />;
    const method = methods.data?.find((row) => row.id === params.id);
    if (method === undefined) return methods.isPending ? <SheetLoading /> : <SheetNotFound />;
    return <ShippingMethodEditor key={method.id} method={method} onOpenSlots={onOpenSlots} />;
}

/** Content of the `?sheets=shipping.method~<id|new>` layer for one method (or a new one). */
function ShippingMethodEditor({
    method,
    onOpenSlots,
}: {
    method: AdminShippingMethod | null;
    onOpenSlots: (method: AdminShippingMethod) => void;
}) {
    const close = useCloseSheet();
    const onClose = () => close({ discard: true });
    const t = useTranslations("Shipping.editor");
    const tm = useTranslations("Shipping.methods");
    const modesT = useTranslations("Shipping.modes");
    const commonT = useTranslations("Common");
    const locale = useLocale() as Locale;
    const carriers = useShippingCarriers();
    const create = useCreateShippingMethod();
    const update = useUpdateShippingMethod();
    const pending = create.isPending || update.isPending;
    const { editingLocale, mainLocale } = useEditingLocale();
    const [initialDraft] = useState<MethodDraft>(() => draftFromMethod(method, mainLocale));
    const [draft, setDraft] = useState<MethodDraft>(initialDraft);
    const dirty = JSON.stringify(draft) !== JSON.stringify(initialDraft);
    const [titlesTouched, setTitlesTouched] = useState(method !== null);
    const [submitted, setSubmitted] = useState(false);
    const errors = validateMethodDraft(draft, editingLocale, mainLocale);
    const shown = submitted ? errors : { transit: errors.transit };
    const formId = `shipping-method-${method?.id ?? "new"}`;

    const patch = (next: Partial<MethodDraft>) => {
        setDraft((current) => {
            const merged = { ...current, ...next };
            const identityChanged = next.mode !== undefined || next.carrierCode !== undefined || next.carrierName !== undefined;
            if (!titlesTouched && identityChanged) {
                const titles = suggestedTitles(merged.mode, merged.carrierCode, merged.carrierName, carriers.data ?? []);
                const suggested = (titles as Record<string, string>)[editingLocale];
                if (suggested !== undefined) merged.title = writeLocalized(merged.title, editingLocale, suggested);
            }
            return merged;
        });
    };

    const pickMode = (mode: DeliveryMode) => {
        if (mode === draft.mode) return;
        const carrier = (carriers.data ?? []).find((row) => row.code === draft.carrierCode);
        const keepCarrier = mode === "scheduled" ? carrier?.kind === "courier" : mode === "carrier";
        patch({
            mode,
            carrierCode:
                mode === "pickup" ? null : keepCarrier ? draft.carrierCode : mode === "scheduled" ? null : "post_pishtaz",
            handlingDays: mode === "carrier" ? (draft.handlingDays ?? 1) : 0,
        });
    };

    const pickCarrier = (code: string | null) => {
        const carrier = (carriers.data ?? []).find((row) => row.code === code);
        patch({
            carrierCode: code,
            ...(carrier && draft.mode === "carrier"
                ? { transitMin: carrier.transit_min_days, transitMax: carrier.transit_max_days }
                : {}),
        });
    };

    const previewInput: AdminShippingEstimatePreviewInput | null =
        draft.mode === "scheduled" || errors.transit
            ? null
            : {
                  delivery_mode: draft.mode,
                  handling_days: draft.handlingDays ?? 0,
                  dispatch_cutoff: draft.cutoff,
                  transit_min_days: draft.mode === "carrier" ? draft.transitMin : null,
                  transit_max_days: draft.mode === "carrier" ? draft.transitMax : null,
              };
    const preview = useEstimatePreview(useDebounced(previewInput));

    const onSubmit = (event: FormEvent) => {
        event.preventDefault();
        setSubmitted(true);
        if (Object.keys(errors).length > 0) return;
        const body = draftToPayload(draft, method === null, editingLocale);
        const handlers = {
            onSuccess: () => {
                toast.add({ title: tm("saved"), timeout: 2500, data: { tone: "success" } });
                close({ discard: true });
            },
            onError: (error: unknown) => {
                const message = proxyErrorStatus(error) === 409 ? tm("codeTaken") : (proxyErrorMessage(error) ?? tm("saveError"));
                toast.add({ title: message, timeout: 4000, data: { tone: "error" } });
            },
        };
        if (method === null) create.mutate(body, handlers);
        else update.mutate({ id: method.id, body }, handlers);
    };

    const carrierChoices = (carriers.data ?? []).filter((row) => (draft.mode === "scheduled" ? row.kind === "courier" : true));

    return (
        <SheetGuard when={dirty && !pending}>
            <SheetHeader>
                <div className="flex min-w-0 items-center gap-1">
                    <SheetBackButton />
                    <SheetTitle>{method === null ? tm("addTitle") : tm("editTitle")}</SheetTitle>
                </div>
            </SheetHeader>
            <SheetBody>
                <form id={formId} onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
                    <fieldset className="flex flex-col gap-2">
                        <legend className="mb-2 font-medium text-ui">{t("modeLegend")}</legend>
                        <RadioGroup
                            value={draft.mode}
                            onValueChange={(value) => pickMode(value as DeliveryMode)}
                            className="gap-2"
                            aria-label={t("modeLegend")}
                        >
                            {MODES.map((mode) => (
                                <RadioCard key={mode} value={mode} className="items-start" data-testid={`mode-${mode}`}>
                                    <span className="flex min-w-0 flex-col gap-0.5">
                                        <span className="font-medium text-ui">{modesT(`${mode}.label`)}</span>
                                        <span className="text-muted-foreground text-meta leading-5">
                                            {modesT(`${mode}.body`)}
                                        </span>
                                        <span className="text-muted-foreground text-meta">{modesT(`${mode}.fits`)}</span>
                                    </span>
                                </RadioCard>
                            ))}
                        </RadioGroup>
                    </fieldset>

                    {draft.mode === "pickup" ? null : (
                        <fieldset className="flex flex-col gap-2">
                            <legend className="mb-2 font-medium text-ui">
                                {draft.mode === "scheduled" ? t("courierLegend") : t("carrierLegend")}
                            </legend>
                            <RadioGroup
                                value={draft.carrierCode ?? "own_courier"}
                                onValueChange={(value) => pickCarrier(value === "own_courier" ? null : String(value))}
                                className="grid grid-cols-2 gap-2 sm:grid-cols-3"
                                aria-label={draft.mode === "scheduled" ? t("courierLegend") : t("carrierLegend")}
                            >
                                {draft.mode === "scheduled" ? <CarrierTile code="own_courier" label={t("ownCourier")} /> : null}
                                {carrierChoices.map((carrier) => (
                                    <CarrierTile
                                        key={carrier.code}
                                        code={carrier.code}
                                        label={locale === "fa" ? carrier.name.fa : carrier.name.en}
                                    />
                                ))}
                                <CarrierTile code="other" label={t("other")} />
                            </RadioGroup>
                            {draft.carrierCode === "other" ? (
                                <div className="flex flex-col gap-1.5 sm:max-w-xs">
                                    <Label htmlFor={`${formId}-carrier-name`}>{t("otherName")}</Label>
                                    <Input
                                        id={`${formId}-carrier-name`}
                                        value={draft.carrierName}
                                        aria-invalid={shown.carrierName === true}
                                        onChange={(e) => patch({ carrierName: e.target.value })}
                                    />
                                    {shown.carrierName ? <p className="text-danger text-meta">{t("otherNameRequired")}</p> : null}
                                </div>
                            ) : null}
                        </fieldset>
                    )}

                    <fieldset className="flex flex-col gap-3">
                        <legend className="mb-1 font-medium text-ui">{t("titlesLegend")}</legend>
                        <div className="grid grid-cols-1 gap-3">
                            <div className="flex flex-col gap-1.5">
                                <Label htmlFor={`${formId}-title`}>{t("title")}</Label>
                                <LocalizedInput
                                    id={`${formId}-title`}
                                    value={draft.title}
                                    aria-invalid={shown.title === true}
                                    onChange={(title) => {
                                        setTitlesTouched(true);
                                        patch({ title });
                                    }}
                                />
                                {shown.title ? <p className="text-danger text-meta">{tm("titleRequired")}</p> : null}
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <Label htmlFor={`${formId}-desc`}>{t("description")}</Label>
                                <LocalizedTextarea
                                    id={`${formId}-desc`}
                                    rows={2}
                                    value={draft.description}
                                    onChange={(description) => patch({ description })}
                                />
                            </div>
                        </div>
                        <p className="text-muted-foreground text-meta">{t("titleHelp")}</p>
                    </fieldset>

                    {draft.mode === "scheduled" ? (
                        <ScheduledNote method={method} onOpenSlots={onOpenSlots} />
                    ) : (
                        <fieldset className="flex flex-col gap-3">
                            <legend className="mb-1 font-medium text-ui">{t("estimateLegend")}</legend>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div className="flex flex-col gap-1.5">
                                    <Label htmlFor={`${formId}-handling`}>
                                        {draft.mode === "pickup" ? t("readyDays") : t("handlingDays")}
                                    </Label>
                                    <NumberField
                                        id={`${formId}-handling`}
                                        value={draft.handlingDays}
                                        onValueChange={(next) => patch({ handlingDays: next })}
                                        min={0}
                                        max={60}
                                        suffix={t("daysUnit")}
                                    />
                                    <span className="text-muted-foreground text-meta">{t("handlingHelp")}</span>
                                </div>
                                <div className="flex flex-col gap-1.5">
                                    <Label htmlFor={`${formId}-cutoff`}>{t("cutoff")}</Label>
                                    <TimePicker
                                        id={`${formId}-cutoff`}
                                        label={t("cutoff")}
                                        value={draft.cutoff}
                                        onChange={(next) => patch({ cutoff: next })}
                                    />
                                    <span className="text-muted-foreground text-meta">{t("cutoffHelp")}</span>
                                </div>
                                {draft.mode === "carrier" ? (
                                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                                        <span className="font-medium text-ui" id={`${formId}-transit`}>
                                            {t("transit")}
                                        </span>
                                        <div className="flex flex-wrap items-center gap-2" aria-labelledby={`${formId}-transit`}>
                                            <div className="w-36">
                                                <NumberField
                                                    value={draft.transitMin}
                                                    onValueChange={(next) => patch({ transitMin: next })}
                                                    nullable
                                                    min={0}
                                                    max={60}
                                                    placeholder={t("transitMin")}
                                                    aria-invalid={shown.transit === true}
                                                    suffix={t("daysUnit")}
                                                />
                                            </div>
                                            <span className="text-muted-foreground text-ui">–</span>
                                            <div className="w-36">
                                                <NumberField
                                                    value={draft.transitMax}
                                                    onValueChange={(next) => patch({ transitMax: next })}
                                                    nullable
                                                    min={0}
                                                    max={60}
                                                    placeholder={t("transitMax")}
                                                    aria-invalid={shown.transit === true}
                                                    suffix={t("daysUnit")}
                                                />
                                            </div>
                                        </div>
                                        {shown.transit ? (
                                            <p className="text-danger text-meta">{t("transitRange")}</p>
                                        ) : (
                                            <span className="text-muted-foreground text-meta">{t("transitHelp")}</span>
                                        )}
                                    </div>
                                ) : null}
                            </div>
                            <EstimatePreviewCard
                                draft={draft}
                                locale={locale}
                                dispatch={preview.data?.dispatch_date ?? null}
                                range={preview.data?.estimated_delivery ?? null}
                                busy={preview.isFetching}
                            />
                        </fieldset>
                    )}

                    {method === null ? (
                        <details className="rounded-md border px-3 py-2">
                            <summary className="cursor-pointer font-medium text-ui">{t("advanced")}</summary>
                            <div className="mt-3 flex flex-col gap-1.5 sm:max-w-xs">
                                <Label htmlFor={`${formId}-code`}>{t("codeOptional")}</Label>
                                <Input
                                    id={`${formId}-code`}
                                    dir="ltr"
                                    value={draft.code}
                                    onChange={(e) => patch({ code: e.target.value })}
                                />
                                <span className="text-muted-foreground text-meta">{t("codeAuto")}</span>
                            </div>
                        </details>
                    ) : null}
                </form>
            </SheetBody>
            <SheetFooter>
                <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
                    {commonT("cancel")}
                </Button>
                <Button variant="primary" type="submit" form={formId} isLoading={pending}>
                    {commonT("save")}
                </Button>
            </SheetFooter>
        </SheetGuard>
    );
}

/** One selectable carrier: its official logo and name, as a radio card of the carrier group. */
function CarrierTile({ code, label }: { code: string; label: string }) {
    return (
        <RadioCard value={code} data-testid={`carrier-${code}`} className="min-h-11 gap-2.5 px-3 py-2 text-ui">
            <ProviderLogo code={code} name={label} size="lg" />
            <span className="min-w-0 truncate">{label}</span>
        </RadioCard>
    );
}

/** The scheduled-courier explanation and the way into the delivery-times editor. */
function ScheduledNote({
    method,
    onOpenSlots,
}: {
    method: AdminShippingMethod | null;
    onOpenSlots: (method: AdminShippingMethod) => void;
}) {
    const t = useTranslations("Shipping.editor");
    return (
        <div className="flex flex-col gap-3 rounded-lg border border-dashed bg-inset p-3">
            <p className="flex gap-2 text-ui leading-6">
                <CalendarDays aria-hidden="true" className="mt-1 size-4 shrink-0 text-muted-foreground" />
                {t("scheduledNote")}
            </p>
            {method === null ? (
                <p className="text-muted-foreground text-meta">{t("scheduledSaveFirst")}</p>
            ) : (
                <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => onOpenSlots(method)}>
                    {t("openSlots")}
                </Button>
            )}
        </div>
    );
}

/** A miniature of the storefront's rate card with the API-computed dates. */
function EstimatePreviewCard({
    draft,
    locale,
    dispatch,
    range,
    busy,
}: {
    draft: MethodDraft;
    locale: Locale;
    dispatch: string | null;
    range: { from: string; to: string } | null;
    busy: boolean;
}) {
    const t = useTranslations("Shipping.editor");
    const { editingLocale, mainLocale } = useEditingLocale();
    const title = displayLocalized(draft.title, editingLocale, mainLocale);
    const description = readLocalized(draft.description, editingLocale).trim();
    let line: string | null = null;
    if (draft.mode === "pickup" && dispatch) line = t("previewReady", { date: formatDeliveryDay(dispatch, locale) });
    else if (dispatch && range) {
        line = `${t("previewDispatch", { date: formatDeliveryDay(dispatch, locale) })} · ${t("previewDelivery", {
            range: formatDeliveryRange(range.from, range.to, locale),
        })}`;
    } else if (dispatch) line = t("previewDispatch", { date: formatDeliveryDay(dispatch, locale) });
    const logo = methodLogoCode({ delivery_mode: draft.mode, carrier_code: draft.carrierCode });

    return (
        <section
            aria-label={t("previewLegend")}
            className="flex flex-col gap-2 rounded-lg bg-inset p-3"
            data-testid="estimate-preview"
        >
            <span className="font-medium text-muted-foreground text-meta">{t("previewLegend")}</span>
            <div className={cn("flex items-center gap-3 rounded-lg border bg-card px-3 py-3", busy && "opacity-70")}>
                <ProviderLogo code={logo} size="xl" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate font-medium text-ui">{title}</span>
                    {description ? <span className="truncate text-muted-foreground text-meta">{description}</span> : null}
                    <span className="text-success text-meta" aria-live="polite">
                        {line ?? (draft.mode === "carrier" ? t("previewNoTransit") : "")}
                    </span>
                </div>
                <span className="shrink-0 text-muted-foreground text-meta">{t("previewPrice")}</span>
            </div>
            <span className="text-muted-foreground text-meta">{t("previewNote")}</span>
        </section>
    );
}
