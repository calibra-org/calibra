"use client";

import type { Locale } from "@calibra/shared/i18n";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocale, useTranslations } from "next-intl";
import { Controller, type UseFormReturn, useForm } from "react-hook-form";
import * as z from "zod";

import { PageHeader } from "#/components/PageHeader";
import { QueryErrorState } from "#/components/shared/query-error-state";
import { StatusBadge } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { StickyActionBar } from "#/components/ui/sticky-action-bar";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "#/components/ui/tooltip";
import { ChevronStart, SearchX } from "#/icons";
import { Link } from "#/lib/i18n/navigation";
import { type PaymentGatewayUpdate, usePaymentGateway, useUpdatePaymentGateway } from "#/lib/queries/payments";
import type { AdminPaymentGateway, PaymentSettingField } from "#/lib/types";

import { BooleanMark } from "../table-cells";

/**
 * Setting keys the API masks on read (mirrors `SENSITIVE_KEYS` in the api's payment-gateway
 * transformer). These render as password inputs that start empty; leaving one empty keeps the
 * stored secret.
 */
const SENSITIVE_KEYS = new Set([
    "merchant_id",
    "api_key",
    "secret",
    "secret_key",
    "client_secret",
    "private_key",
    "password",
    "token",
    "access_token",
]);

/**
 * Settings each live adapter actually reads, so the form shows them even before the first save.
 * `bank_transfer` stamps these onto the customer's order confirmation; other gateways only expose
 * whatever keys are already stored on the row.
 */
const KNOWN_SETTINGS: Record<string, readonly string[]> = {
    bank_transfer: ["iban", "account_name", "bank_name", "notes"],
};

/** Settings rendered as a multi-line textarea in the instructions card instead of the grid. */
const LONG_TEXT_KEYS = new Set(["notes"]);

const formSchema = z.object({
    enabled: z.boolean(),
    ordering: z.number().int().min(0),
    settings: z.record(z.string(), z.string()),
});

type GatewayForm = z.infer<typeof formSchema>;

/** Provider-declared fields first (their order is the form order), then known + stored extras. */
function settingKeys(gateway: AdminPaymentGateway): string[] {
    const keys = new Set([
        ...gateway.settingsSchema.map((field) => field.key),
        ...(KNOWN_SETTINGS[gateway.code] ?? []),
        ...Object.keys(gateway.settings),
    ]);
    return [...keys];
}

function schemaField(gateway: AdminPaymentGateway, key: string): PaymentSettingField | undefined {
    return gateway.settingsSchema.find((field) => field.key === key);
}

/** Masked on read: the static list, or anything the provider declares as `secret`. */
function isSecret(gateway: AdminPaymentGateway, key: string): boolean {
    return SENSITIVE_KEYS.has(key) || schemaField(gateway, key)?.type === "secret";
}

function toForm(gateway: AdminPaymentGateway): GatewayForm {
    const settings: Record<string, string> = {};
    for (const key of settingKeys(gateway)) {
        settings[key] = isSecret(gateway, key) ? "" : (gateway.settings[key] ?? "");
    }
    return { enabled: gateway.enabled, ordering: gateway.ordering, settings };
}

/**
 * Builds the PATCH body from the dirty fields only. An empty sensitive field means "keep the stored
 * secret", so it never reaches the payload.
 */
function toUpdate(
    gateway: AdminPaymentGateway,
    values: GatewayForm,
    dirty: Partial<Record<keyof GatewayForm, unknown>>,
): PaymentGatewayUpdate {
    const body: PaymentGatewayUpdate = {};
    if (dirty.enabled) body.enabled = values.enabled;
    if (dirty.ordering) body.ordering = values.ordering;
    const dirtySettings = (dirty.settings ?? {}) as Record<string, boolean | undefined>;
    const settings: Record<string, string> = {};
    for (const [key, isDirty] of Object.entries(dirtySettings)) {
        if (!isDirty) continue;
        const value = values.settings[key] ?? "";
        if (isSecret(gateway, key) && value === "") continue;
        settings[key] = value;
    }
    if (Object.keys(settings).length > 0) body.settings = settings;
    return body;
}

