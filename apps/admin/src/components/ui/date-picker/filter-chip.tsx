"use client";

import { CalendarDays, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { cn } from "#/lib/utils";

import { formatOperator, formatValueOnly } from "./format";
import { LazyDatePickerDialog, warmDatePicker } from "./lazy-dialog";
import { OperatorMenu } from "./operator-menu";
import type { DateFilterValue, Granularity, Operator } from "./types";
import type { UseDateFilterOptions } from "./use-date-filter";

interface DateFilterChipProps {
    fieldLabel: string;
    value: DateFilterValue | null;
    onChange: (next: DateFilterValue | null) => void;
    locale: "fa" | "en";
    calendar?: UseDateFilterOptions["calendar"];
    allowedOperators?: Operator[];
    allowedGranularities?: Granularity[];
    /** Label rendered when no value is set (matches Linear's "+ Due date" affordance). */
    addLabel?: string;
    /** Which way a typed date with no year leans; list filters look back (the default). */
    prefer?: UseDateFilterOptions["prefer"];
}

/**
 * Three-segment filter chip — `[field-label | operator | value] ✕`. Each segment is its own
 * click target: operator opens the {@link OperatorMenu} popover (no calendar reopen), value opens
 * the date picker dialog pre-populated, the field-label is a passive surface, and × clears the
 * filter outright.
 *
 * When no value is set, the chip collapses into a single "+ <fieldLabel>" affordance.
 */
export function DateFilterChip({
    fieldLabel,
    value,
    onChange,
    locale,
    calendar,
    allowedOperators,
    allowedGranularities,
    addLabel,
    prefer,
}: DateFilterChipProps) {
    const t = useTranslations("DatePicker");
    const [open, setOpen] = useState(false);
    /** The dialog mounts on the first open and stays mounted, so it can animate out. */
    const [mounted, setMounted] = useState(false);
    const show = () => {
        setMounted(true);
        setOpen(true);
    };

    const dialog = mounted ? (
        <LazyDatePickerDialog
            open={open}
            onOpenChange={setOpen}
            value={value}
            onChange={onChange}
            locale={locale}
            calendar={calendar}
            allowedOperators={allowedOperators}
            allowedGranularities={allowedGranularities}
            prefer={prefer}
            fieldLabel={fieldLabel}
        />
    ) : null;

    if (value === null) {
        return (
            <>
                <button
                    type="button"
                    onClick={show}
                    onPointerEnter={warmDatePicker}
                    onFocus={warmDatePicker}
                    className={cn(
                        "inline-flex h-7 items-center gap-2 rounded-md border border-input border-dashed bg-field px-2.5 text-ui outline-none transition-colors",
                        "hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring",
                    )}
                >
                    <CalendarDays className="size-3.5" aria-hidden="true" />
                    <span>{addLabel ?? fieldLabel}</span>
                </button>
                {dialog}
            </>
        );
    }

    return (
        <>
            <div
                className={cn(
                    "inline-flex h-7 items-center divide-x divide-border rounded-md border border-input bg-field text-ui",
                    "rtl:divide-x-reverse",
                )}
            >
                <span className="inline-flex h-7 items-center gap-2 px-2.5 text-muted-foreground">
                    <CalendarDays className="size-3.5" aria-hidden="true" />
                    {fieldLabel}
                </span>
                <OperatorMenu
                    value={value}
                    onChange={onChange}
                    allowed={allowedOperators}
                    renderTrigger={(triggerProps) => (
                        <button
                            type="button"
                            aria-label={t("changeOperator")}
                            {...triggerProps}
                            className="h-7 px-2.5 text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {formatOperator(value.operator, locale)}
                        </button>
                    )}
                />
                <button
                    type="button"
                    onClick={show}
                    onPointerEnter={warmDatePicker}
                    onFocus={warmDatePicker}
                    className="h-7 px-2.5 font-medium text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {formatValueOnly(value, { locale })}
                </button>
                <button
                    type="button"
                    onClick={() => onChange(null)}
                    aria-label={t("clear")}
                    className="grid size-7 place-items-center text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <X className="size-3.5" aria-hidden="true" />
                </button>
            </div>
            {dialog}
        </>
    );
}
