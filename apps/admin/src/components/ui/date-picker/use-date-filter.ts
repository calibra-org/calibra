"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
    buildDateForPeriod,
    calendarForLocale,
    dateToValueString,
    getDateLib,
    getHalfYear,
    getQuarter,
    valueStringToDate,
} from "./date-lib";
import { focusDayOf, planSelection, type Selection, selectionToSmartValue } from "./smart-selection";
import { formatSmartValue } from "./smart/describe";
import {
    type DatePreference,
    parseSmartDate,
    type SmartAccept,
    type SmartDateResult,
    type SmartValue,
} from "./smart/parse-smart";
import {
    ALLOWED_OPERATORS_BY_GRANULARITY,
    type Calendar,
    type DateFilterValue,
    DEFAULT_OPERATOR_BY_GRANULARITY,
    type Granularity,
    type Operator,
} from "./types";

interface YearRange {
    /** Hard floor; the grids refuse to scroll past it. */
    min?: number;
    /** Hard ceiling. */
    max?: number;
    /** Years rendered on initial mount before lazy expansion. Defaults to 21 (today ± 10). */
    initialSpan?: number;
}

export interface UseDateFilterOptions {
    value: DateFilterValue | null;
    onChange: (next: DateFilterValue | null) => void;
    locale?: "fa" | "en";
    calendar?: Calendar;
    allowedOperators?: Operator[];
    allowedGranularities?: Granularity[];
    defaultGranularity?: Granularity;
    defaultOperator?: Operator;
    yearRange?: YearRange;
    fieldLabel?: string;
    /**
     * Which way typed text with no year leans: `"past"` (default) for filters and report windows,
     * `"future"` for schedules (sale windows, expiry, closed days).
     */
    prefer?: DatePreference;
    /**
     * What typed text may resolve to. Derived from the allowed operators and granularities when
     * omitted; a single-date form field passes `ACCEPT_SINGLE`.
     */
    accept?: SmartAccept;
    /** Inclusive bounds (local midnight); typed dates outside them are explained, not applied. */
    min?: Date | null;
    max?: Date | null;
    onSubmit?: (v: DateFilterValue) => void;
    onCancel?: () => void;
}

export type { Selection };

/** What keeps Apply off; each one has its sentence under `DatePicker.applyBlocked`. */
export type ApplyBlocker = "typed" | "date" | "applied" | "range";

export interface UseDateFilterReturn {
    locale: "fa" | "en";
    calendar: Calendar;
    operator: Operator;
    granularity: Granularity;
    allowedOperators: Operator[];
    allowedGranularities: Granularity[];
    selection: Selection;
    /** True while the operator is `within` and only a single endpoint has been picked. */
    isAwaitingRangeEnd: boolean;
    inputValue: string;
    isInputDirty: boolean;
    /** True when the staged selection can be committed via Apply (input is dirty, OR a range is staged in within-mode). */
    canApply: boolean;
    /** Why Apply is off: text that is not a date, a range without both ends, nothing picked, or a pick already applied. */
    applyBlocker: ApplyBlocker | null;
    /** Legacy coarse error; {@link parsed} carries the detail. */
    parseError: "empty" | "invalid" | "ambiguous" | null;
    /** What the typed text was understood as (null until the operator types). */
    parsed: SmartDateResult | null;
    /** Other readings of the typed text, current reading first when there are any. */
    suggestions: SmartValue[];
    /** Index into {@link suggestions} the arrow keys have highlighted, or -1. */
    activeSuggestion: number;
    /** First month the day grid shows; follows what is typed. */
    viewMonth: Date;

    setOperator: (op: Operator) => void;
    setGranularity: (g: Granularity) => void;
    setInputValue: (s: string) => void;
    /** Field lost focus: show the understood value in canonical words. */
    settleInput: () => void;
    moveSuggestion: (delta: 1 | -1) => void;
    /** Stage a suggestion; with `commit` also apply it. */
    pickSuggestion: (value: SmartValue, commit?: boolean) => void;
    setViewMonth: (month: Date) => void;

