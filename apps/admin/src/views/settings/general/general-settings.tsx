"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { Locale } from "@raayti/shared/i18n";
import { formatMoney } from "@raayti/shared/money";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { type Control, Controller, type UseFormReset, useForm, useFormState, useWatch } from "react-hook-form";

import { SettingRow } from "#/components/record/setting-row";
import { QueryErrorState } from "#/components/shared/query-error-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type AdminGeneralSettings, useGeneralSettings, useUpdateGeneralSettings } from "#/lib/queries/general-settings";
import { cn } from "#/lib/utils";

import { useSettingsSave } from "../settings-save";

import { type GeneralForm, generalFormSchema, previewConfig, toForm, toUpdate } from "./schema";

/** A sample BASE-minor amount (≈ 125,000 Toman) used for the live currency preview. */
const PREVIEW_AMOUNT = 1_250_000;

export function GeneralSettings() {
    const { data, isPending, refetch } = useGeneralSettings();
    if (isPending) {
        return (
            <div className="flex flex-col gap-6">
                <Skeleton className="h-56 w-full rounded-lg" />
                <Skeleton className="h-44 w-full rounded-lg" />
                <Skeleton className="h-56 w-full rounded-lg" />
            </div>
        );
    }
    if (data === undefined) return <QueryErrorState onRetry={() => void refetch()} />;
    return <GeneralSettingsForm data={data} />;
}

/**
 * Mounted only once `data` exists so `useForm` seeds `defaultValues` from the first render — the
 * Select/Switch controls are controlled from the start (no uncontrolled→controlled flip).
 */
