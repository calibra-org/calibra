"use client";

import { useTranslations } from "next-intl";

import { Input } from "#/components/ui/input";
import { IsoDateField } from "#/views/coupons/shared/iso-date-field";

import type { ScheduleValue } from "./schedule";

/**
 * A schedule bound: the shared calendar picker (Jalali under `fa`, on the panel-kit date field) for
 * the day plus a native `time` input for the hour — the admin's date-time pattern; panel-kit has no
 * time primitive, so the time input stays a plain `Input`.
 */
export function ScheduleField({
    id,
    label,
    value,
    invalid = false,
    onChange,
}: {
    id: string;
    label: string;
    value: ScheduleValue;
    invalid?: boolean;
    onChange: (next: ScheduleValue) => void;
}) {
    const t = useTranslations("Marketing.schedule");
    return (
        <div className="grid grid-cols-[1fr_auto] items-end gap-2">
            <IsoDateField
                label={label}
                value={value.date}
                placeholder={t("pickDay")}
                aria-invalid={invalid || undefined}
                onChange={(date) => onChange({ date, time: date === "" ? "" : value.time || "00:00" })}
            />
            <Input
                id={id}
                type="time"
                dir="ltr"
                aria-label={t("time", { label })}
                className="w-28"
                value={value.time}
                disabled={value.date === ""}
                onChange={(event) => onChange({ ...value, time: event.target.value })}
            />
        </div>
    );
}