    handleDayClick: (date: Date) => void;
    handleMonthClick: (year: number, monthZero: number) => void;
    handleQuarterClick: (year: number, quarter: 1 | 2 | 3 | 4) => void;
    handleHalfYearClick: (year: number, half: 1 | 2) => void;
    handleYearClick: (year: number) => void;

    commit: () => void;
    cancel: () => void;
    clear: () => void;

    /** Updates with every meaningful state change; consumers feed it to a live region. */
    ariaLiveAnnouncement: string;
}

const ALL_OPERATORS: Operator[] = ["in", "before", "after", "within"];

/**
 * Headless state machine for the date filter dialog. Owns every piece of mutable state (operator,
 * granularity, staged selection, input string, the parse of what is typed); the dialog + parts read
 * from it and call back into the mutators. The day grid's hover preview is painted by the grid
 * itself, outside React state.
 *
 * Typing parses on every keystroke with the smart parser and stages what it understood at once —
 * the calendar jumps to it — while the field keeps the operator's own text until it loses focus.
 * The hook only writes to `onChange` from {@link commit} or direct grid clicks. Cancel reverts;
 * clear writes `null`.
 */
export function useDateFilter(options: UseDateFilterOptions): UseDateFilterReturn {
    const locale: "fa" | "en" = options.locale ?? "fa";
    const calendar: Calendar = options.calendar ?? calendarForLocale(locale);
    const prefer: DatePreference = options.prefer ?? "past";

    const allowedGranularities = useMemo<Granularity[]>(
        () => options.allowedGranularities ?? ["day", "month", "quarter", "half_year", "year"],
        [options.allowedGranularities],
    );

    const accept = useMemo<SmartAccept>(() => {
        if (options.accept !== undefined) return options.accept;
        const ops = options.allowedOperators ?? ALL_OPERATORS;
        return {
            range: ops.includes("within") && allowedGranularities.includes("day"),
            open: ops.includes("before") || ops.includes("after"),
            periods: ops.includes("in") && allowedGranularities.some((g) => g !== "day"),
        };
    }, [allowedGranularities, options.accept, options.allowedOperators]);

    const initialGranularity = useMemo<Granularity>(() => {
        if (options.value !== null) return options.value.granularity;
        if (options.defaultGranularity !== undefined) return options.defaultGranularity;
        return allowedGranularities[0] ?? "day";
    }, [allowedGranularities, options.defaultGranularity, options.value]);

    const [granularity, setGranularityState] = useState<Granularity>(initialGranularity);

    const allowedOperators = useMemo<Operator[]>(() => {
        const base = options.allowedOperators ?? ALLOWED_OPERATORS_BY_GRANULARITY[granularity];
        return base.filter((op) => ALLOWED_OPERATORS_BY_GRANULARITY[granularity].includes(op));
    }, [granularity, options.allowedOperators]);

    const initialOperator = useMemo<Operator>(() => {
        if (options.value !== null && allowedOperators.includes(options.value.operator)) {
            return options.value.operator;
        }
        if (options.defaultOperator !== undefined && allowedOperators.includes(options.defaultOperator)) {
            return options.defaultOperator;
        }
        const fallback = DEFAULT_OPERATOR_BY_GRANULARITY[granularity];
        if (allowedOperators.includes(fallback)) return fallback;
        return allowedOperators[0] ?? "before";
    }, [allowedOperators, granularity, options.defaultOperator, options.value]);

    const [operator, setOperatorState] = useState<Operator>(initialOperator);
    const operatorTouchedRef = useRef(options.value !== null);

    const [selection, setSelection] = useState<Selection>(() => selectionFromValue(options.value));

    const [inputValue, setInputValueState] = useState<string>(() =>
        selectionText(selectionFromValue(options.value), calendar, locale),
    );
    const [isInputDirty, setIsInputDirty] = useState(false);
    const [parsed, setParsed] = useState<SmartDateResult | null>(null);
    const [activeSuggestion, setActiveSuggestion] = useState(-1);
    const [viewMonth, setViewMonth] = useState<Date>(() => initialViewMonth(options.value, calendar));
    const [ariaLiveAnnouncement, setAriaLiveAnnouncement] = useState<string>("");

    /**
     * Mirror the staged selection back into the input field whenever the user hasn't typed —
     * grid clicks, operator switches, and granularity tab changes all update `selection`, and
     * the input should reflect what's currently picked rather than sit empty until the user
     * commits. Once they start typing, `isInputDirty` flips true and this effect lets them
     * own the text until cancel/commit clears it again.
     */
    useEffect(() => {
        if (isInputDirty) return;
        setInputValueState(selectionText(selection, calendar, locale));
    }, [calendar, isInputDirty, locale, selection]);

    /**
     * Operator switch. Within → before/after collapses any pending range to its earlier
     * endpoint; before/after → within seeds the range from the current point.
     */
    const setOperator = useCallback((op: Operator) => {
        operatorTouchedRef.current = true;
        setOperatorState(op);
        setSelection((current) => {
            if (op === "within" && current.kind === "period" && current.granularity === "day") {
                return current;
            }
            if (op !== "within" && current.kind === "range") {
                return { kind: "period", granularity: "day", value: current.start };
            }
            return current;
        });
        setAriaLiveAnnouncement(`Operator changed to ${op}`);
    }, []);

    /**
     * Granularity switch. Preserves the selected period when there's a meaningful mapping
     * (day → month/year takes the day's year+month etc.); otherwise resets selection.
     */
    const setGranularity = useCallback(
        (next: Granularity) => {
            if (!allowedGranularities.includes(next)) return;
            setGranularityState(next);
            setSelection((current) => mapSelectionToGranularity(current, next, calendar));
            const validOperators = ALLOWED_OPERATORS_BY_GRANULARITY[next];
            setOperatorState((current) => (validOperators.includes(current) ? current : validOperators[0]));
            setAriaLiveAnnouncement(`Switched to ${next} picker`);
        },
        [allowedGranularities, calendar],
    );

    /** Stage a parsed value: flip the tab and operator it needs, select it, and bring it into view. */
    const stageValue = useCallback(
        (value: SmartValue): boolean => {
            const plan = planSelection(value, {
                accept,
                allowedOperators: options.allowedOperators,
                allowedGranularities,
                operator,
                operatorTouched: operatorTouchedRef.current,
            });
            if (plan === null) return false;
            setGranularityState(plan.granularity);
            setOperatorState(plan.operator);
            setSelection(plan.selection);
            const focus = focusDayOf(value, calendar);
            if (focus !== null) setViewMonth(getDateLib(calendar).startOfMonth(focus));
            return true;
        },
        [accept, allowedGranularities, calendar, operator, options.allowedOperators],
    );

    /**
     * Free-text input. Parsed on every keystroke (the parser is pure and cheap) so the calendar
     * follows the text immediately; the field keeps exactly what was typed.
     */
    const setInputValue = useCallback(
        (s: string) => {
            setInputValueState(s);
            setIsInputDirty(true);
            setActiveSuggestion(-1);
            if (s.trim() === "") {
                setParsed(null);
                return;
            }
            const result = parseSmartDate(s, { calendar, locale, prefer, accept, min: options.min, max: options.max });
            if (result.ok && !stageValue(result.value)) {
                setParsed({ ok: false, error: { code: "unknown" }, alternatives: [] });
                return;
            }
            setParsed(result);
            if (result.ok) {
                setAriaLiveAnnouncement(formatSmartValue(result.value, calendar, locale));
            } else if (result.alternatives[0] !== undefined) {
                const focus = focusDayOf(result.alternatives[0], calendar);
                if (focus !== null) setViewMonth(getDateLib(calendar).startOfMonth(focus));
            }
        },
        [accept, calendar, locale, options.max, options.min, prefer, stageValue],
    );

    const settleInput = useCallback(() => {
        if (!isInputDirty || parsed === null || !parsed.ok) return;
        setInputValueState(formatSmartValue(parsed.value, calendar, locale));
    }, [calendar, isInputDirty, locale, parsed]);

    const suggestions = useMemo<SmartValue[]>(() => {
        if (!isInputDirty || parsed === null) return [];
        if (parsed.ok) return parsed.alternatives.length > 0 ? [parsed.value, ...parsed.alternatives] : [];
        return parsed.alternatives;
    }, [isInputDirty, parsed]);

    const moveSuggestion = useCallback(
        (delta: 1 | -1) => {
            if (suggestions.length === 0) return;
            setActiveSuggestion((current) => {
                const next = current + delta;
                if (next < -1) return suggestions.length - 1;
                if (next >= suggestions.length) return -1;
                return next;
            });
        },
        [suggestions.length],
    );

    const commitValue = useCallback(
        (next: DateFilterValue | null) => {
            options.onChange(next);
            if (next !== null && options.onSubmit !== undefined) options.onSubmit(next);
        },
        [options],
    );

    const pickSuggestion = useCallback(
        (value: SmartValue, commit = false) => {
            const plan = planSelection(value, {
                accept,
                allowedOperators: options.allowedOperators,
                allowedGranularities,
                operator,
                operatorTouched: operatorTouchedRef.current,
            });
            if (plan === null) return;
            stageValue(value);
            setInputValueState(formatSmartValue(value, calendar, locale));
            setParsed({ ok: true, value, alternatives: [], swapped: false });
            setActiveSuggestion(-1);
            setIsInputDirty(true);
            if (commit) {
                const built = buildValueFromSelection(plan.selection, plan.operator, calendar);
                if (built !== null) {
                    commitValue(built);
                    setIsInputDirty(false);
                }
            }
        },
        [accept, allowedGranularities, calendar, commitValue, locale, operator, options.allowedOperators, stageValue],
    );

    /** A grid click replaces whatever was typed: the field goes back to mirroring the selection. */
    const resetTyping = useCallback(() => {
        setIsInputDirty(false);
        setParsed(null);
        setActiveSuggestion(-1);
    }, []);

    /**
     * Direct grid clicks (Day / Month / Quarter / Half / Year) commit immediately per the
     * instant-commit rule. The dialog wrapper closes itself in response to the onSubmit fire.
     */
    const commitFromSelection = useCallback(
        (sel: Selection) => {
            if (sel.kind === "none") return;
            const built = buildValueFromSelection(sel, operator, calendar);
            if (built !== null) {
                resetTyping();
                commitValue(built);
                setSelection(sel);
            }
        },
        [calendar, commitValue, operator, resetTyping],
    );

    /**
     * Within-mode click flow (Linear-style — never auto-closes):
     *   1. First click sets the range anchor; dialog stays open so the operator can use the
     *      prev/next nav to walk to a different month before picking the end day. The
     *      hover-preview band shows the in-progress range so the "awaiting end" state is
     *      visible without an extra caption.
     *   2. Second click completes the range — still no commit. The operator must explicitly
     *      click Apply to confirm. This matters because they might have mis-clicked the end
     *      day and want to redo it before locking in.
     *   3. Subsequent clicks on an already-completed range reset the anchor — start a fresh
     *      range. Same no-commit rule.
     *
     * Non-within operators (`before`, `after`, `in`) keep the original instant-commit shortcut
     * because there's no second click to wait for.
     *
     * The callback reads `selection` from the closure (not from `setSelection`'s updater fn)
     * because the commit-side-effect chain would otherwise fire from inside a state updater,
     * which React Strict Mode reports as "update during render".
     */
    const handleDayClick = useCallback(
        (date: Date) => {
            const lib = getDateLib(calendar);
            const value = dateToValueString(date, "day", lib);
            if (operator !== "within") {
                commitFromSelection({ kind: "period", granularity: "day", value });
                return;
            }
            resetTyping();
            /**
             * Second click — close the range, but stage it for the operator to confirm. A typed
             * one-day window («۲۰ بهمن») is an anchor too, so the next click stretches it.
             */
            if (selection.kind === "period" && selection.granularity === "day") {
                setSelection(orderRange({ kind: "range", start: selection.value, end: value }));
                return;
            }
            if (selection.kind === "range" && selection.start === selection.end && selection.start !== value) {
                setSelection(orderRange({ kind: "range", start: selection.start, end: value }));
                return;
            }
            /** First click OR reset after a completed range — start a new anchor, stage only. */
            setSelection({ kind: "period", granularity: "day", value });
        },
        [calendar, commitFromSelection, operator, resetTyping, selection],
    );

    const handleMonthClick = useCallback(
        (year: number, monthZero: number) => {
            commitFromSelection({
                kind: "period",
                granularity: "month",
                value: `${year}-${String(monthZero + 1).padStart(2, "0")}`,
            });
        },
        [commitFromSelection],
    );

    const handleQuarterClick = useCallback(
        (year: number, quarter: 1 | 2 | 3 | 4) => {
            commitFromSelection({ kind: "period", granularity: "quarter", value: `${year}-Q${quarter}` });
        },
        [commitFromSelection],
    );

    const handleHalfYearClick = useCallback(
        (year: number, half: 1 | 2) => {
            commitFromSelection({ kind: "period", granularity: "half_year", value: `${year}-H${half}` });
        },
        [commitFromSelection],
    );

    const handleYearClick = useCallback(
        (year: number) => {
            commitFromSelection({ kind: "period", granularity: "year", value: String(year) });
        },
        [commitFromSelection],
    );

    const applyBlocker = useMemo((): ApplyBlocker | null => {
        if (isInputDirty) return parsed !== null && parsed.ok ? null : "typed";
        if (operator !== "within") return selection.kind === "none" ? "date" : "applied";
        return selection.kind === "range" ? null : "range";
    }, [isInputDirty, operator, parsed, selection]);
    const canApply = applyBlocker === null;

    /**
     * Apply-button / Enter commit. Reads the staged selection, builds a value, fires onChange.
     * Typed text that was not understood never commits.
     */
    const commit = useCallback(() => {
        if (!canApply || selection.kind === "none") return;
        const built = buildValueFromSelection(selection, operator, calendar);
        if (built === null) return;
        commitValue(built);
        setIsInputDirty(false);
    }, [calendar, canApply, commitValue, operator, selection]);

    const cancel = useCallback(() => {
        setSelection(selectionFromValue(options.value));
        setInputValueState(selectionText(selectionFromValue(options.value), calendar, locale));
        resetTyping();
        if (options.onCancel !== undefined) options.onCancel();
    }, [calendar, locale, options, resetTyping]);

    const clear = useCallback(() => {
        setSelection({ kind: "none" });
        setInputValueState("");
        resetTyping();
        commitValue(null);
    }, [commitValue, resetTyping]);

    const isAwaitingRangeEnd = operator === "within" && selection.kind === "period" && selection.granularity === "day";

    const parseError = useMemo<UseDateFilterReturn["parseError"]>(() => {
        if (!isInputDirty || parsed === null || parsed.ok) return null;
        return parsed.error.code === "empty" ? "empty" : "invalid";
    }, [isInputDirty, parsed]);

    return {
        locale,
        calendar,
        operator,
        granularity,
        allowedOperators,
        allowedGranularities,
        selection,
        isAwaitingRangeEnd,
        inputValue,
        isInputDirty,
        canApply,
        applyBlocker,
        parseError,
        parsed: isInputDirty ? parsed : null,
        suggestions,
        activeSuggestion,
        viewMonth,
        setOperator,
        setGranularity,
        setInputValue,
        settleInput,
        moveSuggestion,
        pickSuggestion,
        setViewMonth,
        handleDayClick,
        handleMonthClick,
        handleQuarterClick,
        handleHalfYearClick,
        handleYearClick,
        commit,
        cancel,
        clear,
        ariaLiveAnnouncement,
    };
}

