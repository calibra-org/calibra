/**
 * The support business calendar (`docs/support.md` §4 "SLA engine"): Tehran business hours,
 * a configurable Thursday, Friday off and an editable Iranian holiday table, and the arithmetic the
 * SLA engine runs on it. Pure: callers load the calendar row and the holidays and pass them in;
 * nothing here reads a clock or the database (`tests/unit/support/sla_calendar.spec.ts`).
 *
 * Time model. Iran has kept a fixed UTC+03:30 with no daylight saving since 2022 (tzdata 2022b+),
 * so a Tehran wall-clock day is a fixed 24 h slice of UTC and the walk below needs no `Intl` call per
 * step. The offset lives on the calendar (`utcOffsetMinutes`), and the unit test pins it against
 * ICU's `Asia/Tehran`, so a stale ICU or a future rule change fails CI instead of silently shifting
 * every due time.
 *
 * Days and windows. Each local day has zero or more `[start, end)` windows (`"HH:MM"`, `end` may be
 * `"24:00"`). A full holiday has none; a half-day holiday keeps the day's windows clipped at
 * `halfDayEnd`. Weeks start on Saturday (the keys are ordered `sat`…`fri`).
 */

/** Tehran's UTC offset, in minutes (UTC+03:30, no DST since 2022). */
export const TEHRAN_UTC_OFFSET_MINUTES = 210;

/** Days of the week, Saturday first (the Iranian week). */
export const WEEKDAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** One business-hours window of a day, local wall time. */
export interface BusinessWindow {
    start: string;
    end: string;
}

/** The business calendar (`support_business_calendar`, one row). */
export interface BusinessCalendar {
    timezone: string;
    utcOffsetMinutes: number;
    weekly: Record<Weekday, BusinessWindow[]>;
    /** Where a half-day holiday's hours stop. */
    halfDayEnd: string;
}

/** One day off (`support_holidays`). `date` is the Tehran day, `YYYY-MM-DD`. */
export interface Holiday {
    date: string;
    halfDay: boolean;
}

/** The owner's hours (§7.2): Sat–Wed 9–18, Thu 9–13, Fri off, Tehran time. */
export const DEFAULT_BUSINESS_CALENDAR: BusinessCalendar = {
    timezone: "Asia/Tehran",
    utcOffsetMinutes: TEHRAN_UTC_OFFSET_MINUTES,
    weekly: {
        sat: [{ start: "09:00", end: "18:00" }],
        sun: [{ start: "09:00", end: "18:00" }],
        mon: [{ start: "09:00", end: "18:00" }],
        tue: [{ start: "09:00", end: "18:00" }],
        wed: [{ start: "09:00", end: "18:00" }],
        thu: [{ start: "09:00", end: "13:00" }],
        fri: [],
    },
    halfDayEnd: "13:00",
};

const MINUTE = 60_000;
const DAY = 86_400_000;
/** How far the walk looks before giving up (a calendar with hours never gets near it). */
const MAX_WALK_DAYS = 3_660;

/** `"HH:MM"` → minutes after local midnight, or `null` when malformed. `"24:00"` is the end of day. */
export function parseClock(value: string): number | null {
    const match = /^([0-9]{2}):([0-9]{2})$/.exec(value);
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (minutes > 59 || hours > 24 || (hours === 24 && minutes !== 0)) return null;
    return hours * 60 + minutes;
}

/** Problems with a calendar a console edit must refuse; empty when it is usable. */
export function calendarProblems(calendar: BusinessCalendar): string[] {
    const problems: string[] = [];
    let weeklyMinutes = 0;
    for (const day of WEEKDAYS) {
        const windows = calendar.weekly[day];
        if (!Array.isArray(windows)) {
            problems.push(`${day}: missing`);
            continue;
        }
        const parsed = windows.map((w) => [parseClock(w.start), parseClock(w.end)] as const);
        parsed.forEach(([start, end], index) => {
            if (start === null || end === null) problems.push(`${day}[${index}]: invalid time`);
            else if (start >= end) problems.push(`${day}[${index}]: start must be before end`);
            else weeklyMinutes += end - start;
        });
        const sorted = parsed.filter(([s, e]) => s !== null && e !== null).sort((a, b) => a[0]! - b[0]!);
        for (let i = 1; i < sorted.length; i += 1) {
            if (sorted[i]![0]! < sorted[i - 1]![1]!) problems.push(`${day}: windows overlap`);
        }
    }
    if (parseClock(calendar.halfDayEnd) === null) problems.push("half_day_end: invalid time");
    if (!Number.isInteger(calendar.utcOffsetMinutes) || Math.abs(calendar.utcOffsetMinutes) > 14 * 60) {
        problems.push("utc_offset_minutes: invalid");
    }
    if (weeklyMinutes === 0) problems.push("no business hours in the week");
    return problems;
}

