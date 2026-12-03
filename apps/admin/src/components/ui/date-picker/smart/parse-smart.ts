import type { Calendar, Granularity, PeriodString } from "../types";

import {
    addDays,
    addMonths,
    type CalendarOps,
    dayString,
    opsFor,
    pad,
    startOfDay,
    startOfMonth,
    startOfWeek,
} from "./calendar-ops";
import { lookupMonth, type MonthRef, monthsStartingWith } from "./months";
import { canonicalize } from "./normalize";

/**
 * The smart date parser: free text in, a Jalali (or Gregorian) day, period, range or open-ended
 * bound out. Pure and synchronous — the picker runs it on every keystroke.
 *
 * Grammar, in the order it is tried:
 *
 * 1. Keywords — «امروز», «پریروز», «هفته پیش», «این فصل», «پارسال», today, last month, …
 * 2. Start / end of a period — «اول ماه», «آخر هفته», «آخر سال بعد», end of next month
 * 3. Relative counts — «۳ روز پیش», «۱۰ روز دیگر», «۷ روز گذشته» (range), «۲ هفته آینده» (range),
 *    3 days ago, in 2 weeks, last 30 days, next 7 days
 * 4. Weekdays — «شنبه», «سه‌شنبه گذشته», «جمعهٔ آینده», «این دوشنبه», last friday
 * 5. Quarters / halves / seasons — Q4, 2025-Q4, «فصل ۲»، «پاییز ۱۴۰۵», H1, «نیمسال دوم»
 * 6. Numbers — 1405/11/20, ۱۴۰۵-۱۱-۲۰, 1405.11.20, 20/11/1405, 11/20, 20/11, 14051120, 2027-02-09
 *    (a year ≥ 1800 is Gregorian, 1200–1600 is Jalali, whatever the active calendar), 1405-11
 * 7. Month names in any order with an optional day and year — «20 بهمن», «بهمن ۲۰»,
 *    «بیستم بهمن ۱۴۰۵», «اول اسفند», «آخر بهمن», «۹ فوریه», Feb 9, 9 Feb 2027, «بهمن ۱۴۰۴»
 * 8. A bare year («۱۴۰۴») or day of month («۲۰»)
 *
 * Any two of those joined by «تا», «الی», «–», «-», to, «از … تا …», «بین … و …», between … and …
 * form a range; the sides share what one of them leaves out («۱۰ تا ۲۰ بهمن», «بهمن ۱۰ تا ۲۰»).
 * «از X», since X, «بعد از X» and «تا X», until X, «قبل از X» are open-ended bounds.
 */

export type DatePreference = "past" | "future";

/**
 * What the consumer can take. A report window takes only ranges, a form field only a day, a list
 * filter everything. Anything the consumer cannot take is converted (a month becomes the range of
 * its days for a report) or reported with the nearest thing it can take as a suggestion.
 */
export interface SmartAccept {
    range: boolean;
    open: boolean;
    periods: boolean;
}

export const ACCEPT_ANY: SmartAccept = { range: true, open: true, periods: true };
export const ACCEPT_RANGE: SmartAccept = { range: true, open: false, periods: false };
export const ACCEPT_SINGLE: SmartAccept = { range: false, open: false, periods: false };

export interface SmartDateContext {
    calendar: Calendar;
    locale: "fa" | "en";
    /** Reference instant; tests freeze it. */
    now?: Date;
    /** Which way a date with no year leans: report windows and filters look back, schedules forward. */
    prefer?: DatePreference;
    accept?: SmartAccept;
    /** Inclusive bounds (local midnight). */
    min?: Date | null;
    max?: Date | null;
}

export type PeriodGranularity = Exclude<Granularity, "day">;

/** Day strings are ASCII `YYYY-MM-DD` in the context's calendar. */
export type SmartValue =
    | { kind: "day"; day: PeriodString }
    | { kind: "period"; granularity: PeriodGranularity; value: PeriodString; start: PeriodString; end: PeriodString }
    | { kind: "range"; start: PeriodString; end: PeriodString }
    | { kind: "from"; start: PeriodString }
    | { kind: "until"; end: PeriodString };

export type SmartDateError =
    | { code: "empty" }
    /** Nothing matched; `alternatives` may hold completions of a half-typed word. */
    | { code: "unknown" }
    | { code: "dayOutOfMonth"; day: number; month: MonthRef; year: number }
    | { code: "dayNeverInMonth"; day: number; month: MonthRef }
    | { code: "badMonth"; month: number }
    | { code: "badDay"; day: number }
    | { code: "beforeMin"; bound: PeriodString }
    | { code: "afterMax"; bound: PeriodString }
    | { code: "needSingle" };

export type SmartDateResult =
    | { ok: true; value: SmartValue; alternatives: SmartValue[]; swapped: boolean }
    | { ok: false; error: SmartDateError; alternatives: SmartValue[] };

/* ------------------------------------------------------------------------------------------------
 * Internal model
 * --------------------------------------------------------------------------------------------- */

type SpanGranularity = Granularity | "custom";

/** A resolved stretch of days. `calendar` is the calendar a period granularity is counted in. */
interface Span {
    start: Date;
    end: Date;
    granularity: SpanGranularity;
    calendar: Calendar;
}

/** Something with no year (or no month) yet: resolved against today or the other side of a range. */
type Partial =
    | { k: "md"; calendar: Calendar; month: number; day: number }
    | { k: "m"; calendar: Calendar; month: number }
    | { k: "d"; day: number };

type Expr =
    /** `relative`: said against today («امروز», «۳ روز پیش»), not written as a date. */
    | { t: "span"; span: Span; alternatives?: Span[]; relative?: boolean }
    | { t: "partial"; partial: Partial; also?: Partial }
    | { t: "error"; error: SmartDateError; alternatives?: Span[] };

interface Env {
    ops: CalendarOps;
    today: Date;
    prefer: DatePreference;
    locale: "fa" | "en";
}

/** `-1` as a day means "the last day of the month" («آخر بهمن»). */
const LAST_DAY = -1;

/* ------------------------------------------------------------------------------------------------
 * Entry point
 * --------------------------------------------------------------------------------------------- */