/**
 * Payment-gateway detail screen — the per-PSP configuration form. Resolves the gateway by `code` from
 * the cached gateways list (`usePaymentGateway`): a skeleton while the list loads, a retry-able error
 * state when it fails, a not-found state for an unknown code (`null`), and otherwise the editable config.
 */
export function PaymentGatewayDetailView({ code }: { code: string }) {
    const t = useTranslations("Payments.detail");
    const { data: gateway, isPending, refetch } = usePaymentGateway(code);

    if (isPending) {
        return (
            <section className="flex flex-col gap-6">
                <Skeleton className="h-16 w-full rounded-lg" />
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                    <Skeleton className="h-80 w-full rounded-xl lg:col-span-2" />
                    <Skeleton className="h-80 w-full rounded-xl" />
                </div>
            </section>
        );
    }

    if (gateway === undefined) return <QueryErrorState onRetry={() => void refetch()} />;

    if (gateway === null) {
        return (
            <section className="flex flex-col gap-6">
                <BackToPayments />
                <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-16 text-center">
                    <SearchX className="size-8 text-muted-foreground" aria-hidden="true" />
                    <h1 className="font-semibold text-lg">{t("notFoundTitle")}</h1>
                    <p className="max-w-md text-balance text-muted-foreground text-sm">{t("notFoundBody")}</p>
                    <Button asChild variant="outline" size="sm" className="mt-1">
                        <Link href="/payments">{t("backToList")}</Link>
                    </Button>
                </div>
            </section>
        );
    }

    return <PaymentGatewayForm gateway={gateway} />;
}

/** Quiet start-aligned link back to the gateways list, above the page title. */
function BackToPayments() {
    const t = useTranslations("Payments.detail");
    return (
        <Link
            href="/payments"
            className="inline-flex w-fit items-center gap-1 text-muted-foreground text-sm transition-colors hover:text-foreground"
        >
            <ChevronStart className="size-4" aria-hidden="true" />
            {t("backToList")}
        </Link>
    );
}

/**
 * Mounted once the gateway resolves so `useForm` seeds its defaults on first render. Save is enabled
 * only while the form is dirty; stub gateways keep the enable switch and Save locked behind the
 * explanatory tooltip (the API rejects enabling them anyway).
 */
