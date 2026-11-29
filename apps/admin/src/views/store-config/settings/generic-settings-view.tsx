"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import * as z from "zod";

import { QueryErrorState } from "#/components/shared/query-error-state";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { Skeleton } from "#/components/ui/skeleton";
import { Spinner } from "#/components/ui/spinner";
import { StickyActionBar } from "#/components/ui/sticky-action-bar";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type AdminSettingsGroup,
    type AdminSettingsGroupValues,
    type SettingsGroupKey,
    useSettingsGroup,
    useUpdateSettingsGroup,
} from "#/lib/queries/settings-groups";
import { cn } from "#/lib/utils";

type FieldKey = keyof AdminSettingsGroupValues;
type FieldKind = "number" | "switch" | "url" | "phone" | "text";

/**
 * Controls per registry group. Mirrors the API registry (`#services/settings_groups`) — every key
 * here has a live consumer in the app, so each control changes real behaviour.
 */
const GROUP_FIELDS: Record<SettingsGroupKey, Array<{ key: FieldKey; kind: FieldKind }>> = {
    products: [{ key: "low_stock_threshold_default", kind: "number" }],
    tax: [{ key: "prices_include_tax", kind: "switch" }],
    advanced: [
        { key: "checkout_return_url_success", kind: "url" },
        { key: "checkout_return_url_failed", kind: "url" },
        { key: "payment_callback_base_url", kind: "url" },
        { key: "sms_from_number", kind: "phone" },
    ],
    notifications: [
        { key: "order_placed_sms", kind: "switch" },
        { key: "order_placed_email", kind: "switch" },
        { key: "order_paid_sms", kind: "switch" },
        { key: "order_paid_email", kind: "switch" },
        { key: "order_shipped_sms", kind: "switch" },
        { key: "order_shipped_email", kind: "switch" },
        { key: "order_cancelled_sms", kind: "switch" },
        { key: "order_cancelled_email", kind: "switch" },
        { key: "order_refunded_sms", kind: "switch" },
        { key: "order_refunded_email", kind: "switch" },
        { key: "owner_new_order_email", kind: "switch" },
        { key: "sms_template_otp", kind: "text" },
    ],
};

