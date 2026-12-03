"use client";

import { toPersianDigits } from "@raayti/shared/digits";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { type ChevronProps, DayPicker, type DayPickerProps, type Formatters } from "react-day-picker";

import { getDateLib, valueStringToDate } from "../date-lib";
import type { Calendar, Operator } from "../types";

import { DAY_GRID_CLASS_NAMES, DAY_GRID_MODIFIER_CLASS_NAMES, DAY_GRID_PREVIEW_CLASS_NAMES } from "./day-grid-classes";
import { createFrameScheduler, paintPreview } from "./day-preview";

/**
 * NOTE: We deliberately do NOT import `react-day-picker/style.css`. Its default styles paint
 * `.rdp-range_start .rdp-day_button { background-color: var(--accent) }`, which gives every
 * range day a solid inner circle and breaks the continuous-pill visual that
 * {@link DAY_GRID_CLASS_NAMES} produces. With the CSS off the only source of truth is our
 * Tailwind class config.
 */

/**
 * RDP chevron slot. Lives outside the parent so the lint rule against nested component
 * definitions stays happy and so React can stabilise the slot reference across renders.
 *
 * RDP v9 does **not** auto-flip its `orientation` prop when `dir="rtl"` — the previous button
 * always reports `orientation: "left"`, the next button `"right"`, regardless of direction. The
 * repo's convention for icons in RTL contexts is `className="rtl:rotate-180"` (see
 * `apps/admin/src/views/products/export/step-exporting.tsx`, `media-details-modal.tsx`, etc.).
 * That Tailwind modifier flips the icon under any `dir="rtl"` ancestor, so a previous button
 * visually-on-the-right in RTL ends up pointing right (toward "older" on a Persian timeline)
 * and a next button visually-on-the-left points left.
 */
function PickerChevron({ orientation }: ChevronProps) {
    return orientation === "left" ? (
        <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
    ) : (
        <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
    );
}

/**
 * RDP slot + class configs, hoisted so every render hands RDP the same references. Fresh objects
 * per render invalidated RDP's own memoised class/component lookups and re-rendered every cell.
 */
const DAY_PICKER_COMPONENTS = { Chevron: PickerChevron };
const DAY_PICKER_CLASS_NAMES = {
    ...DAY_GRID_CLASS_NAMES,
    day: [
        DAY_GRID_CLASS_NAMES.day,
        DAY_GRID_PREVIEW_CLASS_NAMES.start,
        DAY_GRID_PREVIEW_CLASS_NAMES.middle,
        DAY_GRID_PREVIEW_CLASS_NAMES.end,
    ].join(" "),
};
const DAY_PICKER_MODIFIER_CLASS_NAMES = { ...DAY_GRID_MODIFIER_CLASS_NAMES };

/**
 * RDP treats `selected` as an initial value unless `onSelect` is passed, so a selection staged
 * after mount (typing «۱۰ بهمن») never painted. The hook owns selection through `onDayClick`;
 * this no-op only makes RDP read `selected` on every render.
 */
const KEEP_SELECTION = () => {};

/** RDP's `data-day` key format: the active calendar's date with zero-padded ASCII digits. */
const DAY_KEY_FORMAT = "yyyy-MM-dd";

interface DayGridProps {
    calendar: Calendar;
    locale: "fa" | "en";
    operator: Operator;
    /**
     * Selection in the hook's wire format. The day grid only acts on day-granularity periods or
     * ranges; non-day periods are silently treated as "nothing selected" so the dialog body can
     * pass the whole selection through without narrowing it.
     */
    selection:
        | { kind: "none" }
        | { kind: "period"; granularity: import("../types").Granularity; value: string }
        | { kind: "range"; start: string; end: string };
    onDayClick: (date: Date) => void;
    /** Two-up on ≥ 640 px viewports; the consumer passes the resolved count. */
    numberOfMonths: number;
    /**
     * First month shown, controlled so typing «۲۰ بهمن» jumps the grid there. Omit for the
     * uncontrolled default (the month of the selection, else today).
     */
    month?: Date;
    onMonthChange?: (month: Date) => void;
}

/**
 * Calendar grid backed by react-day-picker v9. We feed it the calendar-aware `DateLib` so the
 * same component renders Gregorian (Sunday-first) or Jalali (Saturday-first, Persian names)
 * depending on which lib instance we hand it.
 */
