"use client";

import { TimePicker } from "@raayti/panel-kit/date-picker";
import { useTranslations } from "next-intl";

import { IsoDateField } from "#/views/coupons/shared/iso-date-field";

import type { ScheduleValue } from "./schedule";

/**
 * A schedule bound: the shared calendar picker (Jalali under `fa`) for the day plus panel-kit's
 * dialog `TimePicker` (24h, Persian digits) for the hour. Both read the shop's zone (Tehran), see
 * `schedule.ts`.
 */
export function ScheduleField({
    id,
    dateId,
    label,
    value,
    invalid = false,
    labelHidden = false,
    min,
    max,
    defaultTime,
    onChange,
}: {
    id: string;
    /** The day picker's trigger id (so a callout can focus it). */
    dateId?: string;
    label: string;
    value: ScheduleValue;
    invalid?: boolean;
    /** The day picker shows no label of its own (the host names it with a `<label htmlFor={dateId}>`). */
    labelHidden?: boolean;
    /** Inclusive Gregorian `YYYY-MM-DD` bounds for the day (a publish time cannot be in the past). */
    min?: string;
    max?: string;
    /** The time a newly picked day starts with while none is set (`00:00` when left out). */
    defaultTime?: (date: string) => string;
    onChange: (next: ScheduleValue) => void;
}) {
    const t = useTranslations("Marketing.schedule");
    return (
        <div className="grid grid-cols-[1fr_auto] items-end gap-2">
            <IsoDateField
                id={dateId}
                label={labelHidden ? undefined : label}
                value={value.date}
                placeholder={t("pickDay")}
                min={min}
                max={max}
                aria-invalid={invalid || undefined}
                onChange={(date) => {
                    if (date === "") return onChange({ date, time: "" });
                    onChange({ date, time: value.time || (defaultTime?.(date) ?? "00:00") });
                }}
            />
            <TimePicker
                id={id}
                label={t("time", { label })}
                className="w-32"
                value={value.time || null}
                clearable={false}
                disabled={value.date === ""}
                onChange={(time) => onChange({ ...value, time: time ?? "" })}
            />
        </div>
    );
}
