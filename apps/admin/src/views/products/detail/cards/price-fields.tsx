"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Field, FieldGrid, fieldDescribedBy } from "#/components/record/field";
import { Button } from "#/components/ui/button";
import { MoneyInput } from "#/components/ui/money-input";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { CalendarDays } from "#/icons";
import { formatDate } from "#/lib/format";
import { cn } from "#/lib/utils";
import { couponDateToIso, isoToCouponDate, tehranToday } from "#/views/coupons/detail/coupon-dates";
import { IsoDateField } from "#/views/coupons/shared/iso-date-field";

import { saleSchedule } from "../product-facts";

/** The four money fields a price block edits. */
export interface PriceValue {
    regularPriceMinor: number | null;
    salePriceMinor: number | null;
    saleStartsAt: string | null;
    saleEndsAt: string | null;
}

/** `YYYY-MM-DD` plus `days`. */
function addDays(day: string, days: number): string {
    const [y, m, d] = day.split("-").map(Number);
    const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days));
    return date.toISOString().slice(0, 10);
}

/** A day picked in the schedule → the stored instant; an unchanged day keeps the saved instant as is. */
function dayToInstant(current: string | null, day: string, edge: "start" | "end"): string | null {
    if (isoToCouponDate(current) === day) return current;
    return couponDateToIso(day, edge);
}

const PRESETS = [
    { id: "today", days: 0 },
    { id: "week", days: 6 },
    { id: "twoWeeks", days: 13 },
    { id: "month", days: 29 },
] as const;

/**
 * Price, sale price and the sale's schedule (`docs/detail-pages.md` §2.2 item 4). The schedule reads
 * as a sentence under the sale price («از ۱ آذر تا ۱۰ آذر», «تا ۱۰ آذر», «پایان یافته ۱۰ آذر» in
 * danger with «حذف حراج»); «زمان‌بندی» opens a popover with the start and end days and the presets.
 * Days are shop days in Asia/Tehran: a start is the first instant of its day, an end the last.
 */
export function PriceFields({
    idPrefix,
    value,
    onChange,
    errors = {},
}: {
    idPrefix: string;
    value: PriceValue;
    onChange: (next: PriceValue) => void;
    errors?: { regularPriceMinor?: string; salePriceMinor?: string };
}) {
    const t = useTranslations("Products.record.pricing");
    const set = (patch: Partial<PriceValue>) => onChange({ ...value, ...patch });
    const regularId = `${idPrefix}-regular`;
    const saleId = `${idPrefix}-sale`;
    return (
        <FieldGrid>
            <Field
                label={t("regularPrice")}
                htmlFor={regularId}
                error={errors.regularPriceMinor}
                name={idPrefix === "product" ? "regularPriceMinor" : undefined}
            >
                <MoneyInput
                    id={regularId}
                    valueMinor={value.regularPriceMinor}
                    onChangeMinor={(next) => set({ regularPriceMinor: next })}
                    nullable
                    min={0}
                    aria-invalid={errors.regularPriceMinor !== undefined}
                    aria-describedby={fieldDescribedBy(regularId, { error: errors.regularPriceMinor })}
                />
            </Field>
            <Field
                label={t("salePrice")}
                htmlFor={saleId}
                error={errors.salePriceMinor}
                name={idPrefix === "product" ? "salePriceMinor" : undefined}
                hint={
                    value.salePriceMinor === null ? undefined : (
                        <ScheduleLine value={value} onChange={onChange} idPrefix={idPrefix} />
                    )
                }
            >
                <MoneyInput
                    id={saleId}
                    valueMinor={value.salePriceMinor}
                    onChangeMinor={(next) => set({ salePriceMinor: next })}
                    nullable
                    min={0}
                    aria-invalid={errors.salePriceMinor !== undefined}
                    aria-describedby={fieldDescribedBy(saleId, {
                        error: errors.salePriceMinor,
                        hint: value.salePriceMinor === null ? undefined : "schedule",
                    })}
                />
            </Field>
        </FieldGrid>
    );
}

