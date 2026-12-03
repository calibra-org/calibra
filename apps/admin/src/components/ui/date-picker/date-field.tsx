"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { CalendarDays } from "#/icons";
import { cn } from "#/lib/utils";

import { getDateLib, valueStringToDate } from "./date-lib";
import { formatValueOnly } from "./format";
import { LazyDatePickerDialog, warmDatePicker } from "./lazy-dialog";
import type { DatePreference, SmartAccept } from "./smart/parse-smart";
import type { Calendar, DateFilterValue, Granularity, Operator } from "./types";

/** `ACCEPT_SINGLE`, spelled out so the field does not pull the parser into the page's first load. */
const SINGLE_DAY: SmartAccept = { range: false, open: false, periods: false };

/**
 * The field stores one day, so the picker offers only the day grid: a month or year cell would
 * hand back a `YYYY-MM` / `YYYY` string the field cannot hold.
 */
const DAY_ONLY: Granularity[] = ["day"];

/** One operator, so no operator chips: the field stores a bare day, never a «before» / «between». */
const POINT_ONLY: Operator[] = ["before"];

/** A calendar-native day bound as a local-midnight `Date` for the parser. */
export function boundDate(value: string | null, calendar: Calendar): Date | null {
    if (value === null || value === "") return null;
    return valueStringToDate(value, "day", getDateLib(calendar));
}

interface DateFieldProps {
    /** The trigger button's id, for an outside `<label htmlFor>`. */
    id?: string;
    label?: string;
    /** Single calendar-native day string (YYYY-MM-DD). The field is operator-less by design. */
    value: string | null;
    onChange: (next: string | null) => void;
    locale: "fa" | "en";
    calendar?: Calendar;
    placeholder?: string;
    disabled?: boolean;
    /** Which way a typed date with no year leans: `"past"` (default) for filters, `"future"` for schedules. */
    prefer?: DatePreference;
    /** Inclusive bounds as calendar-native `YYYY-MM-DD`; typed dates outside them are explained, not applied. */
    min?: string | null;
    max?: string | null;
    /** Inline form caption rendered under the input. */
    description?: string;
    /** Marks the trigger invalid for assistive tech (pair with `aria-describedby` pointing at the error). */
    "aria-invalid"?: boolean;
    /** Id of an external element (e.g. a field error) that describes the trigger. */
    "aria-describedby"?: string;
}

/**
 * Form-mode wrapper that exposes a single-date picker as a form field. Per DESIGN_SYSTEM.md §3.8
 * (Calendar-in-Dialog only) the Calendar opens inside a Dialog — the trigger is a plain button
 * owned by this component rather than Base UI's Popover trigger.
 *
 * The underlying picker still supports the full operator grammar; this field collapses every
 * commit to `before <date>` and stores the bare day string.
 */
export function DateField({
    id,
    label,
    value,
    onChange,
    locale,
    calendar = locale === "fa" ? "jalali" : "gregorian",
    placeholder,
    disabled = false,
    prefer,
    min = null,
    max = null,
    description,
    "aria-invalid": ariaInvalid,
    "aria-describedby": ariaDescribedBy,
}: DateFieldProps) {
    const t = useTranslations("DatePicker");
    const [open, setOpen] = useState(false);
    /** The dialog mounts on the first open and stays mounted, so it can animate out. */
    const [mounted, setMounted] = useState(false);
    const labelId = useId();
    const valueId = useId();

    const wrapped: DateFilterValue | null = value === null ? null : { operator: "before", granularity: "day", calendar, value };

    return (
        <div className="space-y-1">
            {label !== undefined && (
                <span id={labelId} className="block font-medium text-foreground text-sm">
                    {label}
                </span>
            )}
            <button
                id={id}
                type="button"
                disabled={disabled}
                aria-labelledby={label !== undefined ? `${labelId} ${valueId}` : undefined}
                data-invalid={ariaInvalid === true ? "" : undefined}
                aria-describedby={ariaDescribedBy}
                onClick={() => {
                    setMounted(true);
                    setOpen(true);
                }}
                onPointerEnter={warmDatePicker}
                onFocus={warmDatePicker}
                className={cn(
                    "flex h-9 w-full items-center gap-2 rounded-md border border-input bg-field px-3 text-start text-sm outline-none transition-colors",
                    "hover:border-input-hover focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring",
                    "data-[invalid]:border-danger data-[invalid]:focus-visible:ring-danger/20",
                    "disabled:pointer-events-none disabled:opacity-50",
                )}
            >
                <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
                <span id={valueId} className={cn(value === null && "text-faint")}>
                    {value === null
                        ? (placeholder ?? t("pickADate"))
                        : wrapped !== null
                          ? formatValueOnly(wrapped, { locale })
                          : ""}
                </span>
            </button>
            {mounted && (
                <LazyDatePickerDialog
                    open={open}
                    onOpenChange={setOpen}
                    value={wrapped}
                    onChange={(next) => {
                        if (next === null) {
                            onChange(null);
                            return;
                        }
                        if (next.operator === "within") return;
                        onChange(typeof next.value === "string" ? next.value : null);
                    }}
                    locale={locale}
                    calendar={calendar}
                    allowedGranularities={DAY_ONLY}
                    allowedOperators={POINT_ONLY}
                    defaultGranularity="day"
                    accept={SINGLE_DAY}
                    prefer={prefer}
                    min={boundDate(min, calendar)}
                    max={boundDate(max, calendar)}
                    fieldLabel={label}
                />
            )}
            {description !== undefined && <p className="text-muted-foreground text-xs">{description}</p>}
        </div>
    );
}