const URL_RE = /^https?:\/\/[^\s/$.?#][^\s]*$/i;
/** URL fields may be emptied: the API then derives a per-tenant default (see the field help). */
const URL_OR_EMPTY_RE = new RegExp(`^$|${URL_RE.source}`, "i");
const PHONE_RE = /^(\+?[0-9]{3,31})?$/;
const TEMPLATE_RE = /^[A-Za-z0-9_.-]*$/;

type FormValues = Record<string, string | number | boolean>;

function inputModeFor(kind: FieldKind): "tel" | "url" | "text" {
    if (kind === "phone") return "tel";
    if (kind === "url") return "url";
    return "text";
}

/**
 * Settings group screen for the registry-driven groups (products, tax, advanced, notifications): loads the group
 * from `GET /admin/settings/:group`, edits it with react-hook-form, and saves only the dirty keys
 * through the sticky save bar (the API no-ops unchanged ones).
 */
export function GenericSettingsView({ group }: { group: SettingsGroupKey }) {
    const { data, isPending, refetch } = useSettingsGroup(group);

    if (isPending) {
        return <Skeleton className="h-64 w-full rounded-xl" />;
    }
    if (data === undefined) return <QueryErrorState onRetry={() => void refetch()} />;
    return <SettingsGroupForm group={group} data={data} />;
}

function SettingsGroupForm({ group, data }: { group: SettingsGroupKey; data: AdminSettingsGroup }) {
    const t = useTranslations("Settings.groupForms");
    const tRoot = useTranslations("Settings");
    const update = useUpdateSettingsGroup(group);
    const fields = GROUP_FIELDS[group];

    const shape: Record<string, z.ZodType<string | number | boolean, string | number | boolean>> = {};
    for (const field of fields) {
        if (field.kind === "number") shape[field.key] = z.number().int().min(0, t("errors.min")).max(1_000_000);
        else if (field.kind === "switch") shape[field.key] = z.boolean();
        else if (field.kind === "url") shape[field.key] = z.string().trim().max(500).regex(URL_OR_EMPTY_RE, t("errors.url"));
        else if (field.kind === "text") shape[field.key] = z.string().trim().max(120).regex(TEMPLATE_RE, t("errors.template"));
        else shape[field.key] = z.string().trim().max(32).regex(PHONE_RE, t("errors.phone"));
    }
    const schema = z.object(shape);

    const defaults: FormValues = {};
    for (const field of fields) defaults[field.key] = data.values[field.key] as string | number | boolean;

    const { control, register, handleSubmit, reset, formState } = useForm<FormValues>({
        resolver: zodResolver(schema),
        defaultValues: defaults,
    });

    const onSubmit = handleSubmit((values) => {
        const changed: Record<string, unknown> = {};
        for (const field of fields) {
            if (formState.dirtyFields[field.key]) changed[field.key] = values[field.key];
        }
        if (Object.keys(changed).length === 0) return;
        update.mutate(changed as AdminSettingsGroupValues, {
            onSuccess: () => {
                reset(values);
                toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
            },
            onError: (error) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } }),
        });
    });

    return (
        <form onSubmit={onSubmit} className="flex flex-col gap-6">
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-base">{t(`${group}.title`)}</CardTitle>
                    <CardDescription>{t(`${group}.subtitle`)}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-6 pt-2">
                    {fields.map((field) => {
                        const id = `${group}-${field.key}`;
                        const isToggle = field.kind === "switch";
                        const error = formState.errors[field.key]?.message;
                        /** Toggles stack help under their label; other fields put it under the input, as branding and profile do. */
                        const help = <p className="text-muted-foreground text-xs">{t(`fields.${field.key}.help`)}</p>;
                        return (
                            <div
                                key={field.key}
                                className={cn("flex flex-col gap-1.5", isToggle && "flex-row items-center justify-between gap-3")}
                            >
                                <div className={cn("flex flex-col gap-0.5", isToggle && "flex-1")}>
                                    <Label htmlFor={id} className="text-sm">
                                        {t(`fields.${field.key}.label`)}
                                    </Label>
                                    {isToggle ? help : null}
                                </div>
                                <div className={cn(isToggle ? "shrink-0" : "w-full max-w-md")}>
                                    {field.kind === "switch" ? (
                                        <Controller
                                            control={control}
                                            name={field.key}
                                            render={({ field: f }) => (
                                                <Switch id={id} checked={Boolean(f.value)} onCheckedChange={f.onChange} />
                                            )}
                                        />
                                    ) : field.kind === "number" ? (
                                        <Controller
                                            control={control}
                                            name={field.key}
                                            render={({ field: f }) => (
                                                <NumberField
                                                    id={id}
                                                    value={Number(f.value)}
                                                    onValueChange={(next) => f.onChange(next ?? 0)}
                                                    min={0}
                                                    className="max-w-40"
                                                    aria-invalid={error !== undefined}
                                                />
                                            )}
                                        />
                                    ) : (
                                        <Input
                                            id={id}
                                            dir="ltr"
                                            inputMode={inputModeFor(field.kind)}
                                            aria-invalid={error !== undefined}
                                            {...register(field.key)}
                                        />
                                    )}
                                    {error ? <p className="mt-1.5 text-destructive text-xs">{error}</p> : null}
                                    {!isToggle && !error ? <div className="mt-1.5">{help}</div> : null}
                                </div>
                            </div>
                        );
                    })}
                </CardContent>
            </Card>

            <StickyActionBar open={formState.isDirty}>
                <div className="flex items-center gap-4">
                    <span className={cn("text-sm", update.isError ? "text-destructive" : "font-medium text-foreground")}>
                        {update.isError ? t("saveError") : t("unsaved")}
                    </span>
                    <Button type="button" variant="ghost" onClick={() => reset()} disabled={update.isPending}>
                        {t("discard")}
                    </Button>
                    <Button type="submit" disabled={!formState.isDirty || update.isPending} className="gap-2">
                        {update.isPending ? <Spinner className="size-4" /> : null}
                        {tRoot("save")}
                    </Button>
                </div>
            </StickyActionBar>
        </form>
    );
}