/** The schedule sentence plus the «زمان‌بندی» popover (and «حذف حراج» once the sale has ended). */
function ScheduleLine({
    value,
    onChange,
    idPrefix,
}: {
    value: PriceValue;
    onChange: (next: PriceValue) => void;
    idPrefix: string;
}) {
    const t = useTranslations("Products.record.pricing");
    const locale = useLocale() as Locale;
    const [open, setOpen] = useState(false);
    const schedule = saleSchedule(value.salePriceMinor, value.saleStartsAt, value.saleEndsAt);
    if (schedule.kind === "none") return null;
    const day = (iso: string) => formatDate(iso, locale, { day: "numeric", month: "long" });
    const sentence = (() => {
        switch (schedule.kind) {
            case "always":
                return t("sentence.always");
            case "between":
                return t("sentence.between", { from: day(schedule.from), to: day(schedule.to) });
            case "from":
                return t("sentence.from", { from: day(schedule.from) });
            case "until":
                return t("sentence.until", { to: day(schedule.to) });
            case "ended":
                return t("sentence.ended", { to: day(schedule.to) });
        }
    })();
    const ended = schedule.kind === "ended";
    const startDay = isoToCouponDate(value.saleStartsAt);
    const endDay = isoToCouponDate(value.saleEndsAt);
    const applyPreset = (days: number) => {
        const today = tehranToday();
        onChange({
            ...value,
            saleStartsAt: dayToInstant(value.saleStartsAt, today, "start"),
            saleEndsAt: dayToInstant(value.saleEndsAt, addDays(today, days), "end"),
        });
    };
    return (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn(ended && "text-danger")}>{sentence}</span>
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger
                    render={(props) => (
                        <Button {...props} type="button" variant="link" size="sm" className="h-auto p-0 text-meta">
                            <CalendarDays className="size-3.5" aria-hidden="true" />
                            {t("schedule")}
                        </Button>
                    )}
                />
                <PopoverContent align="start" className="flex w-80 flex-col gap-3 p-3">
                    <p className="font-semibold text-foreground text-ui">{t("scheduleTitle")}</p>
                    <FieldGrid>
                        <Field label={t("scheduleStart")} htmlFor={`${idPrefix}-sale-start`}>
                            <IsoDateField
                                id={`${idPrefix}-sale-start`}
                                value={startDay}
                                max={endDay === "" ? undefined : endDay}
                                onChange={(next) =>
                                    onChange({ ...value, saleStartsAt: dayToInstant(value.saleStartsAt, next, "start") })
                                }
                            />
                        </Field>
                        <Field label={t("scheduleEnd")} htmlFor={`${idPrefix}-sale-end`} hint={t("scheduleEndHint")}>
                            <IsoDateField
                                id={`${idPrefix}-sale-end`}
                                value={endDay}
                                min={startDay === "" ? undefined : startDay}
                                onChange={(next) =>
                                    onChange({ ...value, saleEndsAt: dayToInstant(value.saleEndsAt, next, "end") })
                                }
                            />
                        </Field>
                    </FieldGrid>
                    <div className="grid grid-cols-2 gap-1.5">
                        {PRESETS.map((preset) => (
                            <Button
                                key={preset.id}
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => applyPreset(preset.days)}
                            >
                                {t(`presets.${preset.id}`)}
                            </Button>
                        ))}
                    </div>
                    <div className="flex items-center justify-between gap-2 border-border-subtle border-t pt-2">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => onChange({ ...value, saleStartsAt: null, saleEndsAt: null })}
                        >
                            {t("scheduleClear")}
                        </Button>
                        <Button type="button" size="sm" onClick={() => setOpen(false)}>
                            {t("scheduleDone")}
                        </Button>
                    </div>
                </PopoverContent>
            </Popover>
            {ended && (
                <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-danger text-meta"
                    onClick={() => onChange({ ...value, salePriceMinor: null, saleStartsAt: null, saleEndsAt: null })}
                >
                    {t("removeSale")}
                </Button>
            )}
        </span>
    );
}