export function parseSmartDate(text: string, ctx: SmartDateContext): SmartDateResult {
    const source = canonicalize(text);
    if (source === "") return { ok: false, error: { code: "empty" }, alternatives: [] };

    const env: Env = {
        ops: opsFor(ctx.calendar),
        today: startOfDay(ctx.now ?? new Date()),
        prefer: ctx.prefer ?? "past",
        locale: ctx.locale,
    };
    const parsed = parseCanonical(source, env);
    if (parsed !== null) return finish(parsed, env, ctx);

    const completions = complete(source, env, ctx);
    return { ok: false, error: { code: "unknown" }, alternatives: completions };
}

/** A parse before the consumer's shape and bounds are applied. */
interface Parsed {
    kind: "single" | "range" | "from" | "until";
    main: Span | null;
    error: SmartDateError | null;
    alternatives: Span[];
    swapped: boolean;
}

function parseCanonical(source: string, env: Env): Parsed | null {
    const single = parseExpr(source, env);
    if (single !== null) return resolveSingle(single, env, "single");

    const lead = /^(از|from|بین|between)\s+(.+)$/.exec(source);
    const body = lead === null ? source : lead[2];
    const range = splitRange(body, lead?.[1] ?? null, env);
    if (range !== null) return range;

    const open = /^(از|since|from|starting|بعد از|پس از|after|تا|until|till|up to|قبل از|پیش از|before|by)\s+(.+)$/.exec(source);
    if (open !== null) {
        const inner = parseExpr(open[2], env);
        if (inner === null) return null;
        const towardStart = ["از", "since", "from", "starting", "بعد از", "پس از", "after"].includes(open[1]);
        return resolveSingle(inner, env, towardStart ? "from" : "until");
    }
    return null;
}

/** Split on a range connector and parse both sides; the first split where both parse wins. */
function splitRange(body: string, lead: string | null, env: Env): Parsed | null {
    const connectors = [" – ", " تا ", " الی ", " to ", " till ", " until ", " through ", " thru ", " ~ ", " - ", "-", "~"];
    if (lead === "بین") connectors.unshift(" و ");
    if (lead === "between") connectors.unshift(" and ");
    for (const connector of connectors) {
        let at = body.indexOf(connector);
        while (at > 0) {
            const left = body.slice(0, at).trim();
            const right = body.slice(at + connector.length).trim();
            if (left !== "" && right !== "") {
                const l = parseExpr(left, env);
                const r = l === null ? null : parseExpr(right, env);
                if (l !== null && r !== null) return resolveRange(l, r, env);
            }
            at = body.indexOf(connector, at + 1);
        }
    }
    return null;
}

/* ------------------------------------------------------------------------------------------------
 * Single expressions
 * --------------------------------------------------------------------------------------------- */

function parseExpr(s: string, env: Env): Expr | null {
    const relative = parseKeyword(s, env) ?? parseBoundary(s, env) ?? parseRelative(s, env) ?? parseWeekday(s, env);
    if (relative !== null) {
        if (relative.t === "span") relative.relative = true;
        return relative;
    }
    return parseQuarterOrHalf(s, env) ?? parseNumeric(s, env) ?? parseNamedMonth(s, env) ?? parseBare(s, env);
}

function span(start: Date, end: Date, granularity: SpanGranularity, calendar: Calendar): Expr {
    return { t: "span", span: { start, end, granularity, calendar } };
}

function daySpan(date: Date, env: Env): Expr {
    return span(date, date, "day", env.ops.calendar);
}

type Unit = "day" | "week" | "month" | "quarter" | "year";

/** The period of `unit` containing `date` in the active calendar. */
function periodAround(date: Date, unit: Unit, env: Env): Span {
    const { ops } = env;
    if (unit === "day") return { start: date, end: date, granularity: "day", calendar: ops.calendar };
    if (unit === "week") {
        const start = startOfWeek(ops, date);
        return { start, end: addDays(start, 6), granularity: "custom", calendar: ops.calendar };
    }
    const { year, month } = ops.parts(date);
    if (unit === "month") return monthSpan(ops, year, month) as Span;
    if (unit === "quarter") return quarterSpan(ops, year, Math.ceil(month / 3)) as Span;
    return yearSpan(ops, year) as Span;
}

/** Move `date` by `n` units in the active calendar. */
function shift(date: Date, unit: Unit, n: number, env: Env): Date {
    if (unit === "day") return addDays(date, n);
    if (unit === "week") return addDays(date, 7 * n);
    if (unit === "month") return addMonths(env.ops, date, n);
    if (unit === "quarter") return addMonths(env.ops, date, 3 * n);
    return addMonths(env.ops, date, 12 * n);
}

function monthSpan(ops: CalendarOps, year: number, month: number): Span | null {
    const start = ops.make(year, month, 1);
    const end = ops.make(year, month, ops.daysInMonth(year, month));
    if (start === null || end === null) return null;
    return { start, end, granularity: "month", calendar: ops.calendar };
}

function quarterSpan(ops: CalendarOps, year: number, quarter: number): Span | null {
    const first = monthSpan(ops, year, quarter * 3 - 2);
    const last = monthSpan(ops, year, quarter * 3);
    if (first === null || last === null) return null;
    return { start: first.start, end: last.end, granularity: "quarter", calendar: ops.calendar };
}

function halfSpan(ops: CalendarOps, year: number, half: number): Span | null {
    const first = monthSpan(ops, year, half === 1 ? 1 : 7);
    const last = monthSpan(ops, year, half === 1 ? 6 : 12);
    if (first === null || last === null) return null;
    return { start: first.start, end: last.end, granularity: "half_year", calendar: ops.calendar };
}

function yearSpan(ops: CalendarOps, year: number): Span | null {
    const first = monthSpan(ops, year, 1);
    const last = monthSpan(ops, year, 12);
    if (first === null || last === null) return null;
    return { start: first.start, end: last.end, granularity: "year", calendar: ops.calendar };
}

const KEYWORDS: Record<string, (env: Env) => Expr> = {};
function keyword(keys: readonly string[], build: (env: Env) => Expr) {
    for (const key of keys) KEYWORDS[key] = build;
}

keyword(["امروز", "today", "now", "الان", "همین امروز"], (env) => daySpan(env.today, env));
keyword(["دیروز", "yesterday", "دیروزی"], (env) => daySpan(addDays(env.today, -1), env));
keyword(["پریروز"], (env) => daySpan(addDays(env.today, -2), env));
keyword(["پسپریروز"], (env) => daySpan(addDays(env.today, -3), env));
keyword(["فردا", "tomorrow"], (env) => daySpan(addDays(env.today, 1), env));
keyword(["پسفردا"], (env) => daySpan(addDays(env.today, 2), env));