/** A holiday lookup by Tehran day. Build it once per request or sweep. */
export type HolidayIndex = ReadonlyMap<string, Holiday>;

export function holidayIndex(holidays: readonly Holiday[] | HolidayIndex): HolidayIndex {
    if (holidays instanceof Map) return holidays;
    const index = new Map<string, Holiday>();
    for (const holiday of holidays as readonly Holiday[]) {
        const existing = index.get(holiday.date);
        index.set(holiday.date, existing && !existing.halfDay ? existing : holiday);
    }
    return index;
}

/** The Tehran day number (days since 1970-01-01 local) an instant falls on. */
function localDay(instant: number, calendar: BusinessCalendar): number {
    return Math.floor((instant + calendar.utcOffsetMinutes * MINUTE) / DAY);
}

/** UTC instant of a local day's midnight. */
function dayStart(day: number, calendar: BusinessCalendar): number {
    return day * DAY - calendar.utcOffsetMinutes * MINUTE;
}

/** `YYYY-MM-DD` of a local day number. */
function dayKey(day: number): string {
    return new Date(day * DAY).toISOString().slice(0, 10);
}

/** The weekday key of a local day number (1970-01-01 was a Thursday). */
function weekdayOf(day: number): Weekday {
    const jsDay = new Date(day * DAY).getUTCDay();
    return WEEKDAYS[(jsDay + 1) % 7]!;
}

/** The Tehran day (`YYYY-MM-DD`) an instant falls on. */
export function tehranDayOf(instant: Date, calendar: BusinessCalendar = DEFAULT_BUSINESS_CALENDAR): string {
    return dayKey(localDay(instant.getTime(), calendar));
}

/** The business windows of one local day as UTC `[start, end)` ms pairs. */
function windowsOfDay(day: number, calendar: BusinessCalendar, holidays: HolidayIndex): Array<[number, number]> {
    const holiday = holidays.get(dayKey(day));
    if (holiday && !holiday.halfDay) return [];
    const cap = holiday?.halfDay ? (parseClock(calendar.halfDayEnd) ?? 0) : 24 * 60;
    const base = dayStart(day, calendar);
    const out: Array<[number, number]> = [];
    for (const window of calendar.weekly[weekdayOf(day)] ?? []) {
        const start = parseClock(window.start);
        const end = parseClock(window.end);
        if (start === null || end === null) continue;
        const clippedEnd = Math.min(end, cap);
        if (start >= clippedEnd) continue;
        out.push([base + start * MINUTE, base + clippedEnd * MINUTE]);
    }
    return out.sort((a, b) => a[0] - b[0]);
}

function weeklyMinutes(calendar: BusinessCalendar): number {
    let total = 0;
    for (const day of WEEKDAYS) {
        for (const window of calendar.weekly[day] ?? []) {
            const start = parseClock(window.start);
            const end = parseClock(window.end);
            if (start !== null && end !== null && end > start) total += end - start;
        }
    }
    return total;
}

/** Thrown when a calendar has no business hours at all (the walk would never end). */
export class NoBusinessHoursError extends Error {
    constructor() {
        super("The support calendar has no business hours.");
    }
}

/**
 * The instant `minutes` business minutes after `start`. Zero or negative minutes answer `start`
 * itself. A target that ends exactly at a window's end answers that end (not the next opening).
 */