function PaymentGatewayForm({ gateway }: { gateway: AdminPaymentGateway }) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Payments.detail");
    const commonT = useTranslations("Common");
    const paymentsT = useTranslations("Payments");
    const fieldLabels = t.raw("fields") as Record<string, string>;
    const update = useUpdatePaymentGateway();

    const form = useForm<GatewayForm>({ resolver: zodResolver(formSchema), defaultValues: toForm(gateway) });
    const { control, register, handleSubmit, reset, formState } = form;

    const isStub = gateway.implementationStatus === "stub";
    const stubTooltip = paymentsT("stub.tooltip");
    const keys = settingKeys(gateway);
    const gridKeys = keys.filter((key) => !LONG_TEXT_KEYS.has(key));
    const longKeys = keys.filter((key) => LONG_TEXT_KEYS.has(key));
    const labelFor = (key: string) => schemaField(gateway, key)?.label[locale] ?? fieldLabels[key] ?? key;

    const onSubmit = handleSubmit((values) => {
        const body = toUpdate(gateway, values, formState.dirtyFields as Partial<Record<keyof GatewayForm, unknown>>);
        if (Object.keys(body).length === 0) {
            reset(values);
            return;
        }
        update.mutate(
            { id: gateway.id, body },
            {
                onSuccess: () => {
                    const cleared = { ...values.settings };
                    for (const key of Object.keys(cleared)) if (isSecret(gateway, key)) cleared[key] = "";
                    reset({ ...values, settings: cleared });
                    toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
                },
                onError: () => toast.add({ title: t("saveError"), timeout: 3500, data: { tone: "error" } }),
            },
        );
    });

    return (
        <form id="gateway-form" onSubmit={onSubmit} className="flex flex-col gap-6">
            <div className="flex flex-col gap-3">
                <BackToPayments />
                <PageHeader
                    title={
                        <span className="flex items-center gap-3">
                            <ProviderLogo code={gateway.code} size="xl" name={gateway.title[locale]} />
                            <span className="min-w-0">{t("title", { title: gateway.title[locale] })}</span>
                        </span>
                    }
                    subtitle={t(longKeys.length > 0 ? "subtitle" : "subtitleBasic")}
                />
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                    <CardHeader className="pb-2">
                        <CardTitle className="text-base">{t("configuration")}</CardTitle>
                        <CardDescription>{t("configurationHelp")}</CardDescription>
                    </CardHeader>
                    <CardContent className="grid grid-cols-1 gap-4 pt-2 md:grid-cols-2">
                        <div className="flex items-center justify-between gap-4 md:col-span-2">
                            <div className="flex flex-col gap-1">
                                <Label htmlFor={`enabled-${gateway.code}`} className="text-sm">
                                    {commonT("enabled")}
                                </Label>
                                {isStub ? <p className="text-muted-foreground text-xs">{stubTooltip}</p> : null}
                            </div>
                            {isStub ? (
                                <TooltipProvider>
                                    <Tooltip>
                                        <TooltipTrigger className="inline-flex items-center" aria-label={stubTooltip}>
                                            <Switch id={`enabled-${gateway.code}`} checked={false} disabled />
                                        </TooltipTrigger>
                                        <TooltipContent className="max-w-xs">{stubTooltip}</TooltipContent>
                                    </Tooltip>
                                </TooltipProvider>
                            ) : (
                                <Controller
                                    control={control}
                                    name="enabled"
                                    render={({ field }) => (
                                        <Switch
                                            id={`enabled-${gateway.code}`}
                                            checked={field.value}
                                            onCheckedChange={field.onChange}
                                        />
                                    )}
                                />
                            )}
                        </div>
                        <div className="flex flex-col gap-1.5 md:col-span-2">
                            <Label htmlFor={`ordering-${gateway.code}`}>{t("ordering")}</Label>
                            <Controller
                                control={control}
                                name="ordering"
                                render={({ field }) => (
                                    <NumberField
                                        id={`ordering-${gateway.code}`}
                                        value={field.value}
                                        onValueChange={(next) => field.onChange(next ?? 0)}
                                        min={0}
                                        className="max-w-40"
                                    />
                                )}
                            />
                            <p className="text-muted-foreground text-xs">{t("orderingHelp")}</p>
                        </div>
                        {gridKeys.map((key) => (
                            <SettingInput
                                key={key}
                                gateway={gateway}
                                fieldKey={key}
                                field={schemaField(gateway, key)}
                                label={labelFor(key)}
                                locale={locale}
                                secret={isSecret(gateway, key)}
                                form={form}
                            />
                        ))}
                        {gridKeys.length === 0 ? (
                            <p className="text-muted-foreground text-sm md:col-span-2">{t("noSettings")}</p>
                        ) : null}
                    </CardContent>
                </Card>

                <div className="flex flex-col gap-6">
                    {longKeys.map((key) => (
                        <Card key={key}>
                            <CardHeader className="pb-2">
                                <CardTitle className="text-base">{labelFor(key)}</CardTitle>
                                <CardDescription>{t("customerInstructionsHelp")}</CardDescription>
                            </CardHeader>
                            <CardContent className="pt-2">
                                <Textarea rows={6} aria-label={labelFor(key)} {...register(`settings.${key}`)} />
                            </CardContent>
                        </Card>
                    ))}

                    {gateway.devOnly ? (
                        <Card>
                            <CardHeader className="pb-2">
                                <CardTitle className="flex items-center gap-2 text-base">{paymentsT("devOnly.badge")}</CardTitle>
                                <CardDescription>{paymentsT("devOnly.help")}</CardDescription>
                            </CardHeader>
                        </Card>
                    ) : null}

                    <Card>
                        <CardContent className="flex flex-col gap-2 text-sm">
                            <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">{paymentsT("table.status")}</span>
                                {isStub ? (
                                    <StatusBadge tone="warning">{paymentsT("stub.badge")}</StatusBadge>
                                ) : (
                                    <StatusBadge tone={gateway.enabled ? "success" : "neutral"}>
                                        {gateway.enabled ? commonT("enabled") : commonT("disabled")}
                                    </StatusBadge>
                                )}
                            </div>
                            <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">{t("refunds")}</span>
                                <BooleanMark value={gateway.supportsRefunds} />
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>

            <StickyActionBar open={formState.isDirty}>
                <div className="flex items-center gap-4">
                    <span className="font-medium text-foreground text-sm">{t("unsaved")}</span>
                    <Button type="button" variant="ghost" onClick={() => reset()} disabled={update.isPending}>
                        {t("discard")}
                    </Button>
                    <Button type="submit" disabled={isStub || !formState.isDirty} isLoading={update.isPending}>
                        {t("save")}
                    </Button>
                </div>
            </StickyActionBar>
        </form>
    );
}