const THIS = ["این", "همین"];
const LAST = ["پیش", "قبل", "گذشته", "قبلی"];
const NEXT = ["بعد", "اینده", "بعدی", "دیگه", "دیگر"];
const UNIT_WORDS: [Unit, string, string][] = [
    ["week", "هفته", "week"],
    ["month", "ماه", "month"],
    ["quarter", "فصل", "quarter"],
    ["year", "سال", "year"],
];
for (const [unit, fa, en] of UNIT_WORDS) {
    const around = (n: number) => (env: Env) => {
        const s = periodAround(shift(env.today, unit, n, env), unit, env);
        return { t: "span", span: s } as Expr;
    };
    keyword([...THIS.map((w) => `${w} ${fa}`), `${fa} جاری`, `this ${en}`, `current ${en}`], around(0));
    keyword([...LAST.map((w) => `${fa} ${w}`), `last ${en}`, `previous ${en}`], around(-1));
    keyword([...NEXT.map((w) => `${fa} ${w}`), `next ${en}`], around(1));
}
keyword(["امسال", "this year"], (env) => ({ t: "span", span: periodAround(env.today, "year", env) }));
keyword(["پارسال"], (env) => ({ t: "span", span: periodAround(shift(env.today, "year", -1, env), "year", env) }));
keyword(["پیرارسال"], (env) => ({ t: "span", span: periodAround(shift(env.today, "year", -2, env), "year", env) }));

function parseKeyword(s: string, env: Env): Expr | null {
    const build = KEYWORDS[s];
    return build === undefined ? null : build(env);
}

const UNIT_BY_WORD: Record<string, Unit> = {
    روز: "day",
    هفته: "week",
    ماه: "month",
    فصل: "quarter",
    سال: "year",
    day: "day",
    days: "day",
    week: "week",
    weeks: "week",
    month: "month",
    months: "month",
    quarter: "quarter",
    quarters: "quarter",
    year: "year",
    years: "year",
};

const BOUNDARY_FA =
    /^(اول|ابتدای|ابتدا|شروع|اوایل|اخر|پایان|انتهای|انتها|اواخر)\s+(?:(?:این|همین)\s+)?(هفته|ماه|فصل|سال)(?:\s+(پیش|قبل|گذشته|قبلی|بعد|اینده|بعدی|جاری|دیگه|دیگر))?$/;
const BOUNDARY_EN = /^(start|beginning|end)\s+of\s+(?:the\s+)?(?:(this|last|next|previous)\s+)?(week|month|quarter|year)$/;

/** «اول ماه», «آخر هفته», «آخر سال بعد», end of next month. */
function parseBoundary(s: string, env: Env): Expr | null {
    let atStart: boolean;
    let unit: Unit;
    let offset = 0;
    const fa = BOUNDARY_FA.exec(s);
    const en = fa === null ? BOUNDARY_EN.exec(s) : null;
    if (fa !== null) {
        atStart = ["اول", "ابتدای", "ابتدا", "شروع", "اوایل"].includes(fa[1]);
        unit = UNIT_BY_WORD[fa[2]];
        if (fa[3] !== undefined && LAST.includes(fa[3])) offset = -1;
        if (fa[3] !== undefined && NEXT.includes(fa[3])) offset = 1;
    } else if (en !== null) {
        atStart = en[1] !== "end";
        unit = UNIT_BY_WORD[en[3]];
        if (en[2] === "last" || en[2] === "previous") offset = -1;
        if (en[2] === "next") offset = 1;
    } else {
        return null;
    }
    const period = periodAround(shift(env.today, unit, offset, env), unit, env);
    return daySpan(atStart ? period.start : period.end, env);
}

const REL_POINT_BACK = /^(\d{1,4})\s+(روز|هفته|ماه|فصل|سال)\s+(پیش|قبل)$/;
const REL_POINT_FORWARD = /^(\d{1,4})\s+(روز|هفته|ماه|فصل|سال)\s+(دیگه|دیگر|بعد)$/;
const REL_LAST_N = /^(\d{1,4})\s+(روز|هفته|ماه|فصل|سال)\s+(گذشته|اخیر|اخر)$/;
const REL_NEXT_N = /^(\d{1,4})\s+(روز|هفته|ماه|فصل|سال)\s+(اینده|بعدی|پیش رو)$/;
const REL_EN_AGO = /^(\d{1,4})\s+(days?|weeks?|months?|quarters?|years?)\s+ago$/;
const REL_EN_IN =
    /^(?:in\s+(\d{1,4})\s+(days?|weeks?|months?|quarters?|years?)|(\d{1,4})\s+(days?|weeks?|months?|quarters?|years?)\s+(?:from now|later))$/;
const REL_EN_LAST_N = /^(?:last|past|previous)\s+(\d{1,4})\s+(days?|weeks?|months?|quarters?|years?)$/;
const REL_EN_NEXT_N = /^next\s+(\d{1,4})\s+(days?|weeks?|months?|quarters?|years?)$/;

/** «۳ روز پیش» is one day; «۷ روز گذشته» is the seven days ending today. */
function parseRelative(s: string, env: Env): Expr | null {
    const point = (n: string, unitWord: string, sign: number) =>
        daySpan(shift(env.today, UNIT_BY_WORD[unitWord], sign * Number(n), env), env);
    const lastN = (n: string, unitWord: string) => {
        const count = Number(n);
        if (count < 1) return null;
        const start = addDays(shift(env.today, UNIT_BY_WORD[unitWord], -count, env), 1);
        return span(start, env.today, "custom", env.ops.calendar);
    };
    const nextN = (n: string, unitWord: string) => {
        const count = Number(n);
        if (count < 1) return null;
        const end = addDays(shift(env.today, UNIT_BY_WORD[unitWord], count, env), -1);
        return span(env.today, end, "custom", env.ops.calendar);
    };

    let m = REL_POINT_BACK.exec(s) ?? REL_EN_AGO.exec(s);
    if (m !== null) return point(m[1], m[2], -1);
    m = REL_POINT_FORWARD.exec(s);
    if (m !== null) return point(m[1], m[2], 1);
    m = REL_EN_IN.exec(s);
    if (m !== null) return point(m[1] ?? m[3], m[2] ?? m[4], 1);
    m = REL_LAST_N.exec(s) ?? REL_EN_LAST_N.exec(s);
    if (m !== null) return lastN(m[1], m[2]);
    m = REL_NEXT_N.exec(s) ?? REL_EN_NEXT_N.exec(s);
    if (m !== null) return nextN(m[1], m[2]);
    return null;
}

