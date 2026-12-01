"use client";

import {
    type CalendarSystem,
    type DayBounds,
    formatDay,
    formatTime,
    formatTimeValue,
    isDayOutOfBounds,
    isGridKey,
    localizeDigits,
    minuteSteps,
    monthGrid,
    monthOf,
    monthTitle,
    moveFocus,
    parseTime,
    shiftDayByMonths,
    timeValueToParts,
    weekdayHeaders,
} from "@calibra/shared/date-time";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

import { cn, FOCUS_RING, IconButton, Input } from "../../ui";

/**
 * One month as an ARIA date grid on the shared headless logic: the calendar's own week start
 * (Saturday for Jalali), roving focus with arrows / Home / End / PageUp / PageDown (Shift = a year),
 * Enter or a tap picks. Days outside `bounds` stay reachable but cannot be picked.
 */
export function CalendarGrid({
    calendar,
    locale,
    dir,
    selected,
    focused,
    onFocusedChange,
    onSelect,
    today,
    bounds,
    labels,
}: {
    calendar: CalendarSystem;
    locale: string;
    dir: "ltr" | "rtl";
    selected: string | null;
    focused: string;
    onFocusedChange: (ymd: string) => void;
    onSelect: (ymd: string) => void;
    today: string;
    bounds?: DayBounds;
    labels: { previousMonth: string; nextMonth: string };
}) {
    const gridRef = useRef<HTMLDivElement>(null);
    const moved = useRef(true);
    const view = monthOf(focused, calendar);
    const title = monthTitle(view, calendar, locale);
    const Prev = dir === "rtl" ? ChevronRight : ChevronLeft;
    const Next = dir === "rtl" ? ChevronLeft : ChevronRight;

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
                    size="sm"
                    label={labels.previousMonth}
                    onClick={() => onFocusedChange(shiftDayByMonths(focused, -1, calendar))}
                >
                    <Prev aria-hidden="true" className="size-4" />
                </IconButton>
                <span className="text-body font-bold" aria-live="polite">
                    {title}
                </span>
                <IconButton
                    size="sm"
                    label={labels.nextMonth}
                    onClick={() => onFocusedChange(shiftDayByMonths(focused, 1, calendar))}
                >
                    <Next aria-hidden="true" className="size-4" />
                </IconButton>
            </div>
            <div ref={gridRef} role="grid" aria-label={title} className="flex w-full flex-col gap-0.5" onKeyDown={onKeyDown}>
                <div role="row" className="grid grid-cols-7">
                    {weekdayHeaders(calendar, locale).map((w) => (
                        <span
                            key={w.long}
                            role="columnheader"
                            aria-label={w.long}
                            className="pb-1 text-caption font-normal text-muted-foreground text-center"
                        >
                            {w.short}
                        </span>
                    ))}
                </div>
                {monthGrid(view, calendar).map((row, r) => (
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
                                            "mx-auto grid size-10 place-items-center rounded-control text-body tabular-nums transition-colors",
                                            FOCUS_RING,
                                            isSelected
                                                ? "bg-accent font-bold text-accent-foreground"
                                                : "text-foreground hover:bg-muted",
                                            !isSelected && cell.ymd === today && "ring-1 ring-accent-ink/50 ring-inset",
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

const CHIP = cn("grid h-9 place-items-center rounded-control text-body-sm tabular-nums transition-colors", FOCUS_RING);

/**
 * 24-hour time entry: a typed field that forgives how people type (`۱۴:۳۰`, `14.30`, `1430`, `9`)
 * plus hour and minute chip grids for touch. Persian digits under `fa`; the value is ASCII `HH:MM`.
 */
export function TimeEntry({
    value,
    onChange,
    locale,
    minuteStep = 5,
    labels,
}: {
    value: string | null;
    onChange: (next: string | null) => void;
    locale: string;
    minuteStep?: number;
    labels: { time: string; hour: string; minute: string; placeholder: string; invalid: string };
}) {
    const id = useId();
    const parts = timeValueToParts(value);
    const [draft, setDraft] = useState<string | null>(null);
    const shown = draft ?? (value ? formatTime(value, locale) : "");
    const invalid = draft !== null && draft.trim() !== "" && parseTime(draft) === null;

    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
                <label htmlFor={id} className="text-body-sm font-bold">
                    {labels.time}
                </label>
                <Input
                    id={id}
                    dir="ltr"
                    inputMode="numeric"
                    autoComplete="off"
                    enterKeyHint="done"
                    placeholder={labels.placeholder}
                    className="h-11 text-center tabular-nums"
                    value={shown}
                    invalid={invalid}
                    aria-describedby={invalid ? `${id}-error` : undefined}
                    onChange={(event) => {
                        setDraft(event.target.value);
                        const parsed = parseTime(event.target.value);
                        if (parsed !== null) onChange(formatTimeValue(parsed));
                        else if (event.target.value.trim() === "") onChange(null);
                    }}
                    onBlur={() => {
                        if (!invalid) setDraft(null);
                    }}
                />
                {invalid ? (
                    <p id={`${id}-error`} role="alert" className="text-body-sm text-danger-ink">
                        {labels.invalid}
                    </p>
                ) : null}
            </div>
            <div role="group" aria-label={labels.hour} className="grid grid-cols-6 gap-1" dir="ltr">
                {Array.from({ length: 24 }, (_, hour) => {
                    const active = parts?.hour === hour;
                    return (
                        <button
                            key={hour}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                                setDraft(null);
                                onChange(formatTimeValue({ hour, minute: parts?.minute ?? 0 }));
                            }}
                            className={cn(CHIP, active ? "bg-accent font-bold text-accent-foreground" : "hover:bg-muted")}
                        >
                            {localizeDigits(String(hour).padStart(2, "0"), locale)}
                        </button>
                    );
                })}
            </div>
            <div role="group" aria-label={labels.minute} className="grid grid-cols-6 gap-1" dir="ltr">
                {minuteSteps(minuteStep).map((minute) => {
                    const active = parts?.minute === minute;
                    return (
                        <button
                            key={minute}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                                setDraft(null);
                                onChange(formatTimeValue({ hour: parts?.hour ?? 0, minute }));
                            }}
                            className={cn(
                                CHIP,
                                active ? "bg-accent font-bold text-accent-foreground" : "text-muted-foreground hover:bg-muted",
                            )}
                        >
                            {localizeDigits(`:${String(minute).padStart(2, "0")}`, locale)}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