function GeneralSettingsForm({ data }: { data: AdminGeneralSettings }) {
    const t = useTranslations("Settings.general");
    const locale = useLocale() as Locale;
    const update = useUpdateGeneralSettings();

    const form = useForm<GeneralForm>({ resolver: zodResolver(generalFormSchema), defaultValues: toForm(data) });
    const { control, register, handleSubmit, reset } = form;

    const { currencies, provinces, countries } = data.options;

    const onSubmit = handleSubmit((vals) => {
        if (vals.thousandSep === vals.decimalSep) return;
        update.mutate(toUpdate(vals), {
            onSuccess: () => reset(vals),
            onError: (error) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } }),
        });
    });

    return (
        <form id={GENERAL_FORM_ID} onSubmit={onSubmit} className="flex flex-col gap-6">
            {/* Store Address */}
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle>{t("storeAddress.title")}</CardTitle>
                    <CardDescription>{t("storeAddress.subtitle")}</CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-x-6 gap-y-5 pt-2 sm:grid-cols-2">
                    <Field label={t("storeAddress.address1")} htmlFor="general-store-address-1" className="sm:col-span-2">
                        <Input id="general-store-address-1" {...register("storeAddress1")} />
                    </Field>
                    <Field label={t("storeAddress.address2")} htmlFor="general-store-address-2" className="sm:col-span-2">
                        <Input id="general-store-address-2" {...register("storeAddress2")} />
                    </Field>
                    <Field label={t("storeAddress.country")} htmlFor="general-country">
                        <Controller
                            control={control}
                            name="country"
                            render={({ field }) => (
                                <Select value={field.value} onValueChange={field.onChange}>
                                    <SelectTrigger id="general-country">
                                        <SelectValue>
                                            {(value) => countries.find((c) => c.code === value)?.name[locale] ?? ""}
                                        </SelectValue>
                                    </SelectTrigger>
                                    <SelectContent>
                                        {countries.map((c) => (
                                            <SelectItem key={c.code} value={c.code} disabled={!c.enabled}>
                                                {c.name[locale]}
                                                {c.enabled ? "" : ` — ${t("comingSoon")}`}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            )}
                        />
                    </Field>
                    <Field label={t("storeAddress.state")} htmlFor="general-state">
                        <Controller
                            control={control}
                            name="storeState"
                            render={({ field }) => (
                                <Select
                                    value={field.value === "" ? "__none__" : field.value}
                                    onValueChange={(v) => field.onChange(v === "__none__" ? "" : v)}
                                >
                                    <SelectTrigger id="general-state">
                                        <SelectValue>
                                            {(value) =>
                                                !value || value === "__none__"
                                                    ? t("storeAddress.statePlaceholder")
                                                    : (provinces.find((p) => p.code === value)?.name[locale] ?? "")
                                            }
                                        </SelectValue>
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="__none__">{t("storeAddress.statePlaceholder")}</SelectItem>
                                        {provinces.map((p) => (
                                            <SelectItem key={p.code} value={p.code}>
                                                {p.name[locale]}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            )}
                        />
                    </Field>
                    <Field label={t("storeAddress.city")} htmlFor="general-city">
                        <Input id="general-city" {...register("storeCity")} />
                    </Field>
                    <Field label={t("storeAddress.postcode")} htmlFor="general-postcode">
                        <Input id="general-postcode" {...register("storePostcode")} dir="ltr" />
                    </Field>
                </CardContent>
            </Card>

            {/* General options */}
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle>{t("generalOptions.title")}</CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-x-6 gap-y-5 lg:grid-cols-2">
                    <SelectField
                        control={control}
                        name="sellingLocations"
                        label={t("generalOptions.selling")}
                        options={[
                            { value: "all", label: t("generalOptions.sellingAll") },
                            { value: "all_except", label: t("generalOptions.sellingAllExcept") },
                            { value: "specific", label: t("generalOptions.sellingSpecific") },
                        ]}
                    />
                    <SelectField
                        control={control}
                        name="shippingLocations"
                        label={t("generalOptions.shipping")}
                        options={[
                            { value: "", label: t("generalOptions.shippingSell") },
                            { value: "all", label: t("generalOptions.shippingAll") },
                            { value: "specific", label: t("generalOptions.shippingSpecific") },
                            { value: "disabled", label: t("generalOptions.shippingDisabled") },
                        ]}
                    />
                    <SelectField
                        control={control}
                        name="defaultCustomerLocation"
                        label={t("generalOptions.customer")}
                        options={[
                            { value: "none", label: t("generalOptions.customerNone") },
                            { value: "base", label: t("generalOptions.customerBase") },
                            { value: "geolocation", label: t("generalOptions.customerGeo") },
                            { value: "geolocation_ajax", label: t("generalOptions.customerGeoCache") },
                        ]}
                    />
                </CardContent>
            </Card>

            {/* Taxes and coupons */}
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle>{t("taxes.title")}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col divide-y divide-border-subtle pt-2">
                    <ToggleRow id="general-taxesEnabled" label={t("taxes.enable")} description={t("taxes.enableHelp")}>
                        <Controller
                            control={control}
                            name="taxesEnabled"
                            render={({ field }) => (
                                <Switch id="general-taxesEnabled" checked={field.value} onCheckedChange={field.onChange} />
                            )}
                        />
                    </ToggleRow>
                    <ToggleRow id="general-couponsEnabled" label={t("taxes.coupons")} description={t("taxes.couponsHelp")}>
                        <Controller
                            control={control}
                            name="couponsEnabled"
                            render={({ field }) => (
                                <Switch id="general-couponsEnabled" checked={field.value} onCheckedChange={field.onChange} />
                            )}
                        />
                    </ToggleRow>
                    <ToggleRow
                        id="general-calcDiscountsSequentially"
                        label={t("taxes.sequential")}
                        description={t("taxes.sequentialHelp")}
                    >
                        <Controller
                            control={control}
                            name="calcDiscountsSequentially"
                            render={({ field }) => (
                                <Switch
                                    id="general-calcDiscountsSequentially"
                                    checked={field.value}
                                    onCheckedChange={field.onChange}
                                />
                            )}
                        />
                    </ToggleRow>
                </CardContent>
            </Card>

            {/* Currency options */}
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle>{t("currency.title")}</CardTitle>
                    <CardDescription>{t("currency.subtitle")}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-5 pt-2">
                    <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                        <Field label={t("currency.currency")} htmlFor="general-currency">
                            <Controller
                                control={control}
                                name="currencyDisplay"
                                render={({ field }) => (
                                    <Select value={field.value} onValueChange={field.onChange}>
                                        <SelectTrigger id="general-currency">
                                            <SelectValue>
                                                {(value) => {
                                                    const c = currencies.find((x) => x.code === value);
                                                    return c ? `${c.name[locale]} (${c.code})` : "";
                                                }}
                                            </SelectValue>
                                        </SelectTrigger>
                                        <SelectContent>
                                            {currencies.map((c) => (
                                                <SelectItem key={c.code} value={c.code} disabled={!c.enabled}>
                                                    {c.name[locale]} ({c.code}){c.enabled ? "" : ` — ${t("comingSoon")}`}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                )}
                            />
                        </Field>
                        <SelectField
                            control={control}
                            name="currencyPosition"
                            label={t("currency.position")}
                            options={[
                                { value: "left", label: t("currency.posLeft") },
                                { value: "right", label: t("currency.posRight") },
                                { value: "left_space", label: t("currency.posLeftSpace") },
                                { value: "right_space", label: t("currency.posRightSpace") },
                            ]}
                        />
                    </div>
                    <div className="@container">
                        <div className="grid grid-cols-2 items-start gap-x-6 gap-y-5 @2xl:grid-cols-4">
                            <Field label={t("currency.thousandSep")} htmlFor="general-thousand-sep">
                                <Input
                                    id="general-thousand-sep"
                                    {...register("thousandSep")}
                                    dir="ltr"
                                    className={locale === "fa" ? "text-end" : undefined}
                                />
                            </Field>
                            <SeparatorsGuard control={control}>
                                {(sepEqual) => (
                                    <Field
                                        label={t("currency.decimalSep")}
                                        htmlFor="general-decimal-sep"
                                        error={sepEqual ? t("currency.sepEqual") : undefined}
                                    >
                                        <Input
                                            id="general-decimal-sep"
                                            {...register("decimalSep")}
                                            dir="ltr"
                                            className={locale === "fa" ? "text-end" : undefined}
                                            aria-invalid={sepEqual}
                                        />
                                    </Field>
                                )}
                            </SeparatorsGuard>
                            <Field label={t("currency.numDecimals")} htmlFor="general-num-decimals">
                                <Controller
                                    control={control}
                                    name="numDecimals"
                                    render={({ field }) => (
                                        <NumberField
                                            id="general-num-decimals"
                                            value={field.value}
                                            onValueChange={(next) => field.onChange(next ?? 0)}
                                            min={0}
                                            max={4}
                                        />
                                    )}
                                />
                            </Field>
                            <div className="flex flex-col gap-1.5">
                                <span id="general-preview-label" className="font-medium text-ui">
                                    {t("currency.preview")}
                                </span>
                                <div
                                    aria-labelledby="general-preview-label"
                                    className="flex h-9 items-center rounded-md border border-dashed bg-inset px-3 font-medium text-ui tabular-nums"
                                    dir={locale === "fa" ? "rtl" : "ltr"}
                                >
                                    <MoneyPreview control={control} currencies={currencies} locale={locale} />
                                </div>
                            </div>
                        </div>
                    </div>
                </CardContent>
            </Card>

            <GeneralSaveState control={control} reset={reset} isPending={update.isPending} />
        </form>
    );
}

/**
 * The live-subscribed leaves below read form values through `useWatch` / `useFormState`, so a
 * keystroke re-renders only the leaf that shows the derived value — a render-time `watch()` in the
 * form body re-rendered every card (and every Select tree) on each key.
 */
function useSeparatorsEqual(control: Control<GeneralForm>): boolean {
    const [thousandSep, decimalSep] = useWatch({ control, name: ["thousandSep", "decimalSep"] });
    return thousandSep === decimalSep;
}

function SeparatorsGuard({ control, children }: { control: Control<GeneralForm>; children: (sepEqual: boolean) => ReactNode }) {
    return children(useSeparatorsEqual(control));
}

function MoneyPreview({
    control,
    currencies,
    locale,
}: {
    control: Control<GeneralForm>;
    currencies: AdminGeneralSettings["options"]["currencies"];
    locale: Locale;
}) {
    const [currencyDisplay, currencyPosition, thousandSep, decimalSep, numDecimals] = useWatch({
        control,
        name: ["currencyDisplay", "currencyPosition", "thousandSep", "decimalSep", "numDecimals"],
    });
    const config = previewConfig({ currencyDisplay, currencyPosition, thousandSep, decimalSep, numDecimals }, currencies);
    return formatMoney(PREVIEW_AMOUNT, config, { locale: locale === "fa" ? "fa" : "en" });
}

/** The form the page header's Save submits. */
const GENERAL_FORM_ID = "settings-general-form";

/** Reports the form's save state to the page header (its own subscriptions, so a keystroke re-renders only this leaf). */
function GeneralSaveState({
    control,
    reset,
    isPending,
}: {
    control: Control<GeneralForm>;
    reset: UseFormReset<GeneralForm>;
    isPending: boolean;
}) {
    const { isDirty } = useFormState({ control });
    const t = useTranslations("Settings.general");
    const sepEqual = useSeparatorsEqual(control);
    useSettingsSave({
        formId: GENERAL_FORM_ID,
        dirty: isDirty,
        canSave: isDirty && !sepEqual && !isPending,
        isSaving: isPending,
        disabledReason: sepEqual ? t("currency.sepEqual") : undefined,
        onDiscard: reset,
    });
    return null;
}

function Field({
    label,
    htmlFor,
    error,
    className,
    children,
}: {
    label: string;
    /** The control's `id`: every control has a programmatic label (`docs/detail-pages.md` §1.6). */
    htmlFor: string;
    error?: string;
    className?: string;
    children: ReactNode;
}) {
    return (
        <div className={cn("flex flex-col gap-1.5", className)}>
            <Label htmlFor={htmlFor} className="text-ui">
                {label}
            </Label>
            {children}
            {error !== undefined ? <p className="text-danger text-meta">{error}</p> : null}
        </div>
    );
}

/** A switch beside its label (`SettingRow`, §1.6): the control at the inline start, never 780px away. */
function ToggleRow({
    id,
    label,
    description,
    children,
}: {
    id: string;
    label: string;
    description?: string;
    children: ReactNode;
}) {
    return <SettingRow htmlFor={id} label={label} hint={description} control={children} className="py-3 first:pt-0 last:pb-0" />;
}

interface SelectFieldProps {
    control: Control<GeneralForm>;
    name: keyof GeneralForm;
    label: string;
    options: { value: string; label: string }[];
}

function SelectField({ control, name, label, options }: SelectFieldProps) {
    return (
        <Field label={label} htmlFor={`general-${name}`}>
            <Controller
                control={control}
                name={name}
                render={({ field }) => (
                    <Select
                        value={field.value === "" ? "__empty__" : String(field.value)}
                        onValueChange={(v) => field.onChange(v === "__empty__" ? "" : v)}
                    >
                        <SelectTrigger id={`general-${name}`}>
                            <SelectValue>
                                {(value) => {
                                    const real = value === "__empty__" ? "" : value;
                                    return options.find((o) => o.value === real)?.label ?? "";
                                }}
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {options.map((o) => (
                                <SelectItem
                                    key={o.value === "" ? "__empty__" : o.value}
                                    value={o.value === "" ? "__empty__" : o.value}
                                >
                                    {o.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                )}
            />
        </Field>
    );
}
