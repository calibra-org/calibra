"use client";

import { DatePicker } from "@calibra/panel-kit/date-picker";

import { cn } from "#/lib/utils";

/**
 * A date field that speaks the operator's calendar: Jalali with Persian digits under `fa`, Gregorian
 * under `en`, opening panel-kit's dialog `DatePicker` (presets, keyboard grid) — never the browser's
 * Gregorian `mm/dd/yyyy`. The value stays a `YYYY-MM-DD` string (empty when unset), so it drops in
 * where a native date input was. "Today" is read in Tehran, the billing timezone.
 */
export function DateInput({
    value,
    onChange,
    id,
    min,
    max,
    placeholder,
    ariaLabel,
    clearable = true,
    className,
}: {
    value: string;
    onChange: (next: string) => void;
    id?: string;
    min?: string;
    max?: string;
    placeholder?: string;
    ariaLabel?: string;
    /** Show a clear (×) control while a date is set. */
    clearable?: boolean;
    className?: string;
}) {
    return (
        <DatePicker
            id={id}
            value={value || null}
            onChange={(next) => onChange(next ?? "")}
            min={min}
            max={max}
            placeholder={placeholder}
            label={ariaLabel}
            clearable={clearable}
            className={cn("w-40", className)}
        />
    );
}
