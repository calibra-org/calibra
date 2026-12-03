import { parseSmartDate } from "./smart/parse-smart";
import type { Calendar, Granularity, PeriodString } from "./types";

interface ParseContext {
    locale: "en" | "fa";
    calendar: Calendar;
    /** Reference instant for relative keywords. Defaults to `new Date()`; tests inject a frozen one. */
    now?: Date;
}

/**
 * Selection a parser branch produces. The hook combines this with the current operator to build a
 * {@link DateFilterValue}; the parser never picks the operator.
 */
export type ParsedSelection =
    | { kind: "period"; granularity: Granularity; value: PeriodString }
    | { kind: "range"; start: PeriodString; end: PeriodString };

export interface ParseSuccess {
    selection: ParsedSelection;
    /** Hint the hook uses to flip the active granularity tab when the user submits typed input. */
    granularityHint: Granularity;
}

export interface ParseError {
    error: "empty" | "invalid" | "ambiguous";
}

export type ParseResult = ParseSuccess | ParseError;

/**
 * The original selection-shaped parser API, kept for existing callers. It runs the smart parser
 * ({@link parseSmartDate}, which the picker itself uses) looking back in time and accepting every
 * shape, then folds the result into a selection: open bounds («از ۱۰ بهمن») become their day.
 */
export function parseDateFilterInput(text: string, ctx: ParseContext): ParseResult {
    const result = parseSmartDate(text, { calendar: ctx.calendar, locale: ctx.locale, now: ctx.now, prefer: "past" });
    if (!result.ok) return { error: result.error.code === "empty" ? "empty" : "invalid" };
    const value = result.value;
    switch (value.kind) {
        case "day":
            return { selection: { kind: "period", granularity: "day", value: value.day }, granularityHint: "day" };
        case "from":
            return { selection: { kind: "period", granularity: "day", value: value.start }, granularityHint: "day" };
        case "until":
            return { selection: { kind: "period", granularity: "day", value: value.end }, granularityHint: "day" };
        case "range":
            return { selection: { kind: "range", start: value.start, end: value.end }, granularityHint: "day" };
        case "period":
            return {
                selection: { kind: "period", granularity: value.granularity, value: value.value },
                granularityHint: value.granularity,
            };
    }
}