function selectionFromValue(value: DateFilterValue | null): Selection {
    if (value === null) return { kind: "none" };
    if (value.operator === "within") {
        return { kind: "range", start: value.start, end: value.end };
    }
    return { kind: "period", granularity: value.granularity, value: value.value };
}

/** The selection in the field's canonical words (with years, so it parses back unchanged). */
function selectionText(selection: Selection, calendar: Calendar, locale: "fa" | "en"): string {
    const value = selectionToSmartValue(selection, calendar);
    return value === null ? "" : formatSmartValue(value, calendar, locale);
}

function initialViewMonth(value: DateFilterValue | null, calendar: Calendar): Date {
    const lib = getDateLib(calendar);
    if (value !== null) {
        const anchor =
            value.operator === "within"
                ? valueStringToDate(value.start, "day", lib)
                : valueStringToDate(value.value, value.granularity, lib);
        if (anchor !== null) return lib.startOfMonth(anchor);
    }
    return lib.startOfMonth(lib.today());
}

function buildValueFromSelection(selection: Selection, operator: Operator, calendar: Calendar): DateFilterValue | null {
    if (selection.kind === "none") return null;
    if (selection.kind === "range") {
        return {
            operator: "within",
            granularity: "day",
            calendar,
            start: selection.start,
            end: selection.end,
        };
    }
    if (selection.granularity === "day") {
        const op = operator === "within" ? "before" : operator;
        if (op === "in") return null;
        return { operator: op, granularity: "day", calendar, value: selection.value };
    }
    const op = operator === "within" ? "in" : operator;
    if (op === "in") {
        return { operator: "in", granularity: selection.granularity, calendar, value: selection.value };
    }
    return { operator: op, granularity: selection.granularity, calendar, value: selection.value };
}