const WEEKDAY_FA =
    /^(?:(این|همین)\s+)?wd([0-6])(?:\s+(پیش|قبل|گذشته|قبلی|بعد|اینده|بعدی|دیگه|دیگر|این هفته|هفته پیش|هفته بعد))?$/;
const WEEKDAY_EN = /^(?:(last|next|this|previous|coming)\s+)?wd([0-6])$/;

/**
 * Weekday names. Bare «شنبه» is the nearest one in the preferred direction (today counts);
 * «شنبهٔ گذشته» the last one before today, «شنبهٔ آینده» the next one after; «این شنبه» the one in
 * this week.
 */
function parseWeekday(s: string, env: Env): Expr | null {
    const fa = WEEKDAY_FA.exec(s);
    const en = fa === null ? WEEKDAY_EN.exec(s) : null;
    if (fa === null && en === null) return null;
    const weekday = Number((fa ?? en)?.[2]);
    const todayDow = env.today.getDay();
    const back = (todayDow - weekday + 7) % 7;
    const forward = (weekday - todayDow + 7) % 7;
    let mode: "this" | "last" | "next" | "near" = "near";
    if (fa !== null) {
        if (fa[1] !== undefined || fa[3] === "این هفته") mode = "this";
        else if (fa[3] !== undefined && (LAST.includes(fa[3]) || fa[3] === "هفته پیش")) mode = "last";
        else if (fa[3] !== undefined) mode = "next";
    } else if (en !== null && en[1] !== undefined) {
        if (en[1] === "this") mode = "this";
        else if (en[1] === "last" || en[1] === "previous") mode = "last";
        else mode = "next";
    }
    if (mode === "this") {
        const start = startOfWeek(env.ops, env.today);
        return daySpan(addDays(start, (weekday - env.ops.weekStartsOn + 7) % 7), env);
    }
    if (mode === "last") return daySpan(addDays(env.today, -(back === 0 ? 7 : back)), env);
    if (mode === "next") return daySpan(addDays(env.today, forward === 0 ? 7 : forward), env);
    const pastDay = addDays(env.today, -back);
    const futureDay = addDays(env.today, forward);
    const [main, alt] = env.prefer === "past" ? [pastDay, futureDay] : [futureDay, pastDay];
    const expr = daySpan(main, env) as Extract<Expr, { t: "span" }>;
    if (alt.getTime() !== main.getTime())
        expr.alternatives = [{ start: alt, end: alt, granularity: "day", calendar: env.ops.calendar }];
    return expr;
}

const SEASONS: Record<string, number> = { بهار: 1, تابستان: 2, پاییز: 3, پائیز: 3, زمستان: 4 };
const Q_PREFIX = /^q([1-4])(?:\s+(\d{3,4}))?$/;
const Q_SUFFIX = /^(\d{3,4})\s*[-/]?\s*q([1-4])$/;
const H_PREFIX = /^h([12])(?:\s+(\d{3,4}))?$/;
const H_SUFFIX = /^(\d{3,4})\s*[-/]?\s*h([12])$/;
const FA_QUARTER = /^فصل\s+([1-4])(?:\s+(?:سال\s+)?(\d{3,4}))?$/;
const FA_SEASON = /^(بهار|تابستان|پاییز|پائیز|زمستان)(?:\s+(?:سال\s+)?(\d{3,4}))?$/;
const FA_HALF = /^(?:نیمسال|نیمه)\s+(1|2|اول|دوم)(?:\s+(?:سال\s+)?(\d{3,4}))?$/;

/**
 * Quarters, halves and seasons count in the active calendar; a Jalali season *is* a quarter
 * («پاییز» = Q3). With no year they mean the current year's.
 */
function parseQuarterOrHalf(s: string, env: Env): Expr | null {
    const currentYear = env.ops.parts(env.today).year;
    const year = (raw: string | undefined) => (raw === undefined ? currentYear : Number(raw));
    const wrap = (value: Span | null): Expr | null => (value === null ? null : { t: "span", span: value });

    let m = Q_PREFIX.exec(s);
    if (m !== null) return wrap(quarterSpan(env.ops, year(m[2]), Number(m[1])));
    m = Q_SUFFIX.exec(s);
    if (m !== null) return wrap(quarterSpan(env.ops, Number(m[1]), Number(m[2])));
    m = FA_QUARTER.exec(s);
    if (m !== null) return wrap(quarterSpan(env.ops, year(m[2]), Number(m[1])));
    m = FA_SEASON.exec(s);
    if (m !== null) {
        const ops = opsFor("jalali");
        const jalaliYear = m[2] === undefined ? ops.parts(env.today).year : Number(m[2]);
        const season = quarterSpan(ops, jalaliYear, SEASONS[m[1]]);
        if (season === null) return null;
        if (env.ops.calendar !== "jalali") season.granularity = "custom";
        return { t: "span", span: season };
    }
    m = H_PREFIX.exec(s);
    if (m !== null) return wrap(halfSpan(env.ops, year(m[2]), Number(m[1])));
    m = H_SUFFIX.exec(s);
    if (m !== null) return wrap(halfSpan(env.ops, Number(m[1]), Number(m[2])));
    m = FA_HALF.exec(s);
    if (m !== null) return wrap(halfSpan(env.ops, year(m[2]), m[1] === "1" || m[1] === "اول" ? 1 : 2));
    return null;
}

/** The calendar a written year belongs to: 1800+ is Gregorian, 1200–1600 Jalali, otherwise the active one. */
function calendarOfYear(year: number, env: Env): Calendar {
    if (year >= 1800) return "gregorian";
    if (year >= 1200 && year <= 1600) return "jalali";
    return env.ops.calendar;
}

