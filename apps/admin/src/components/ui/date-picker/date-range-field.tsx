"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { CalendarRange } from "#/icons";
import { cn } from "#/lib/utils";

import { boundDate } from "./date-field";
import { formatValueOnly } from "./format";
import { LazyDatePickerDialog, warmDatePicker } from "./lazy-dialog";
import type { DatePreference } from "./smart/parse-smart";
import type { Calendar, DateFilterValue } from "./types";

interface DateRangeFieldProps {
    label?: string;
    value: { start: string; end: string } | null;
    onChange: (next: { start: string; end: string } | null) => void;
    locale: "fa" | "en";
    calendar?: Calendar;
    placeholder?: string;
    disabled?: boolean;
    description?: string;
    /** Which way a typed date with no year leans: `"past"` (default) for filters, `"future"` for schedules. */
    prefer?: DatePreference;
    /** Inclusive bounds as calendar-native `YYYY-MM-DD`. */
    min?: string | null;
    max?: string | null;
}

/**
 * Form-mode wrapper for picking a closed `[start, end]` day range. Mirrors {@link DateField} —
 * Calendar opens inside a Dialog per DESIGN_SYSTEM.md §3.8. Locks the operator to `within` so
 * the chips can't drift mid-form.
 */
export function DateRangeField({
    label,
    value,
    onChange,
    locale,
    calendar = locale === "fa" ? "jalali" : "gregorian",
    placeholder,
    disabled = false,
    description,
    prefer,
    min = null,
    max = null,
}: DateRangeFieldProps) {
    const t = useTranslations("DatePicker");
    const [open, setOpen] = useState(false);
    /** The dialog mounts on the first open and stays mounted, so it can animate out. */
    const [mounted, setMounted] = useState(false);

    const wrapped: DateFilterValue | null =
        value === null ? null : { operator: "within", granularity: "day", calendar, start: value.start, end: value.end };

    return (
        <div className="space-y-1">
            {label !== undefined && <span className="block font-medium text-foreground text-sm">{label}</span>}
            <button
                type="button"
                disabled={disabled}
                onClick={() => {
                    setMounted(true);
                    setOpen(true);
                }}
                onPointerEnter={warmDatePicker}
                onFocus={warmDatePicker}
                className={cn(
                    "flex h-9 w-full items-center gap-2 rounded-md border border-input bg-field px-3 text-start text-sm outline-none transition-colors",
                    "hover:border-input-hover focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring",
                    "disabled:pointer-events-none disabled:opacity-50",
                )}
            >
                <CalendarRange className="size-4 text-muted-foreground" aria-hidden="true" />
                <span className={cn(value === null && "text-faint")}>
                    {value === null
                        ? (placeholder ?? t("pickARange"))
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
                        if (next.operator !== "within") return;
                        onChange({ start: next.start, end: next.end });
                    }}
                    locale={locale}
                    calendar={calendar}
                    allowedGranularities={["day"]}
                    allowedOperators={["within"]}
                    defaultOperator="within"
                    defaultGranularity="day"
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