/**
 * Decision table for mapping a staged selection into a different granularity. Goal is to preserve
 * intent — switching day→month keeps the month containing the selected day, year→day takes Jan 1
 * of that year, and so on. Returns `{ kind: "none" }` when no meaningful mapping exists.
 */
function mapSelectionToGranularity(current: Selection, next: Granularity, calendar: Calendar): Selection {
    if (current.kind === "none") return current;
    if (current.kind === "range") {
        if (next === "day") return current;
        const lib = getDateLib(calendar);
        const start = valueStringToDate(current.start, "day", lib);
        if (start === null) return { kind: "none" };
        return { kind: "period", granularity: next, value: dateToValueString(start, next, lib) };
    }
    const lib = getDateLib(calendar);
    const anchor = valueStringToDate(current.value, current.granularity, lib);
    if (anchor === null) return { kind: "none" };

    if (next === "day") {
        const day = buildDateForPeriod("day", lib.getYear(anchor), lib.getMonth(anchor), 1, lib);
        return { kind: "period", granularity: "day", value: dateToValueString(day, "day", lib) };
    }
    if (next === "month") {
        return { kind: "period", granularity: "month", value: dateToValueString(anchor, "month", lib) };
    }
    if (next === "quarter") {
        const year = lib.getYear(anchor);
        return { kind: "period", granularity: "quarter", value: `${year}-Q${getQuarter(anchor, lib)}` };
    }
    if (next === "half_year") {
        const year = lib.getYear(anchor);
        return { kind: "period", granularity: "half_year", value: `${year}-H${getHalfYear(anchor, lib)}` };
    }
    return { kind: "period", granularity: "year", value: String(lib.getYear(anchor)) };
}

function orderRange(sel: { kind: "range"; start: string; end: string }): Selection {
    if (sel.start <= sel.end) return sel;
    return { kind: "range", start: sel.end, end: sel.start };
}