/** A full date in a named calendar, or the error explaining why it does not exist. */
function exactDay(calendar: Calendar, year: number, month: number, day: number): Expr {
    if (month < 1 || month > 12) return { t: "error", error: { code: "badMonth", month } };
    if (day !== LAST_DAY && (day < 1 || day > 31)) return { t: "error", error: { code: "badDay", day } };
    const ops = opsFor(calendar);
    const dim = ops.daysInMonth(year, month);
    const resolved = day === LAST_DAY ? dim : day;
    const date = ops.make(year, month, resolved);
    if (date !== null) return { t: "span", span: { start: date, end: date, granularity: "day", calendar } };
    const clamped = ops.make(year, month, dim);
    return {
        t: "error",
        error: { code: "dayOutOfMonth", day: resolved, month: { calendar, month }, year },
        alternatives: clamped === null ? [] : [{ start: clamped, end: clamped, granularity: "day", calendar }],
    };
}

function monthOfYear(calendar: Calendar, year: number, month: number, env: Env): Expr {
    if (month < 1 || month > 12) return { t: "error", error: { code: "badMonth", month } };
    const value = monthSpan(opsFor(calendar), year, month);
    if (value === null) return { t: "error", error: { code: "badMonth", month } };
    if (calendar !== env.ops.calendar) value.granularity = "custom";
    return { t: "span", span: value };
}

function yearOf(year: number, env: Env): Expr | null {
    const calendar = calendarOfYear(year, env);
    const value = yearSpan(opsFor(calendar), year);
    if (value === null) return null;
    if (calendar !== env.ops.calendar) value.granularity = "custom";
    return { t: "span", span: value };
}

const NUM3 = /^(\d{1,4})([/.-])(\d{1,2})\2(\d{1,4})$/;
const NUM2 = /^(\d{1,4})([/.-])(\d{1,2})$/;
const NUM8 = /^(\d{4})(\d{2})(\d{2})$/;

function parseNumeric(s: string, env: Env): Expr | null {
    const m8 = NUM8.exec(s);
    if (m8 !== null) {
        const year = Number(m8[1]);
        return exactDay(calendarOfYear(year, env), year, Number(m8[2]), Number(m8[3]));
    }
    const m3 = NUM3.exec(s);
    if (m3 !== null) {
        const [, a, , b, c] = m3;
        if (a.length >= 3) {
            const year = Number(a);
            return exactDay(calendarOfYear(year, env), year, Number(b), Number(c));
        }
        if (c.length < 3) return null;
        const year = Number(c);
        const calendar = calendarOfYear(year, env);
        const first = Number(a);
        const second = Number(b);
        /** Persian and European order is day/month/year; US English is month/day/year unless that cannot be. */
        const monthFirst =
            env.locale === "en" && calendar === "gregorian" ? first <= 12 || second > 12 : first <= 12 && second > 12;
        return monthFirst ? exactDay(calendar, year, first, second) : exactDay(calendar, year, second, first);
    }
    const m2 = NUM2.exec(s);
    if (m2 !== null) {
        const [, a, , b] = m2;
        if (a.length >= 3) return monthOfYear(calendarOfYear(Number(a), env), Number(a), Number(b), env);
        const first = Number(a);
        const second = Number(b);
        const calendar = env.ops.calendar;
        /** Without a year, Persian writes month/day (the tail of 1405/11/20); a number over 12 settles it. */
        if (first > 12 && second > 12) return { t: "error", error: { code: "badMonth", month: Math.min(first, second) } };
        if (first > 12) return checkedPartial({ k: "md", calendar, month: second, day: first });
        if (second > 12 || first === second) return checkedPartial({ k: "md", calendar, month: first, day: second });
        const main = checkedPartial({ k: "md", calendar, month: first, day: second });
        if (main.t === "partial") main.also = { k: "md", calendar, month: second, day: first };
        return main;
    }
    return null;
}

/** A month + day with no year: rejected early when no year could ever hold it («۳۱ اسفند»). */
function checkedPartial(partial: Partial): Expr {
    if (partial.k === "md") {
        if (partial.month < 1 || partial.month > 12) return { t: "error", error: { code: "badMonth", month: partial.month } };
        if (partial.day !== LAST_DAY && (partial.day < 1 || partial.day > 31)) {
            return { t: "error", error: { code: "badDay", day: partial.day } };
        }
        const most = maxDaysEver(partial.calendar, partial.month);
        if (partial.day > most) {
            return {
                t: "error",
                error: { code: "dayNeverInMonth", day: partial.day, month: { calendar: partial.calendar, month: partial.month } },
            };
        }
    }
    if (partial.k === "d" && (partial.day < 1 || partial.day > 31))
        return { t: "error", error: { code: "badDay", day: partial.day } };
    return { t: "partial", partial };
}

