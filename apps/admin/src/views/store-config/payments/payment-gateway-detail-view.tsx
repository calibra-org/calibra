"use client";

import type { Locale } from "@calibra/shared/i18n";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocale, useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import { PageHeader } from "#/components/PageHeader";
import { QueryErrorState } from "#/components/shared/query-error-state";
import { StatusBadge } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { Skeleton } from "#/components/ui/skeleton";
import { Spinner } from "#/components/ui/spinner";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "#/components/ui/tooltip";
import { type PaymentGatewayUpdate, usePaymentGateway, useUpdatePaymentGateway } from "#/lib/queries/payments";
import type { AdminPaymentGateway } from "#/lib/types";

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

function settingKeys(gateway: AdminPaymentGateway): string[] {
    const keys = new Set([...(KNOWN_SETTINGS[gateway.code] ?? []), ...Object.keys(gateway.settings)]);
    return [...keys];
}

function toForm(gateway: AdminPaymentGateway): GatewayForm {
    const settings: Record<string, string> = {};
    for (const key of settingKeys(gateway)) {
        settings[key] = SENSITIVE_KEYS.has(key) ? "" : (gateway.settings[key] ?? "");
    }
    return { enabled: gateway.enabled, ordering: gateway.ordering, settings };
}

/**
 * Builds the PATCH body from the dirty fields only. An empty sensitive field means "keep the stored
 * secret", so it never reaches the payload.
 */
function toUpdate(values: GatewayForm, dirty: Partial<Record<keyof GatewayForm, unknown>>): PaymentGatewayUpdate {
    const body: PaymentGatewayUpdate = {};
    if (dirty.enabled) body.enabled = values.enabled;
    if (dirty.ordering) body.ordering = values.ordering;
    const dirtySettings = (dirty.settings ?? {}) as Record<string, boolean | undefined>;
    const settings: Record<string, string> = {};
    for (const [key, isDirty] of Object.entries(dirtySettings)) {
        if (!isDirty) continue;
        const value = values.settings[key] ?? "";
        if (SENSITIVE_KEYS.has(key) && value === "") continue;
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
    const commonT = useTranslations("Common");
    const paymentsT = useTranslations("Payments");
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
                <PageHeader title={paymentsT("title")} subtitle={paymentsT("subtitle")} />
                <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-16 text-center">
                    <p className="text-muted-foreground text-sm">{commonT("noResults")}</p>
                </div>
            </section>
        );
    }

    return <PaymentGatewayForm gateway={gateway} />;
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
    const labelFor = (key: string) => fieldLabels[key] ?? key;

    const onSubmit = handleSubmit((values) => {
        const body = toUpdate(values, formState.dirtyFields as Partial<Record<keyof GatewayForm, unknown>>);
        if (Object.keys(body).length === 0) {
            reset(values);
            return;
        }
        update.mutate(
            { id: gateway.id, body },
            {
                onSuccess: () => {
                    const cleared = { ...values.settings };
                    for (const key of Object.keys(cleared)) if (SENSITIVE_KEYS.has(key)) cleared[key] = "";
                    reset({ ...values, settings: cleared });
                    toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
                },
                onError: () => toast.add({ title: t("saveError"), timeout: 3500, data: { tone: "error" } }),
            },
        );
    });

    const saveButton = (
        <Button type="submit" form="gateway-form" disabled={isStub || !formState.isDirty || update.isPending} className="gap-2">
            {update.isPending ? <Spinner className="size-4" /> : null}
            {t("save")}
        </Button>
    );

    return (
        <form id="gateway-form" onSubmit={onSubmit} className="flex flex-col gap-6">
            <PageHeader
                title={t("title", { title: gateway.title[locale] })}
                subtitle={t("subtitle")}
                actions={
                    <>
                        {formState.isDirty ? (
                            <Button type="button" variant="ghost" onClick={() => reset()} disabled={update.isPending}>
                                {t("discard")}
                            </Button>
                        ) : null}
                        {saveButton}
                    </>
                }
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                    <CardHeader className="pb-2">
                        <CardTitle className="text-sm">{t("configuration")}</CardTitle>
                        <CardDescription>{t("configurationHelp")}</CardDescription>
                    </CardHeader>
                    <CardContent className="grid grid-cols-1 gap-4 pt-5 md:grid-cols-2">
                        <div className="flex items-center justify-between md:col-span-2">
                            <Label htmlFor={`enabled-${gateway.code}`} className="text-sm">
                                {commonT("enabled")}
                            </Label>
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
                        <div className="flex flex-col gap-1.5">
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
                        {gridKeys.map((key) => {
                            const sensitive = SENSITIVE_KEYS.has(key);
                            const hasStoredSecret = sensitive && (gateway.settings[key] ?? "") !== "";
                            return (
                                <div key={key} className="flex flex-col gap-1.5">
                                    <Label htmlFor={`gw-${gateway.code}-${key}`}>{labelFor(key)}</Label>
                                    <Input
                                        id={`gw-${gateway.code}-${key}`}
                                        dir="ltr"
                                        type={sensitive ? "password" : "text"}
                                        autoComplete="off"
                                        placeholder={hasStoredSecret ? t("secretUnchanged") : undefined}
                                        {...register(`settings.${key}`)}
                                    />
                                </div>
                            );
                        })}
                        {gridKeys.length === 0 ? (
                            <p className="text-muted-foreground text-sm md:col-span-2">{t("noSettings")}</p>
                        ) : null}
                    </CardContent>
                </Card>

                <div className="flex flex-col gap-6">
                    {longKeys.map((key) => (
                        <Card key={key}>
                            <CardHeader className="pb-2">
                                <CardTitle className="text-sm">{labelFor(key)}</CardTitle>
                                <CardDescription>{t("customerInstructionsHelp")}</CardDescription>
                            </CardHeader>
                            <CardContent className="pt-5">
                                <Textarea rows={6} aria-label={labelFor(key)} {...register(`settings.${key}`)} />
                            </CardContent>
                        </Card>
                    ))}

                    <Card>
                        <CardContent className="flex flex-col gap-2 pt-6 text-sm">
                            <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">{commonT("active")}</span>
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
                                <span>{gateway.supportsRefunds ? commonT("yes") : commonT("no")}</span>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>
        </form>
    );
}
