"use client";

import { useLocale } from "next-intl";

import { DateField, dateToValueString, getDateLib, toGregorianISO, valueStringToDate } from "#/components/ui/date-picker";
import { calendarForLocale } from "#/components/ui/date-picker/date-lib";

interface IsoDateFieldProps {
    /** The trigger's id, so an outside `<label htmlFor>` (the record `Field`) names it. */
    id?: string;
    label?: string;
    /** Gregorian `YYYY-MM-DD`, or `""` when unset — the shape the coupon API reads and writes. */
    value: string;
    onChange: (next: string) => void;
    placeholder?: string;
    description?: string;
    "aria-invalid"?: boolean;
    "aria-describedby"?: string;
}

/**
 * Coupon date input backed by the shared calendar picker: Jalali under `fa`, Gregorian under `en`,
 * while the form keeps storing a Gregorian ISO day so the API contract is unchanged. Replaces the
 * native `<input type="date">`, which always rendered the US Gregorian `mm/dd/yyyy` mask.
 */
export function IsoDateField({
    id,
    label,
    value,
    onChange,
    placeholder,
    description,
    "aria-invalid": ariaInvalid,
    "aria-describedby": ariaDescribedBy,
}: IsoDateFieldProps) {
    const locale = useLocale() === "fa" ? "fa" : "en";
    const calendar = calendarForLocale(locale);
    const lib = getDateLib(calendar);
    return (
        <DateField
            id={id}
            label={label}
            locale={locale}
            calendar={calendar}
            value={isoToNative(value, lib)}
            onChange={(next) => {
                if (next === null) return onChange("");
                const date = valueStringToDate(next, "day", lib);
                onChange(date === null ? "" : toGregorianISO(date));
            }}
            placeholder={placeholder}
            description={description}
            aria-invalid={ariaInvalid}
            aria-describedby={ariaDescribedBy}
        />
    );
}

function isoToNative(iso: string, lib: ReturnType<typeof getDateLib>): string | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    if (match === null) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(date.getTime()) ? null : dateToValueString(date, "day", lib);
}