export const DayGrid = memo(function DayGrid({
    calendar,
    locale,
    operator,
    selection,
    onDayClick,
    numberOfMonths,
    month,
    onMonthChange,
}: DayGridProps) {
    const dateLib = getDateLib(calendar);

    /**
     * Persian display digits. RDP renders day numbers, the month caption and the week numbers
     * straight from the `DateLib`, which emits ASCII regardless of calendar — so a Jalali grid
     * came out as "شهریور 1405" with Latin day cells. Only the *display* is swapped; every value
     * the picker commits stays ASCII (see the picker README), so parsing and the URL are untouched.
     */
    const formatters = useMemo<Partial<Formatters> | undefined>(() => {
        if (locale !== "fa") return undefined;
        return {
            formatDay: (day) => toPersianDigits(dateLib.format(day, "d")),
            formatCaption: (month) => toPersianDigits(dateLib.format(month, "LLLL yyyy")),
            formatYearDropdown: (year) => toPersianDigits(String(year)),
            formatWeekNumber: (week) => toPersianDigits(String(week)),
            /** Jalali weekday abbreviations are "۱ش".."۵ش" — the ordinal must be Persian too. */
            formatWeekdayName: (weekday) => toPersianDigits(dateLib.format(weekday, "EEEEEE")),
        };
    }, [locale, dateLib]);

    /**
     * In within-mode with a complete range we hand RDP a `{ from, to }` range. With only the
     * anchor staged (between the two clicks) we pass `undefined` so RDP doesn't try to render
     * a 1-day range — applying both `range_start` AND `range_end` to the same cell makes the
     * `before:` pseudos clash and the cell looks broken / unclickable. The anchor day is
     * painted separately via the `anchor` modifier below.
     * In single-mode we collapse any leftover range to its start so RDP gets a `Date` (the
     * shape its single mode expects).
     */
    const selected = useMemo(() => {
        if (operator === "within") {
            /** A one-day window is painted as the anchor circle below, not a zero-length band. */
            if (selection.kind === "range" && selection.start !== selection.end) {
                const start = valueStringToDate(selection.start, "day", dateLib);
                const end = valueStringToDate(selection.end, "day", dateLib);
                if (start === null || end === null) return undefined;
                return { from: start, to: end };
            }
            return undefined;
        }
        if (selection.kind === "period" && selection.granularity === "day") {
            return valueStringToDate(selection.value, "day", dateLib) ?? undefined;
        }
        if (selection.kind === "range") {
            return valueStringToDate(selection.start, "day", dateLib) ?? undefined;
        }
        return undefined;
    }, [dateLib, operator, selection]);

    /** Anchor day in within-mode mid-selection — painted by a dedicated `anchor` modifier so it
     * reads as a clean filled circle (same shape as the eventual range_start cap) without
     * conflicting with the start/end pseudo-element layout. */
    const anchorDate = useMemo(() => {
        if (operator !== "within") return undefined;
        if (selection.kind === "range" && selection.start === selection.end) {
            return valueStringToDate(selection.start, "day", dateLib) ?? undefined;
        }
        if (selection.kind !== "period" || selection.granularity !== "day") return undefined;
        return valueStringToDate(selection.value, "day", dateLib) ?? undefined;
    }, [dateLib, operator, selection]);

    const modifiers = useMemo(() => ({ anchor: anchorDate ?? [] }), [anchorDate]);

    /**
     * Hover preview (anchor → hovered day) is painted onto the cells as data attributes rather
     * than held in React state: a state update per mouse move re-rendered the picker and made
     * RDP re-evaluate every cell's modifiers through the Jalali date lib, which dropped the hover
     * sweep to ~10 fps. Pointer events only record the hovered day and schedule one paint per
     * frame; the anchor changing repaints synchronously so the band never lags a click. Class
     * orchestration (including the preview's `data-[…]:` variants) lives in
     * `day-grid-classes.ts` with paired unit tests.
     */
    const gridRef = useRef<HTMLDivElement>(null);
    const hoveredKeyRef = useRef<string | null>(null);
    const anchorKey = anchorDate === undefined ? null : dateLib.format(anchorDate, DAY_KEY_FORMAT);
    const anchorKeyRef = useRef(anchorKey);
    const schedulerRef = useRef<ReturnType<typeof createFrameScheduler> | null>(null);

    const paint = useCallback(() => {
        if (gridRef.current !== null) paintPreview(gridRef.current, anchorKeyRef.current, hoveredKeyRef.current);
    }, []);

    const handleDayMouseEnter = useCallback(
        (date: Date) => {
            hoveredKeyRef.current = dateLib.format(date, DAY_KEY_FORMAT);
            schedulerRef.current ??= createFrameScheduler();
            schedulerRef.current.schedule(paint);
        },
        [dateLib, paint],
    );

    const handleDayMouseLeave = useCallback(() => {
        hoveredKeyRef.current = null;
        schedulerRef.current ??= createFrameScheduler();
        schedulerRef.current.schedule(paint);
    }, [paint]);

    useLayoutEffect(() => {
        anchorKeyRef.current = anchorKey;
        paint();
    }, [anchorKey, paint]);

    useEffect(() => () => schedulerRef.current?.cancel(), []);

    /**
     * The DayPicker discriminated-union types refuse to narrow when `mode` is computed at render
     * time, so we widen via the public `DayPickerProps` and let the consumer-facing branches
     * select the right shape — `selected` ends up either a `Date` (single) or `{ from, to }`
     * (range), both of which are valid for the chosen mode.
     */
    const dayPickerProps = (operator === "within"
        ? { mode: "range", selected, onSelect: KEEP_SELECTION }
        : { mode: "single", selected, onSelect: KEEP_SELECTION }) as unknown as DayPickerProps;

    return (
        <div ref={gridRef} className="contents">
            <DayPicker
                /**
                 * Keying RDP on the mode forces a full remount when the operator flips between
                 * single and range — without this, RDP's internal modifier cache still paints
                 * `range_*` cells from the previous range even after `selected` becomes a single
                 * Date in single-mode.
                 */
                key={operator === "within" ? "range" : "single"}
                {...dayPickerProps}
                onDayClick={onDayClick}
                onDayMouseEnter={handleDayMouseEnter}
                onDayMouseLeave={handleDayMouseLeave}
                numberOfMonths={numberOfMonths}
                month={month}
                onMonthChange={onMonthChange}
                dateLib={dateLib}
                dir={locale === "fa" ? "rtl" : "ltr"}
                modifiers={modifiers}
                modifiersClassNames={DAY_PICKER_MODIFIER_CLASS_NAMES}
                /**
                 * Hiding outside days keeps the range band from leaking into the visually-greyed
                 * leading / trailing cells of the next/previous month. With them on, a wide range
                 * paints muted text on a primary band — which fails WCAG contrast in dark theme
                 * and reads as "this entire month is in the range" when it isn't.
                 */
                showOutsideDays={false}
                formatters={formatters}
                components={DAY_PICKER_COMPONENTS}
                classNames={DAY_PICKER_CLASS_NAMES}
            />
        </div>
    );
});