/**
 * One settings control, typed by the provider's schema: `boolean` → switch, `select` → select,
 * `number` / `url` → typed input, `secret` → password input that starts empty (empty = keep the
 * stored value). Values travel as strings; the API's providers parse them.
 */
function SettingInput({
    gateway,
    fieldKey,
    field,
    label,
    locale,
    secret,
    form,
}: {
    gateway: AdminPaymentGateway;
    fieldKey: string;
    field: PaymentSettingField | undefined;
    label: string;
    locale: Locale;
    secret: boolean;
    form: UseFormReturn<GatewayForm>;
}) {
    const t = useTranslations("Payments.detail");
    const id = `gw-${gateway.code}-${fieldKey}`;
    const name = `settings.${fieldKey}` as const;
    const help = field?.help?.[locale];
    const fallback = field?.default === null || field?.default === undefined ? undefined : String(field.default);
    const hasStoredSecret = secret && (gateway.settings[fieldKey] ?? "") !== "";

    if (field?.type === "boolean") {
        return (
            <div className="flex items-center justify-between gap-4 md:col-span-2">
                <div className="flex flex-col gap-1">
                    <Label htmlFor={id}>{label}</Label>
                    {help ? <p className="text-muted-foreground text-xs">{help}</p> : null}
                </div>
                <Controller
                    control={form.control}
                    name={name}
                    render={({ field: control }) => (
                        <Switch
                            id={id}
                            checked={(control.value || fallback) === "true"}
                            onCheckedChange={(checked) => control.onChange(checked ? "true" : "false")}
                        />
                    )}
                />
            </div>
        );
    }

    if (field?.type === "select" && field.options) {
        const options = field.options;
        return (
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={id}>{label}</Label>
                <Controller
                    control={form.control}
                    name={name}
                    render={({ field: control }) => (
                        <Select
                            value={control.value || fallback || ""}
                            onValueChange={(value) => control.onChange(String(value ?? ""))}
                        >
                            <SelectTrigger id={id} className="h-9">
                                <SelectValue className="flex-1 truncate text-start">
                                    {(value) => options.find((o) => o.value === value)?.label[locale] ?? String(value ?? "")}
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                {options.map((option) => (
                                    <SelectItem key={option.value} value={option.value}>
                                        {option.label[locale]}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    )}
                />
                {help ? <p className="text-muted-foreground text-xs">{help}</p> : null}
            </div>
        );
    }

    let inputType = "text";
    if (secret) inputType = "password";
    else if (field?.type === "number") inputType = "number";
    else if (field?.type === "url") inputType = "url";

    return (
        <div className="flex flex-col gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            <Input
                id={id}
                dir="ltr"
                type={inputType}
                autoComplete="off"
                placeholder={hasStoredSecret ? t("secretUnchanged") : secret ? undefined : fallback}
                {...form.register(name)}
            />
            {help ? <p className="text-muted-foreground text-xs">{help}</p> : null}
        </div>
    );
}