export function addBusinessMinutes(
    start: Date,
    minutes: number,
    calendar: BusinessCalendar,
    holidays: readonly Holiday[] | HolidayIndex,
): Date {
    if (minutes <= 0) return new Date(start.getTime());
    if (weeklyMinutes(calendar) === 0) throw new NoBusinessHoursError();
    const index = holidayIndex(holidays);
    let remaining = minutes * MINUTE;
    const cursor = start.getTime();
    const first = localDay(cursor, calendar);
    for (let day = first; day < first + MAX_WALK_DAYS; day += 1) {
        for (const [windowStart, windowEnd] of windowsOfDay(day, calendar, index)) {
            if (windowEnd <= cursor) continue;
            const from = Math.max(cursor, windowStart);
            const available = windowEnd - from;
            if (remaining <= available) return new Date(from + remaining);
            remaining -= available;
        }
    }
    throw new NoBusinessHoursError();
}

/** Business milliseconds between two instants (0 when `b <= a`). */
function businessMsBetween(a: number, b: number, calendar: BusinessCalendar, index: HolidayIndex): number {
    if (b <= a) return 0;
    let total = 0;
    const last = localDay(b, calendar);
    for (let day = localDay(a, calendar); day <= last; day += 1) {
        for (const [windowStart, windowEnd] of windowsOfDay(day, calendar, index)) {
            const from = Math.max(a, windowStart);
            const to = Math.min(b, windowEnd);
            if (to > from) total += to - from;
        }
    }
    return total;
}

/** Whole business minutes between `a` and `b` (rounded down; 0 when `b <= a`). */
export function businessMinutesBetween(
    a: Date,
    b: Date,
    calendar: BusinessCalendar,
    holidays: readonly Holiday[] | HolidayIndex,
): number {
    return Math.floor(businessMsBetween(a.getTime(), b.getTime(), calendar, holidayIndex(holidays)) / MINUTE);
}

/** Whether `instant` falls inside business hours. */
export function isOpenAt(instant: Date, calendar: BusinessCalendar, holidays: readonly Holiday[] | HolidayIndex): boolean {
    const t = instant.getTime();
    return windowsOfDay(localDay(t, calendar), calendar, holidayIndex(holidays)).some(([s, e]) => t >= s && t < e);
}

/**
 * The next instant business hours are open at or after `instant` (the instant itself while open):
 * «ما شنبه ۹ صبح برمی‌گردیم».
 */
export function nextOpeningAt(instant: Date, calendar: BusinessCalendar, holidays: readonly Holiday[] | HolidayIndex): Date {
    if (weeklyMinutes(calendar) === 0) throw new NoBusinessHoursError();
    const index = holidayIndex(holidays);
    const t = instant.getTime();
    const first = localDay(t, calendar);
    for (let day = first; day < first + MAX_WALK_DAYS; day += 1) {
        for (const [windowStart, windowEnd] of windowsOfDay(day, calendar, index)) {
            if (windowEnd <= t) continue;
            return new Date(Math.max(t, windowStart));
        }
    }
    throw new NoBusinessHoursError();
}

/** Whether a Tehran day (`YYYY-MM-DD`) has any business hours. */
export function isBusinessDay(date: string, calendar: BusinessCalendar, holidays: readonly Holiday[] | HolidayIndex): boolean {
    const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY);
    return windowsOfDay(day, calendar, holidayIndex(holidays)).length > 0;
}

/**
 * The same Tehran wall-clock time `days` business days after `start` (days with any hours count;
 * Fridays and full holidays are skipped). Used for the day-3 reminder and the day-7 auto-solve.
 */
export function addBusinessDays(
    start: Date,
    days: number,
    calendar: BusinessCalendar,
    holidays: readonly Holiday[] | HolidayIndex,
): Date {
    if (days <= 0) return new Date(start.getTime());
    if (weeklyMinutes(calendar) === 0) throw new NoBusinessHoursError();
    const index = holidayIndex(holidays);
    const t = start.getTime();
    const first = localDay(t, calendar);
    const timeOfDay = t - dayStart(first, calendar);
    let counted = 0;
    for (let day = first + 1; day < first + MAX_WALK_DAYS; day += 1) {
        if (windowsOfDay(day, calendar, index).length === 0) continue;
        counted += 1;
        if (counted === days) return new Date(dayStart(day, calendar) + timeOfDay);
    }
    throw new NoBusinessHoursError();
}
