"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { Locale } from "@raayti/shared/i18n";
import { formatMoney } from "@raayti/shared/money";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { type Control, Controller, type UseFormReset, useForm, useFormState, useWatch } from "react-hook-form";

import { QueryErrorState } from "#/components/shared/query-error-state";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { StickyActionBar } from "#/components/ui/sticky-action-bar";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type AdminGeneralSettings, useGeneralSettings, useUpdateGeneralSettings } from "#/lib/queries/general-settings";
import { cn } from "#/lib/utils";

import { type GeneralForm, generalFormSchema, previewConfig, toForm, toUpdate } from "./schema";

/** A sample BASE-minor amount (≈ 125,000 Toman) used for the live currency preview. */
const PREVIEW_AMOUNT = 1_250_000;

export function GeneralSettings() {
    const { data, isPending, refetch } = useGeneralSettings();
    if (isPending) {
        return (
            <div className="flex flex-col gap-6">
                <Skeleton className="h-56 w-full rounded-xl" />
                <Skeleton className="h-44 w-full rounded-xl" />
                <Skeleton className="h-56 w-full rounded-xl" />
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
        <form onSubmit={onSubmit} className="flex flex-col gap-6">
            {/* Store Address */}
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-base">{t("storeAddress.title")}</CardTitle>
                    <CardDescription>{t("storeAddress.subtitle")}</CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-x-6 gap-y-5 pt-2 sm:grid-cols-2">
                    <Field label={t("storeAddress.address1")} className="sm:col-span-2">
                        <Input {...register("storeAddress1")} />
                    </Field>
                    <Field label={t("storeAddress.address2")} className="sm:col-span-2">
                        <Input {...register("storeAddress2")} />
                    </Field>
                    <Field label={t("storeAddress.country")}>
                        <Controller
                            control={control}
                            name="country"
                            render={({ field }) => (
                                <Select value={field.value} onValueChange={field.onChange}>
                                    <SelectTrigger>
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
                    <Field label={t("storeAddress.state")}>
                        <Controller
                            control={control}
                            name="storeState"
                            render={({ field }) => (
                                <Select
                                    value={field.value === "" ? "__none__" : field.value}
                                    onValueChange={(v) => field.onChange(v === "__none__" ? "" : v)}
                                >
                                    <SelectTrigger>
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
                    <Field label={t("storeAddress.city")}>
                        <Input {...register("storeCity")} />
                    </Field>
                    <Field label={t("storeAddress.postcode")}>
                        <Input {...register("storePostcode")} dir="ltr" />
                    </Field>
                </CardContent>
            </Card>

            {/* General options */}
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-base">{t("generalOptions.title")}</CardTitle>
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
                    <CardTitle className="text-base">{t("taxes.title")}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col divide-y pt-2">
                    <ToggleRow label={t("taxes.enable")} description={t("taxes.enableHelp")}>
                        <Controller
                            control={control}
                            name="taxesEnabled"
                            render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />}
                        />
                    </ToggleRow>
                    <ToggleRow label={t("taxes.coupons")} description={t("taxes.couponsHelp")}>
                        <Controller
                            control={control}
                            name="couponsEnabled"
                            render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />}
                        />
                    </ToggleRow>
                    <ToggleRow label={t("taxes.sequential")} description={t("taxes.sequentialHelp")}>
                        <Controller
                            control={control}
                            name="calcDiscountsSequentially"
                            render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />}
                        />
                    </ToggleRow>
                </CardContent>
            </Card>

            {/* Currency options */}
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-base">{t("currency.title")}</CardTitle>
                    <CardDescription>{t("currency.subtitle")}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-5 pt-2">
                    <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                        <Field label={t("currency.currency")}>
                            <Controller
                                control={control}
                                name="currencyDisplay"
                                render={({ field }) => (
                                    <Select value={field.value} onValueChange={field.onChange}>
                                        <SelectTrigger>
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
                            <Field label={t("currency.thousandSep")}>
                                <Input
                                    {...register("thousandSep")}
                                    dir="ltr"
                                    className={locale === "fa" ? "text-end" : undefined}
                                />
                            </Field>
                            <SeparatorsGuard control={control}>
                                {(sepEqual) => (
                                    <Field label={t("currency.decimalSep")} error={sepEqual ? t("currency.sepEqual") : undefined}>
                                        <Input
                                            {...register("decimalSep")}
                                            dir="ltr"
                                            className={locale === "fa" ? "text-end" : undefined}
                                            aria-invalid={sepEqual}
                                        />
                                    </Field>
                                )}
                            </SeparatorsGuard>
                            <Field label={t("currency.numDecimals")}>
                                <Controller
                                    control={control}
                                    name="numDecimals"
                                    render={({ field }) => (
                                        <NumberField
                                            value={field.value}
                                            onValueChange={(next) => field.onChange(next ?? 0)}
                                            min={0}
                                            max={4}
                                        />
                                    )}
                                />
                            </Field>
                            <div className="flex flex-col gap-1.5">
                                <Label className="text-sm">{t("currency.preview")}</Label>
                                <div
                                    className="flex h-9 items-center rounded-md border border-dashed bg-muted/40 px-3 font-medium text-sm tabular-nums"
                                    dir={locale === "fa" ? "rtl" : "ltr"}
                                >
                                    <MoneyPreview control={control} currencies={currencies} locale={locale} />
                                </div>
                            </div>
                        </div>
                    </div>
                </CardContent>
            </Card>

            {/* Floating, bottom-center action pill — slides up when there are unsaved changes */}
            <GeneralSaveBar control={control} reset={reset} isPending={update.isPending} isError={update.isError} />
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

function GeneralSaveBar({
    control,
    reset,
    isPending,
    isError,
}: {
    control: Control<GeneralForm>;
    reset: UseFormReset<GeneralForm>;
    isPending: boolean;
    isError: boolean;
}) {
    const t = useTranslations("Settings.general");
    const tRoot = useTranslations("Settings");
    const { isDirty } = useFormState({ control });
    const sepEqual = useSeparatorsEqual(control);
    const canSave = isDirty && !sepEqual && !isPending;

    return (
        <StickyActionBar open={isDirty}>
            <div className="flex items-center gap-4">
                <span className={cn("text-sm", isError ? "text-destructive" : "font-medium text-foreground")}>
                    {isError ? t("saveError") : t("unsaved")}
                </span>
                <Button type="button" variant="ghost" onClick={() => reset()} disabled={isPending}>
                    {t("discard")}
                </Button>
                <Button variant="primary" type="submit" disabled={!canSave} isLoading={isPending}>
                    {tRoot("save")}
                </Button>
            </div>
        </StickyActionBar>
    );
}

function Field({
    label,
    error,
    className,
    children,
}: {
    label: string;
    error?: string;
    className?: string;
    children: ReactNode;
}) {
    return (
        <div className={cn("flex flex-col gap-1.5", className)}>
            <Label className="text-sm">{label}</Label>
            {children}
            {error !== undefined ? <p className="text-destructive text-xs">{error}</p> : null}
        </div>
    );
}

function ToggleRow({ label, description, children }: { label: string; description?: string; children: ReactNode }) {
    return (
        <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
            <div className="flex flex-col gap-0.5">
                <Label className="text-sm">{label}</Label>
                {description !== undefined ? (
                    <p className="text-muted-foreground text-xs leading-relaxed">{description}</p>
                ) : null}
            </div>
            <div className="shrink-0 pt-0.5">{children}</div>
        </div>
    );
}

interface SelectFieldProps {
    control: Control<GeneralForm>;
    name: keyof GeneralForm;
    label: string;
    options: { value: string; label: string }[];
}

function SelectField({ control, name, label, options }: SelectFieldProps) {
    return (
        <Field label={label}>
            <Controller
                control={control}
                name={name}
                render={({ field }) => (
                    <Select
                        value={field.value === "" ? "__empty__" : String(field.value)}
                        onValueChange={(v) => field.onChange(v === "__empty__" ? "" : v)}
                    >
                        <SelectTrigger>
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
