"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { type Control, Controller, type UseFormReset, useForm, useFormState, useWatch } from "react-hook-form";

import { QueryErrorState } from "#/components/shared/query-error-state";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { Skeleton } from "#/components/ui/skeleton";
import { StickyActionBar } from "#/components/ui/sticky-action-bar";
import { toast } from "#/components/ui/toast";
import { formatWithPattern } from "#/lib/format";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type AdminDateTimeSettings, useDateTimeSettings, useUpdateDateTimeSettings } from "#/lib/queries/datetime-settings";
import { cn } from "#/lib/utils";

import { DATE_FORMAT_RE, type DateTimeForm, datetimeFormSchema, TIME_FORMAT_RE, toForm, toUpdate } from "./schema";

/** Fixed reference instant for previews — May 21 2026, 12:33 (Jalali 10 Khordad 1405). Deterministic. */
const PREVIEW_DATE = new Date(2026, 4, 21, 12, 33, 0);

/** date-fns format-token reference (the docs the patterns follow). */
const DOCS_URL = "https://date-fns.org/docs/format";

const CUSTOM = "__custom__";

/** Tokens surfaced in each scenario's cheat-sheet — only the ones valid for that field. */
const DATE_TOKENS = ["yyyy", "MMMM", "MM", "dd", "d"] as const;
const TIME_TOKENS = ["HH", "h", "mm", "ss", "a"] as const;

type Preset = AdminDateTimeSettings["presets"]["date"][number];
type Kind = "date" | "time";

export function DateTimeSettings() {
    const { data, isPending, refetch } = useDateTimeSettings();
    if (isPending) {
        return (
            <div className="flex flex-col gap-6">
                <Skeleton className="h-80 w-full rounded-xl" />
                <Skeleton className="h-72 w-full rounded-xl" />
            </div>
        );
    }
    if (data === undefined) return <QueryErrorState onRetry={() => void refetch()} />;
    return <DateTimeSettingsForm data={data} />;
}

function DateTimeSettingsForm({ data }: { data: AdminDateTimeSettings }) {
    const t = useTranslations("Settings.datetime");
    const update = useUpdateDateTimeSettings();

    const form = useForm<DateTimeForm>({ resolver: zodResolver(datetimeFormSchema), defaultValues: toForm(data) });
    const { control, handleSubmit, reset } = form;

    const onSubmit = handleSubmit((vals) => {
        update.mutate(toUpdate(vals), {
            onSuccess: () => reset(vals),
            onError: (error) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } }),
        });
    });

    return (
        <form onSubmit={onSubmit} className="flex flex-col gap-6">
            <Controller
                control={control}
                name="dateFormat"
                render={({ field }) => (
                    <FormatSection
                        kind="date"
                        title={t("dateTitle")}
                        subtitle={t("dateSubtitle")}
                        presets={data.presets.date}
                        value={field.value}
                        onChange={field.onChange}
                        customInputLabel={t("customDate")}
                        errorText={t("invalidDateFormat")}
                    />
                )}
            />

            <Controller
                control={control}
                name="timeFormat"
                render={({ field }) => (
                    <FormatSection
                        kind="time"
                        title={t("timeTitle")}
                        subtitle={t("timeSubtitle")}
                        presets={data.presets.time}
                        value={field.value}
                        onChange={field.onChange}
                        customInputLabel={t("customTime")}
                        errorText={t("invalidTimeFormat")}
                    />
                )}
            />

            <DateTimeSaveBar control={control} reset={reset} isPending={update.isPending} isError={update.isError} />
        </form>
    );
}

/**
 * Save bar with its own `useFormState` / `useWatch` subscriptions, so typing a custom pattern
 * re-renders this bar and the edited section only — a render-time `watch()` in the form body
 * re-rendered both format cards on every key.
 */
