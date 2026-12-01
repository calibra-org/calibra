"use client";

import { useDirection } from "@base-ui/react/direction-provider";
import { cn } from "@calibra/shared";
import {
    type CalendarSystem,
    type DayBounds,
    formatDay,
    isDayOutOfBounds,
    isGridKey,
    localizeDigits,
    monthGrid,
    monthOf,
    monthTitle,
    moveFocus,
    shiftDayByMonths,
    weekdayHeaders,
} from "@calibra/shared/date-time";
import { type KeyboardEvent, useEffect, useRef } from "react";

import { IconButton } from "../button";
import { ChevronEnd, ChevronStart } from "../icons";

export interface CalendarMonthProps {
    calendar: CalendarSystem;
    locale: string;
    /** The chosen day (ISO), or `null`. */
    selected: string | null;
    /** The day that holds keyboard focus; its month is the month shown. */
    focused: string;
    onFocusedChange: (ymd: string) => void;
    onSelect: (ymd: string) => void;
    /** Today in the shop's zone (ringed). */
    today: string;
    bounds?: DayBounds;
    /** Move DOM focus to the focused day on mount (the dialog's initial focus). */
    autoFocus?: boolean;
    labels: { previousMonth: string; nextMonth: string };
}

/**
 * One month of days as an ARIA grid: the calendar's own week start (Saturday for Jalali), roving
 * focus with the arrows / Home / End / PageUp / PageDown (Shift = a year), Enter or a click picks.
 * Days outside `bounds` stay reachable by keyboard but cannot be picked. Built on the headless
 * `@calibra/shared/date-time` grid, token-only styling.
 */
export function CalendarMonth({
    calendar,
    locale,
    selected,
    focused,
    onFocusedChange,
    onSelect,
    today,
    bounds,
    autoFocus = false,
    labels,
}: CalendarMonthProps) {
    const dir = useDirection();
    const gridRef = useRef<HTMLDivElement>(null);
    const moved = useRef(autoFocus);
    const view = monthOf(focused, calendar);
    const rows = monthGrid(view, calendar);
    const title = monthTitle(view, calendar, locale);

    useEffect(() => {
        if (!moved.current) return;
        moved.current = false;
        gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${focused}"]`)?.focus();
    }, [focused]);

    function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        if (!isGridKey(event.key)) return;
        event.preventDefault();
        moved.current = true;
        onFocusedChange(moveFocus(focused, event.key, { calendar, dir, shift: event.shiftKey, bounds }));
    }

    return (
        <div className="flex w-full flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
                <IconButton
                    variant="ghost"
                    size="sm"
                    aria-label={labels.previousMonth}
                    onClick={() => onFocusedChange(shiftDayByMonths(focused, -1, calendar))}
                >
                    <ChevronStart className="size-4" aria-hidden="true" />
                </IconButton>
                <span className="font-medium text-sm" aria-live="polite">
                    {title}
                </span>
                <IconButton
                    variant="ghost"
                    size="sm"
                    aria-label={labels.nextMonth}
                    onClick={() => onFocusedChange(shiftDayByMonths(focused, 1, calendar))}
                >
                    <ChevronEnd className="size-4" aria-hidden="true" />
                </IconButton>
            </div>
            <div ref={gridRef} role="grid" aria-label={title} className="flex w-full flex-col gap-0.5" onKeyDown={onKeyDown}>
                <div role="row" className="grid grid-cols-7">
                    {weekdayHeaders(calendar, locale).map((w) => (
                        <span
                            key={w.long}
                            role="columnheader"
                            aria-label={w.long}
                            className="pb-1 font-normal text-muted-foreground text-xs text-center"
                        >
                            {w.short}
                        </span>
                    ))}
                </div>
                {rows.map((row, r) => (
                    <div key={r} role="row" className="grid grid-cols-7">
                        {row.map((cell, c) => {
                            if (cell === null) return <span key={`pad-${r}-${c}`} aria-hidden="true" />;
                            const isSelected = cell.ymd === selected;
                            const outOfRange = isDayOutOfBounds(cell.ymd, bounds);
                            return (
                                <div key={cell.ymd} role="gridcell" aria-selected={isSelected} className="p-0.5 text-center">
                                    <button
                                        type="button"
                                        data-day={cell.ymd}
                                        tabIndex={cell.ymd === focused ? 0 : -1}
                                        aria-label={formatDay(cell.ymd, locale, { calendar, weekday: true })}
                                        aria-current={cell.ymd === today ? "date" : undefined}
                                        aria-disabled={outOfRange || undefined}
                                        onClick={() => {
                                            onFocusedChange(cell.ymd);
                                            if (!outOfRange) onSelect(cell.ymd);
                                        }}
                                        className={cn(
                                            "mx-auto grid size-9 place-items-center rounded-md text-sm tabular-nums outline-none transition-colors",
                                            "focus-visible:ring-[3px] focus-visible:ring-ring/50",
                                            isSelected
                                                ? "bg-primary font-medium text-primary-foreground"
                                                : "text-foreground hover:bg-accent hover:text-accent-foreground",
                                            !isSelected && cell.ymd === today && "ring-1 ring-primary/50 ring-inset",
                                            outOfRange && "cursor-not-allowed opacity-35 hover:bg-transparent",
                                        )}
                                    >
                                        {localizeDigits(cell.day, locale)}
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                ))}
            </div>
        </div>
    );
}
CalendarMonth.displayName = "CalendarMonth";