function maxDaysEver(calendar: Calendar, month: number): number {
    if (calendar === "jalali") return month <= 6 ? 31 : 30;
    return [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 31;
}

const FILLERS = new Set(["ماه", "سال", "روز", "of", "the", "on", "day", "year", "month", "در", "تاریخ"]);

/**
 * Month names in any order with an optional day and year: «20 بهمن», «بهمن ۲۰»,
 * «۲۰ بهمن ماه ۱۴۰۵», «شنبه ۲۰ بهمن», Feb 9 2027, «اول اسفند», «آخر بهمن».
 */
function parseNamedMonth(s: string, env: Env): Expr | null {
    const tokens = s.split(" ").filter((token) => !FILLERS.has(token));
    let month: MonthRef | null = null;
    let day: number | null = null;
    let year: number | null = null;
    for (const token of tokens) {
        if (/^wd[0-6]$/.test(token)) continue;
        if (/^\d+$/.test(token)) {
            if (token.length >= 3 && year === null) year = Number(token);
            else if (token.length <= 2 && day === null) day = Number(token);
            else return null;
            continue;
        }
        if ((token === "اول" || token === "اخر") && day === null) {
            day = token === "اول" ? 1 : LAST_DAY;
            continue;
        }
        const found: MonthRef | null = month === null ? lookupMonth(token) : null;
        if (found === null) return null;
        month = found;
    }
    if (month === null) return null;
    if (year !== null && day !== null) return exactDay(month.calendar, year, month.month, day);
    if (year !== null) return monthOfYear(month.calendar, year, month.month, env);
    if (day !== null) return checkedPartial({ k: "md", calendar: month.calendar, month: month.month, day });
    return { t: "partial", partial: { k: "m", calendar: month.calendar, month: month.month } };
}

/** «۱۴۰۴», «سال ۱۴۰۴» → the year; «۲۰», «روز ۲۰» → that day of the nearest month. */
function parseBare(s: string, env: Env): Expr | null {
    const yearMatch = /^(?:(?:سال|year)\s+)?(\d{3,4})$/.exec(s);
    if (yearMatch !== null) return yearOf(Number(yearMatch[1]), env);
    const dayMatch = /^(?:(?:روز|day)\s+)?(\d{1,2})$/.exec(s);
    if (dayMatch !== null) return checkedPartial({ k: "d", day: Number(dayMatch[1]) });
    return null;
}

/* ------------------------------------------------------------------------------------------------
 * Resolving partial dates
 * --------------------------------------------------------------------------------------------- */

/** Every concrete span a partial could mean around `anchor`, ascending. */
function candidates(partial: Partial, anchor: Date, env: Env): Span[] {
    const out: Span[] = [];
    if (partial.k === "d") {
        const ops = env.ops;
        const base = startOfMonth(ops, anchor);
        for (let offset = -14; offset <= 14; offset += 1) {
            const { year, month } = ops.parts(addMonths(ops, base, offset));
            const date = ops.make(year, month, partial.day);
            if (date !== null) out.push({ start: date, end: date, granularity: "day", calendar: ops.calendar });
        }
        return out;
    }
    const ops = opsFor(partial.calendar);
    const anchorYear = ops.parts(anchor).year;
    for (let year = anchorYear - 6; year <= anchorYear + 6; year += 1) {
        if (partial.k === "m") {
            const value = monthSpan(ops, year, partial.month);
            if (value === null) continue;
            if (partial.calendar !== env.ops.calendar) value.granularity = "custom";
            out.push(value);
            continue;
        }
        const day = partial.day === LAST_DAY ? ops.daysInMonth(year, partial.month) : partial.day;
        const date = ops.make(year, partial.month, day);
        if (date !== null) out.push({ start: date, end: date, granularity: "day", calendar: partial.calendar });
    }
    return out;
}

/** Index of the candidate the preference picks: the latest that has started, or the earliest that has not ended. */
function preferredIndex(list: Span[], env: Env): number {
    if (env.prefer === "past") {
        let index = -1;
        list.forEach((item, i) => {
            if (item.start.getTime() <= env.today.getTime()) index = i;
        });
        return index === -1 ? 0 : index;
    }
    const index = list.findIndex((item) => item.end.getTime() >= env.today.getTime());
    return index === -1 ? list.length - 1 : index;
}

/** Distance in ms from today to a span (0 when it contains today). */
function distance(item: Span, today: Date): number {
    if (item.start.getTime() > today.getTime()) return item.start.getTime() - today.getTime();
    if (item.end.getTime() < today.getTime()) return today.getTime() - item.end.getTime();
    return 0;
}

/** The neighbour of `index` closest to today — the other reading worth offering. */
function neighbourIndex(list: Span[], index: number, today: Date): number | null {
    const near = [index - 1, index + 1]
        .filter((i) => i >= 0 && i < list.length)
        .map((i) => ({ i, gap: distance(list[i], today) }))
        .filter((item) => item.gap <= ALTERNATIVE_REACH_MS)
        .sort((a, b) => a.gap - b.gap);
    return near[0]?.i ?? null;
}

/** An alternative reading further than about eleven months from today is noise, not a suggestion. */
const ALTERNATIVE_REACH_MS = 330 * 86_400_000;

function resolveSingle(expr: Expr, env: Env, kind: Parsed["kind"]): Parsed {
    if (expr.t === "error") return { kind, main: null, error: expr.error, alternatives: expr.alternatives ?? [], swapped: false };
    if (expr.t === "span") return { kind, main: expr.span, error: null, alternatives: expr.alternatives ?? [], swapped: false };
    const list = candidates(expr.partial, env.today, env);
    if (list.length === 0) return { kind, main: null, error: { code: "unknown" }, alternatives: [], swapped: false };
    const index = preferredIndex(list, env);
    const alternatives: Span[] = [];
    if (expr.also !== undefined) {
        const other = candidates(expr.also, env.today, env);
        if (other.length > 0) alternatives.push(other[preferredIndex(other, env)]);
    }
    const near = neighbourIndex(list, index, env.today);
    if (near !== null) alternatives.push(list[near]);
    return { kind, main: list[index], error: null, alternatives, swapped: false };
}

/** Month and year of a resolved day or month, or a year-less month, for a bare day to borrow. */
function monthAnchor(expr: Expr): { calendar: Calendar; year: number | null; month: number; day: number | null } | null {
    if (expr.t === "partial") {
        if (expr.partial.k === "d") return null;
        const day = expr.partial.k === "md" && expr.partial.day !== LAST_DAY ? expr.partial.day : null;
        return { calendar: expr.partial.calendar, year: null, month: expr.partial.month, day };
    }
    if (expr.t !== "span" || (expr.span.granularity !== "day" && expr.span.granularity !== "month")) return null;
    const { year, month, day } = opsFor(expr.span.calendar).parts(expr.span.start);
    return { calendar: expr.span.calendar, year, month, day: expr.span.granularity === "day" ? day : null };
}

/**
 * «۱۰» next to «۲۰ بهمن» means «۱۰ بهمن»: a bare day borrows its partner's month (and year).
 * «۲۵ بهمن تا ۵» runs into the next month; «۲۵ تا ۵ اسفند» starts in the previous one.
 */
function borrowMonth(bare: Expr, partner: Expr, partnerIsLeft: boolean): Expr {
    if (bare.t !== "partial" || bare.partial.k !== "d") return bare;
    const anchor = monthAnchor(partner);
    if (anchor === null) return bare;
    let { year, month } = anchor;
    const day = bare.partial.day;
    if (anchor.day !== null && (partnerIsLeft ? day < anchor.day : day > anchor.day)) {
        month += partnerIsLeft ? 1 : -1;
        if (month === 13 || month === 0) {
            month = month === 13 ? 1 : 12;
            if (year !== null) year += partnerIsLeft ? 1 : -1;
        }
    }
    if (year !== null) return exactDay(anchor.calendar, year, month, day);
    return checkedPartial({ k: "md", calendar: anchor.calendar, month, day });
}

function resolveRange(leftIn: Expr, rightIn: Expr, env: Env): Parsed {
    const left = borrowMonth(leftIn, rightIn, false);
    const right = borrowMonth(rightIn, leftIn, true);
    const fail = (error: SmartDateError, alternatives: Span[] = []): Parsed => ({
        kind: "range",
        main: null,
        error,
        alternatives,
        swapped: false,
    });
    if (left.t === "error") return fail(left.error);
    if (right.t === "error") return fail(right.error);

    const pairs: [Span, Span][] = [];
    if (left.t === "span" && right.t === "span") {
        pairs.push([left.span, right.span]);
    } else if (left.t === "span" && right.t === "partial") {
        const end = partnerOf(left, right.partial, true, env);
        if (end === null) return fail({ code: "unknown" });
        pairs.push([left.span, end]);
    } else if (left.t === "partial" && right.t === "span") {
        const start = partnerOf(right, left.partial, false, env);
        if (start === null) return fail({ code: "unknown" });
        pairs.push([start, right.span]);
    } else if (left.t === "partial" && right.t === "partial") {
        const list = candidates(left.partial, env.today, env);
        const pairAt = (i: number): [Span, Span] | null => {
            const start = list[i];
            if (start === undefined) return null;
            const end = endAfter(start, right.partial, env);
            return end === null ? null : [start, end];
        };
        const index = preferredIndex(list, env);
        const main = pairAt(index);
        if (main !== null) pairs.push(main);
        /** The other reading worth offering is the neighbouring year whose whole range sits nearer today. */
        const neighbours = [pairAt(index - 1), pairAt(index + 1)]
            .filter((pair): pair is [Span, Span] => pair !== null)
            .map((pair) => ({ pair, gap: distance(combine(pair[0], pair[1]).span, env.today) }))
            .filter((item) => item.gap <= ALTERNATIVE_REACH_MS)
            .sort((x, y) => x.gap - y.gap);
        if (neighbours[0] !== undefined) pairs.push(neighbours[0].pair);
        if (pairs.length === 0) return fail({ code: "unknown" });
    }

    const combined = pairs.map(([a, b]) => combine(a, b));
    const [main, ...rest] = combined;
    return {
        kind: "range",
        main: main.span,
        error: null,
        alternatives: rest.map((item) => item.span),
        swapped: main.swapped,
    };
}

/** Half a year: a year-less range that would only close after this is read as typed backwards. */
const WRAP_LIMIT_DAYS = 183;

function spanDays(a: Span, b: Span): number {
    return Math.round((b.end.getTime() - a.start.getTime()) / 86_400_000);
}

/**
 * The end a year-less right side means after `start`: the next occurrence («۲۰ اسفند تا ۱۰
 * فروردین» crosses the new year), unless that is over half a year away — then the range was typed
 * backwards («۲۰ بهمن تا ۱۰ بهمن») and the same-year occurrence before it is taken (and swapped).
 */
function endAfter(start: Span, partial: Partial, env: Env): Span | null {
    const list = candidates(partial, start.start, env);
    const next = firstAtOrAfter(list, start.start);
    if (next !== null && spanDays(start, next) <= WRAP_LIMIT_DAYS) return next;
    return lastAtOrBefore(list, start.end) ?? next;
}

/** The candidate in the same year (of its own calendar) as `date`. */
function sameYear(list: Span[], date: Date): Span | null {
    const first = list[0];
    if (first === undefined) return null;
    const ops = opsFor(first.calendar);
    const year = ops.parts(date).year;
    return list.find((item) => ops.parts(item.start).year === year) ?? null;
}

/**
 * The year-less side of a range whose other side was written with a year takes that year
 * («۱ فروردین – ۳۰ اسفند ۱۴۰۳» is all of 1403). Only when that reads backwards and the neighbouring
 * year closes the range within half a year does it cross the new year instead («۲۰ اسفند ۱۴۰۴ تا
 * ۱۰ فروردین»). A side said against today («۱۰ بهمن تا امروز») takes the nearest occurrence.
 */
function partnerOf(fixed: Extract<Expr, { t: "span" }>, partial: Partial, fixedIsLeft: boolean, env: Env): Span | null {
    const anchor = fixed.span;
    const list = candidates(partial, fixedIsLeft ? anchor.start : anchor.end, env);
    if (fixed.relative === true) return fixedIsLeft ? firstAtOrAfter(list, anchor.start) : lastAtOrBefore(list, anchor.end);
    const same = sameYear(list, anchor.start);
    const forward = same !== null && (fixedIsLeft ? same.start >= anchor.start : same.end <= anchor.end);
    if (same !== null && forward) return same;
    const wrapped = fixedIsLeft ? firstAtOrAfter(list, anchor.start) : lastAtOrBefore(list, anchor.end);
    if (wrapped !== null && (fixedIsLeft ? spanDays(anchor, wrapped) : spanDays(wrapped, anchor)) <= WRAP_LIMIT_DAYS)
        return wrapped;
    return same ?? wrapped;
}

function firstAtOrAfter(list: Span[], date: Date): Span | null {
    return list.find((item) => item.start.getTime() >= date.getTime()) ?? null;
}

function lastAtOrBefore(list: Span[], date: Date): Span | null {
    let found: Span | null = null;
    for (const item of list) if (item.end.getTime() <= date.getTime()) found = item;
    return found;
}

function combine(a: Span, b: Span): { span: Span; swapped: boolean } {
    const swapped = a.start.getTime() > b.start.getTime();
    const [first, second] = swapped ? [b, a] : [a, b];
    const end = first.end.getTime() > second.end.getTime() ? first.end : second.end;
    return { span: { start: first.start, end, granularity: "custom", calendar: first.calendar }, swapped };
}

/* ------------------------------------------------------------------------------------------------
 * Shaping for the consumer
 * --------------------------------------------------------------------------------------------- */

function finish(parsed: Parsed, env: Env, ctx: SmartDateContext): SmartDateResult {
    const accept = ctx.accept ?? ACCEPT_ANY;
    const shapedAlternatives = (spans: Span[], exclude: SmartValue | null) => {
        const out: SmartValue[] = [];
        for (const item of spans) {
            const shaped = shape(parsed.kind, item, env, accept);
            if (!("value" in shaped)) continue;
            if (!withinBounds(shaped.value, env, ctx)) continue;
            if (exclude !== null && sameValue(shaped.value, exclude)) continue;
            if (out.some((value) => sameValue(value, shaped.value))) continue;
            out.push(shaped.value);
        }
        return out;
    };

    if (parsed.main === null) {
        return {
            ok: false,
            error: parsed.error ?? { code: "unknown" },
            alternatives: shapedAlternatives(parsed.alternatives, null),
        };
    }
    const shaped = shape(parsed.kind, parsed.main, env, accept);
    if ("error" in shaped) {
        const fallbacks = shaped.suggestions.filter((value) => withinBounds(value, env, ctx));
        return { ok: false, error: shaped.error, alternatives: fallbacks };
    }
    const bound = boundsError(shaped.value, env, ctx);
    if (bound !== null) return { ok: false, error: bound, alternatives: shapedAlternatives(parsed.alternatives, null) };
    return {
        ok: true,
        value: shaped.value,
        alternatives: shapedAlternatives(parsed.alternatives, shaped.value).slice(0, 3),
        swapped: parsed.swapped,
    };
}

type Shaped = { value: SmartValue } | { error: SmartDateError; suggestions: SmartValue[] };

function shape(kind: Parsed["kind"], item: Span, env: Env, accept: SmartAccept): Shaped {
    const { ops } = env;
    const start = dayString(ops, item.start);
    const end = dayString(ops, item.end);
    const single = start === end;

    if (kind === "from" || kind === "until") {
        if (accept.open) return { value: kind === "from" ? { kind: "from", start } : { kind: "until", end } };
        if (accept.range) {
            /** «از ۱۰ بهمن» in a report means from then until today; «تا آخر ماه» from today on. */
            if (kind === "from") {
                const last = item.start.getTime() > env.today.getTime() ? item.start : env.today;
                return { value: { kind: "range", start, end: dayString(ops, last) } };
            }
            const first = item.end.getTime() < env.today.getTime() ? item.end : env.today;
            return { value: { kind: "range", start: dayString(ops, first), end } };
        }
        return { value: { kind: "day", day: kind === "from" ? start : end } };
    }

    if (single) {
        if (accept.range && !accept.open && !accept.periods) return { value: { kind: "range", start, end } };
        return { value: { kind: "day", day: start } };
    }

    const periodGranularity =
        item.granularity !== "day" && item.granularity !== "custom" && item.calendar === ops.calendar ? item.granularity : null;
    if (kind === "single" && periodGranularity !== null && accept.periods) {
        return {
            value: {
                kind: "period",
                granularity: periodGranularity,
                value: periodValue(ops, item.start, periodGranularity),
                start,
                end,
            },
        };
    }
    if (accept.range) return { value: { kind: "range", start, end } };
    return {
        error: { code: "needSingle" },
        suggestions: [
            { kind: "day", day: start },
            { kind: "day", day: end },
        ],
    };
}

function periodValue(ops: CalendarOps, start: Date, granularity: PeriodGranularity): PeriodString {
    const { year, month } = ops.parts(start);
    if (granularity === "month") return `${year}-${pad(month)}`;
    if (granularity === "quarter") return `${year}-Q${Math.ceil(month / 3)}`;
    if (granularity === "half_year") return `${year}-H${month <= 6 ? 1 : 2}`;
    return String(year);
}

/** First and last day a value covers (open ends stay open). */
export function valueBounds(value: SmartValue): { start: PeriodString | null; end: PeriodString | null } {
    if (value.kind === "day") return { start: value.day, end: value.day };
    if (value.kind === "from") return { start: value.start, end: null };
    if (value.kind === "until") return { start: null, end: value.end };
    return { start: value.start, end: value.end };
}

function boundsError(value: SmartValue, env: Env, ctx: SmartDateContext): SmartDateError | null {
    const { start, end } = valueBounds(value);
    const min = ctx.min ?? null;
    const max = ctx.max ?? null;
    if (min !== null) {
        const bound = dayString(env.ops, min);
        if ((start ?? end ?? bound) < bound) return { code: "beforeMin", bound };
    }
    if (max !== null) {
        const bound = dayString(env.ops, max);
        if ((end ?? start ?? bound) > bound) return { code: "afterMax", bound };
    }
    return null;
}

function withinBounds(value: SmartValue, env: Env, ctx: SmartDateContext): boolean {
    return boundsError(value, env, ctx) === null;
}

export function sameValue(a: SmartValue, b: SmartValue): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

/* ------------------------------------------------------------------------------------------------
 * Completions for a half-typed last word
 * --------------------------------------------------------------------------------------------- */

const COMPLETION_WORDS = [
    "امروز",
    "دیروز",
    "فردا",
    "پریروز",
    "پسفردا",
    "پیش",
    "قبل",
    "گذشته",
    "اخیر",
    "اینده",
    "دیگر",
    "هفته",
    "ماه",
    "سال",
    "روز",
    "today",
    "yesterday",
    "tomorrow",
    "ago",
    "days",
    "weeks",
    "months",
];

/**
 * «۲۰ به» → «۲۰ بهمن …»: when the last word is the start of a month name or keyword, offer what the
 * whole text would mean with that word finished. At most four, months of the active calendar first.
 */
function complete(source: string, env: Env, ctx: SmartDateContext): SmartValue[] {
    const at = source.lastIndexOf(" ");
    const head = at === -1 ? "" : source.slice(0, at + 1);
    const tail = source.slice(at + 1);
    if (!/^[\p{L}]+$/u.test(tail)) return [];
    const words: string[] = [];
    const months = monthsStartingWith(tail).sort(
        (a, b) => Number(b.calendar === env.ops.calendar) - Number(a.calendar === env.ops.calendar),
    );
    for (const ref of months) words.push(MONTH_KEYS[ref.calendar][ref.month - 1]);
    for (const word of COMPLETION_WORDS) if (word.startsWith(tail) && word !== tail) words.push(word);

    const out: SmartValue[] = [];
    for (const word of words) {
        if (out.length >= 4) break;
        const parsed = parseCanonical(`${head}${word}`, env);
        if (parsed === null) continue;
        const result = finish(parsed, env, ctx);
        if (result.ok && !out.some((value) => sameValue(value, result.value))) out.push(result.value);
    }
    return out;
}

const MONTH_KEYS: Record<Calendar, readonly string[]> = {
    jalali: ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "ابان", "اذر", "دی", "بهمن", "اسفند"],
    gregorian: [
        "january",
        "february",
        "march",
        "april",
        "may",
        "june",
        "july",
        "august",
        "september",
        "october",
        "november",
        "december",
    ],
};