function DateTimeSaveBar({
    control,
    reset,
    isPending,
    isError,
}: {
    control: Control<DateTimeForm>;
    reset: UseFormReset<DateTimeForm>;
    isPending: boolean;
    isError: boolean;
}) {
    const t = useTranslations("Settings.datetime");
    const tRoot = useTranslations("Settings");
    const { isDirty } = useFormState({ control });
    const [dateFormat, timeFormat] = useWatch({ control, name: ["dateFormat", "timeFormat"] });
    const formatsValid = DATE_FORMAT_RE.test(dateFormat) && TIME_FORMAT_RE.test(timeFormat);
    const canSave = isDirty && formatsValid && !isPending;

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

interface FormatSectionProps {
    kind: Kind;
    title: string;
    subtitle: string;
    presets: Preset[];
    value: string;
    onChange: (next: string) => void;
    customInputLabel: string;
    errorText: string;
}

/**
 * One format card: preset radio-cards (each showing its rendered example) + a custom-pattern field
 * that only accepts tokens valid for this scenario (date tokens for the date card, time tokens for
 * the time card). Shows an inline error + a scenario-scoped token cheat-sheet while editing custom.
 */
function FormatSection({ kind, title, subtitle, presets, value, onChange, customInputLabel, errorText }: FormatSectionProps) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Settings.datetime");
    const tPreset = useTranslations("Settings.datetime.preset");

    const re = kind === "date" ? DATE_FORMAT_RE : TIME_FORMAT_RE;
    const tokens = kind === "date" ? DATE_TOKENS : TIME_TOKENS;

    const matchesPreset = presets.some((p) => p.pattern === value);
    const [customMode, setCustomMode] = useState(!matchesPreset);
    const isCustom = customMode || !matchesPreset;
    const selected = isCustom ? CUSTOM : value;
    const invalid = isCustom && !re.test(value);

    const handleRadio = (next: string) => {
        if (next === CUSTOM) {
            setCustomMode(true);
            return;
        }
        setCustomMode(false);
        onChange(next);
    };

    return (
        <Card>
            <CardHeader className="pb-2">
                <CardTitle className="text-base">{title}</CardTitle>
                <CardDescription>{subtitle}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-2">
                <RadioGroup value={selected} onValueChange={(v) => handleRadio(String(v))} aria-label={title} className="gap-2.5">
                    {presets.map((preset) => (
                        <RadioCard key={preset.pattern} value={preset.pattern}>
                            <span className="flex min-w-0 items-center gap-2.5">
                                <span className="text-sm">{tPreset(preset.label_key)}</span>
                                <code
                                    className="rounded bg-muted px-1.5 py-0.5 font-mono text-muted-foreground text-xs"
                                    dir="ltr"
                                >
                                    {preset.pattern}
                                </code>
                            </span>
                            <span
                                className={cn(
                                    "ms-auto shrink-0 text-muted-foreground text-sm",
                                    locale === "en" && "tabular-nums",
                                )}
                            >
                                {formatWithPattern(PREVIEW_DATE, preset.pattern, locale)}
                            </span>
                        </RadioCard>
                    ))}
                    <RadioCard value={CUSTOM}>
                        <span className="text-sm">{t("custom")}</span>
                    </RadioCard>
                </RadioGroup>

                {isCustom ? (
                    <div className="flex flex-col gap-2">
                        <Input
                            value={value}
                            onChange={(e) => onChange(e.target.value)}
                            dir="ltr"
                            className="max-w-72 font-mono"
                            aria-label={customInputLabel}
                            aria-invalid={invalid}
                            placeholder={kind === "date" ? "d MMMM yyyy" : "HH:mm"}
                        />
                        {invalid ? <p className="text-destructive text-xs">{errorText}</p> : null}
                        {/** Presets show their own sample on the card; only a typed pattern needs this feedback. */}
                        <div className="flex items-center gap-2 rounded-lg border border-dashed bg-muted/40 px-3.5 py-2.5">
                            <Label className="text-muted-foreground text-sm">{t("preview")}:</Label>
                            <span className="font-medium text-sm" dir="auto">
                                {!invalid && value.length > 0 ? formatWithPattern(PREVIEW_DATE, value, locale) : "—"}
                            </span>
                        </div>
                        <TokenLegend tokens={tokens} t={t} />
                    </div>
                ) : null}
            </CardContent>
        </Card>
    );
}

/** Scenario-scoped token cheat-sheet + docs link — beats WordPress's cryptic PHP letter table. */
function TokenLegend({ tokens, t }: { tokens: readonly string[]; t: (key: string) => string }) {
    return (
        <details className="rounded-lg border bg-muted/30 px-4 py-3 text-sm">
            <summary className="cursor-pointer font-medium text-xs">{t("tokensTitle")}</summary>
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 sm:grid-cols-3">
                {tokens.map((token) => (
                    <div key={token} className="flex items-center gap-2">
                        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs" dir="ltr">
                            {token}
                        </code>
                        <dd className="text-muted-foreground text-xs">{t(`tokens.${token}`)}</dd>
                    </div>
                ))}
            </dl>
            <a
                href={DOCS_URL}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-block text-link text-xs underline underline-offset-2"
            >
                {t("docsLink")}
            </a>
        </details>
    );
}
