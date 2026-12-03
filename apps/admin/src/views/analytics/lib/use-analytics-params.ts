"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale } from "next-intl";
import { parseAsString, parseAsStringEnum, useQueryStates } from "nuqs";
import { startTransition, useCallback, useEffect, useMemo } from "react";

import type { Calendar } from "#/components/ui/date-picker";
import type { ReportWindow } from "#/lib/queries/analytics";

import {
    type CompareMode,
    comparisonRange,
    DEFAULT_PRESET,
    type DayRange,
    effectiveInterval,
    type IntervalMode,
    type IntervalUnit,
    isRangePreset,
    parseDay,
    RANGE_PRESETS,
    type RangeKey,
    rangeDays,
    resolvePreset,
} from "./report-range";

export type { CompareMode, IntervalMode } from "./report-range";

const PARSERS = {
    range: parseAsString,
    from: parseAsString,
    to: parseAsString,
    compare: parseAsStringEnum<CompareMode>(["none", "previous_period", "previous_year"]).withDefault("none"),
    interval: parseAsStringEnum<IntervalMode>(["auto", "day", "week", "month"]).withDefault("auto"),
};

/** The URL keys that carry the report window (the report tabs forward them; the session remembers them). */
export const RANGE_QUERY_KEYS = ["range", "from", "to", "compare", "interval"] as const;

/** The last window this browser tab used on the reports, so opening «تحلیل و گزارش» again lands on it. */
const SESSION_KEY = "raayti.analytics.window";

export interface AnalyticsParams {
    /** The active preset, or `custom` for a hand-picked pair of days. */
    rangeKey: RangeKey;
    /** The window's days (Gregorian `YYYY-MM-DD`, both inclusive). */
    range: DayRange;
    days: number;
    compare: CompareMode;
    compareRange: DayRange | null;
    intervalMode: IntervalMode;
    /** The unit the charts show: the forced one when it suits the window, else the automatic one. */
    interval: IntervalUnit;
    calendar: Calendar;
    /** The window passed to report hooks, including the comparison days. */
    window: ReportWindow;
    /** The window's URL query (`range=…&compare=…`), for links that keep it. */
    query: string;
    setPreset: (preset: (typeof RANGE_PRESETS)[number]) => void;
    setCustomRange: (range: DayRange) => void;
    /** Applied in a transition: the report re-render is interruptible and never blocks the click's paint. */
    setCompare: (mode: CompareMode) => void;
    /** Applied in a transition: the report re-render is interruptible and never blocks the click's paint. */
    setInterval: (mode: IntervalMode) => void;
}

/** A custom pair of days from the URL, or `null` when either is missing, malformed or inverted. */
function customRange(from: string | null, to: string | null): DayRange | null {
    if (from === null || to === null) return null;
    const start = parseDay(from);
    const end = parseDay(to);
    if (start === null || end === null || start > end) return null;
    return { from, to };
}

/**
 * The report window every analytics tab reads, kept in the URL (shareable, back / forward) through
 * nuqs: `range` is a preset (`last30`, `thisMonth`, …) that resolves against today in Tehran, or
 * `from` / `to` are a custom pair of days. With neither, the window is the session's last one, else
 * «۳۰ روز اخیر». `compare` and `interval` ride alongside. The window is always bounded and never
 * inverted; a bad URL falls back to the default rather than sending a broken request.
 */
export function useAnalyticsParams(): AnalyticsParams {
    const locale = useLocale() as Locale;
    const calendar: Calendar = locale === "fa" ? "jalali" : "gregorian";
    const [params, setParams] = useQueryStates(PARSERS);

    const custom = customRange(params.from, params.to);
    const rangeKey: RangeKey = isRangePreset(params.range) ? params.range : custom !== null ? "custom" : DEFAULT_PRESET;
    const presetRange = useMemo(() => (rangeKey === "custom" ? null : resolvePreset(rangeKey, calendar)), [rangeKey, calendar]);
    const range: DayRange = presetRange ?? custom ?? resolvePreset(DEFAULT_PRESET, calendar);
    const { from, to } = range;
    const days = rangeDays(range);
    const interval = effectiveInterval(params.interval, days);
    const compareRange = useMemo(
        () => comparisonRange({ from, to }, params.compare, calendar),
        [from, to, params.compare, calendar],
    );

    const reportWindow: ReportWindow = useMemo(
        () => ({
            from,
            to,
            interval,
            calendar,
            compareFrom: compareRange?.from,
            compareTo: compareRange?.to,
        }),
        [from, to, interval, calendar, compareRange],
    );

    const query = useMemo(() => {
        const search = new URLSearchParams();
        if (rangeKey === "custom") {
            search.set("from", from);
            search.set("to", to);
        } else if (rangeKey !== DEFAULT_PRESET) {
            search.set("range", rangeKey);
        }
        if (params.compare !== "none") search.set("compare", params.compare);
        if (params.interval !== "auto") search.set("interval", params.interval);
        return search.toString();
    }, [rangeKey, from, to, params.compare, params.interval]);

    /**
     * Session memory: a report opened without any window in the URL picks up the last window of
     * this browser tab (replacing the history entry, so Back still leaves the reports); every change
     * is written back. Storage can be unavailable (private mode), which only loses the memory.
     */
    const urlHasWindow =
        params.range !== null ||
        params.from !== null ||
        params.to !== null ||
        params.compare !== "none" ||
        params.interval !== "auto";
    useEffect(() => {
        if (urlHasWindow) return;
        let saved: string | null = null;
        try {
            saved = window.sessionStorage.getItem(SESSION_KEY);
        } catch {
            return;
        }
        if (saved === null || saved === "") return;
        const restored = new URLSearchParams(saved);
        void setParams(
            {
                range: restored.get("range"),
                from: restored.get("from"),
                to: restored.get("to"),
                compare: (restored.get("compare") as CompareMode | null) ?? null,
                interval: (restored.get("interval") as IntervalMode | null) ?? null,
            },
            { history: "replace" },
        );
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- restore once on arrival; later changes are the operator's
    }, []);
    useEffect(() => {
        try {
            window.sessionStorage.setItem(SESSION_KEY, query);
        } catch {
            /** Storage blocked: the URL still carries the window. */
        }
    }, [query]);

    const setPreset = useCallback(
        (preset: (typeof RANGE_PRESETS)[number]) =>
            startTransition(() => void setParams({ range: preset === DEFAULT_PRESET ? null : preset, from: null, to: null })),
        [setParams],
    );
    const setCustomRange = useCallback(
        (next: DayRange) => startTransition(() => void setParams({ range: null, from: next.from, to: next.to })),
        [setParams],
    );
    const setCompare = useCallback(
        (mode: CompareMode) => startTransition(() => void setParams({ compare: mode === "none" ? null : mode })),
        [setParams],
    );
    const setInterval = useCallback(
        (mode: IntervalMode) => startTransition(() => void setParams({ interval: mode === "auto" ? null : mode })),
        [setParams],
    );

    return {
        rangeKey,
        range,
        days,
        compare: params.compare,
        compareRange,
        intervalMode: params.interval,
        interval,
        calendar,
        window: reportWindow,
        query,
        setPreset,
        setCustomRange,
        setCompare,
        setInterval,
    };
}
