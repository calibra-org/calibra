import { getDateLib, periodEnd, valueStringToDate } from "./date-lib";
import { dayString, opsFor, parseDayString } from "./smart/calendar-ops";
import type { SmartAccept, SmartValue } from "./smart/parse-smart";
import { ALLOWED_OPERATORS_BY_GRANULARITY, type Calendar, type Granularity, type Operator } from "./types";

/** What the dialog has staged: nothing, one period (a day, month, …), or a closed range of days. */
export type Selection =
    | { kind: "none" }
    | { kind: "period"; granularity: Granularity; value: string }
    | { kind: "range"; start: string; end: string };

export interface SelectionPlan {
    granularity: Granularity;
    operator: Operator;
    selection: Selection;
}

interface PlanContext {
    accept: SmartAccept;
    /** The operators the consumer allows at all (before the per-granularity filter). */
    allowedOperators: readonly Operator[] | undefined;
    allowedGranularities: readonly Granularity[];
    operator: Operator;
    /** The operator was picked by hand: keep a typed «قبل از» / «بعد از» choice. */
    operatorTouched: boolean;
}

function operatorsFor(granularity: Granularity, ctx: PlanContext): Operator[] {
    const base = ctx.allowedOperators ?? ALLOWED_OPERATORS_BY_GRANULARITY[granularity];
    return base.filter((op) => ALLOWED_OPERATORS_BY_GRANULARITY[granularity].includes(op));
}

/**
 * How a parsed value lands in the dialog. A typed day in a filter means "on that day" (a one-day
 * `within`) unless the operator picked «قبل از» / «بعد از» by hand; a month means "in" it; an
 * open bound sets its operator. Returns `null` when the consumer has no way to hold the value.
 */
export function planSelection(value: SmartValue, ctx: PlanContext): SelectionPlan | null {
    const dayOps = operatorsFor("day", ctx);
    const directional = (op: Operator) => op === "before" || op === "after";

    switch (value.kind) {
        case "range":
            if (!dayOps.includes("within")) return null;
            return { granularity: "day", operator: "within", selection: { kind: "range", start: value.start, end: value.end } };
        case "from":
        case "until": {
            const operator: Operator = value.kind === "from" ? "after" : "before";
            const day = value.kind === "from" ? value.start : value.end;
            if (!dayOps.includes(operator)) return null;
            return { granularity: "day", operator, selection: { kind: "period", granularity: "day", value: day } };
        }
        case "day": {
            const keepDirectional = ctx.operatorTouched && directional(ctx.operator) && dayOps.includes(ctx.operator);
            if (ctx.accept.range && dayOps.includes("within") && !keepDirectional) {
                return { granularity: "day", operator: "within", selection: { kind: "range", start: value.day, end: value.day } };
            }
            const operator =
                dayOps.includes(ctx.operator) && ctx.operator !== "within"
                    ? ctx.operator
                    : (dayOps.find(directional) ?? "before");
            return { granularity: "day", operator, selection: { kind: "period", granularity: "day", value: value.day } };
        }
        case "period": {
            const periodOps = operatorsFor(value.granularity, ctx);
            if (ctx.allowedGranularities.includes(value.granularity) && periodOps.length > 0) {
                const keep = ctx.operatorTouched && directional(ctx.operator) && periodOps.includes(ctx.operator);
                const operator = keep ? ctx.operator : periodOps.includes("in") ? "in" : periodOps[0];
                return {
                    granularity: value.granularity,
                    operator,
                    selection: { kind: "period", granularity: value.granularity, value: value.value },
                };
            }
            if (!dayOps.includes("within")) return null;
            return { granularity: "day", operator: "within", selection: { kind: "range", start: value.start, end: value.end } };
        }
    }
}

/** The staged selection as a smart value, so the field can show it in the same canonical words. */
export function selectionToSmartValue(selection: Selection, calendar: Calendar): SmartValue | null {
    if (selection.kind === "none") return null;
    if (selection.kind === "range") {
        if (selection.start === selection.end) return { kind: "day", day: selection.start };
        return { kind: "range", start: selection.start, end: selection.end };
    }
    if (selection.granularity === "day") return { kind: "day", day: selection.value };
    const lib = getDateLib(calendar);
    const start = valueStringToDate(selection.value, selection.granularity, lib);
    if (start === null) return null;
    const ops = opsFor(calendar);
    return {
        kind: "period",
        granularity: selection.granularity,
        value: selection.value,
        start: dayString(ops, start),
        end: dayString(ops, periodEnd(start, selection.granularity, lib)),
    };
}

/** First day a value covers (or its end for an open «until»): where the calendar should open. */
export function focusDayOf(value: SmartValue, calendar: Calendar): Date | null {
    const ops = opsFor(calendar);
    switch (value.kind) {
        case "day":
            return parseDayString(ops, value.day);
        case "until":
            return parseDayString(ops, value.end);
        default:
            return parseDayString(ops, value.start);
    }
}
