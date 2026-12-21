import { test } from "@japa/runner";

import { IRANIAN_HOLIDAYS_1405_1406 } from "#services/support/iranian_holidays";
import {
    addBusinessDays,
    addBusinessMinutes,
    type BusinessCalendar,
    businessMinutesBetween,
    calendarProblems,
    DEFAULT_BUSINESS_CALENDAR,
    type Holiday,
    isBusinessDay,
    isOpenAt,
    nextOpeningAt,
    NoBusinessHoursError,
    tehranDayOf,
    TEHRAN_UTC_OFFSET_MINUTES,
} from "#services/support/sla_calendar";

/**
 * The SLA business calendar walk (`docs/support.md` §4): Tehran hours Sat–Wed 9–18, Thursday half
 * day, Friday off, holidays, half-day holidays and the Nowruz span. Week of 2026-07-04 (Saturday)
 * has no holidays; 2026-03-21 starts Nowruz 1405.
 */

/** A Tehran wall-clock instant. */
function t(local: string): Date {
    return new Date(`${local}:00+03:30`);
}

/** An instant as Tehran wall time, `YYYY-MM-DDTHH:MM`. */
function local(date: Date): string {
    return new Date(date.getTime() + TEHRAN_UTC_OFFSET_MINUTES * 60_000).toISOString().slice(0, 16);
}

const CAL = DEFAULT_BUSINESS_CALENDAR;
const NONE: Holiday[] = [];
const SEEDED: Holiday[] = IRANIAN_HOLIDAYS_1405_1406.map((h) => ({ date: h.date, halfDay: false }));

test.group("Support SLA calendar | time zone", () => {
    test("Asia/Tehran is the fixed +03:30 the walk assumes", ({ assert }) => {
        const format = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tehran", timeZoneName: "longOffset" });
        for (const day of ["2026-01-15", "2026-03-21", "2026-06-21", "2026-09-22", "2027-07-01", "2028-03-01"]) {
            const name = format.formatToParts(new Date(`${day}T12:00:00Z`)).find((p) => p.type === "timeZoneName")?.value;
            assert.equal(name, "GMT+03:30", day);
        }
        assert.equal(CAL.utcOffsetMinutes, 210);
    });

    test("tehranDayOf uses the Tehran day, not UTC", ({ assert }) => {
        assert.equal(tehranDayOf(new Date("2026-07-08T21:00:00Z")), "2026-07-09");
        assert.equal(tehranDayOf(new Date("2026-07-08T20:29:00Z")), "2026-07-08");
    });
});

test.group("Support SLA calendar | addBusinessMinutes", () => {
    const cases: Array<[string, number, string, string]> = [
        ["2026-07-04T10:00", 60, "2026-07-04T11:00", "inside a Saturday window"],
        ["2026-07-04T07:00", 60, "2026-07-04T10:00", "before opening starts at 9"],
        ["2026-07-04T20:00", 30, "2026-07-05T09:30", "after closing rolls to the next morning"],
        ["2026-07-08T17:00", 60, "2026-07-08T18:00", "ending exactly at closing answers closing"],
        ["2026-07-08T17:00", 120, "2026-07-09T10:00", "Wednesday evening into Thursday"],
        ["2026-07-09T12:00", 120, "2026-07-11T10:00", "Thursday closes at 13, Friday is off"],
        ["2026-07-09T14:00", 30, "2026-07-11T09:30", "Thursday afternoon is closed"],
        ["2026-07-10T10:00", 30, "2026-07-11T09:30", "Friday is off"],
        ["2026-07-04T09:00", 540, "2026-07-04T18:00", "one full Saturday"],
        ["2026-07-04T09:00", 541, "2026-07-05T09:01", "one minute past a full day"],
        ["2026-07-04T09:00", 5 * 540 + 240, "2026-07-09T13:00", "a whole Sat–Thu week is 2940 minutes"],
        ["2026-07-04T09:00", 5 * 540 + 241, "2026-07-11T09:01", "and the next minute is the next Saturday"],
    ];
    for (const [start, minutes, expected, label] of cases) {
        test(label, ({ assert }) => {
            assert.equal(local(addBusinessMinutes(t(start), minutes, CAL, NONE)), expected);
        });
    }

    test("zero or negative minutes answer the start itself", ({ assert }) => {
        assert.equal(local(addBusinessMinutes(t("2026-07-10T03:00"), 0, CAL, NONE)), "2026-07-10T03:00");
        assert.equal(local(addBusinessMinutes(t("2026-07-10T03:00"), -5, CAL, NONE)), "2026-07-10T03:00");
    });

    test("the Nowruz span (1–4 Farvardin) and Friday are skipped", ({ assert }) => {
        /** Thursday 28 Esfand 1404, 12:00; Fri 29 Esfand, then 1–4 Farvardin (Sat–Tue) are off. */
        assert.equal(local(addBusinessMinutes(t("2026-03-19T12:00"), 120, CAL, SEEDED)), "2026-03-25T10:00");
        /** 12–13 Farvardin (Wed–Thu) and Friday: Tuesday evening jumps to Saturday. */
        assert.equal(local(addBusinessMinutes(t("2026-03-31T17:30"), 60, CAL, SEEDED)), "2026-04-04T09:30");
    });

    test("a half-day holiday keeps the morning until halfDayEnd", ({ assert }) => {
        const half: Holiday[] = [{ date: "2026-07-05", halfDay: true }];
        assert.equal(local(addBusinessMinutes(t("2026-07-05T12:00"), 90, CAL, half)), "2026-07-06T09:30");
        assert.isFalse(isOpenAt(t("2026-07-05T14:00"), CAL, half));
        assert.isTrue(isOpenAt(t("2026-07-05T12:59"), CAL, half));
    });

    test("a full holiday wins over a half-day row for the same date", ({ assert }) => {
        const both: Holiday[] = [
            { date: "2026-07-05", halfDay: true },
            { date: "2026-07-05", halfDay: false },
        ];
        assert.isFalse(isBusinessDay("2026-07-05", CAL, both));
    });

    test("Thursday is configurable: a Thursday-off calendar skips it", ({ assert }) => {
        const thursdayOff: BusinessCalendar = { ...CAL, weekly: { ...CAL.weekly, thu: [] } };
        assert.equal(local(addBusinessMinutes(t("2026-07-08T17:30"), 60, thursdayOff, NONE)), "2026-07-11T09:30");
    });

    test("several windows a day (a lunch break) are walked in order", ({ assert }) => {
        const lunch: BusinessCalendar = {
            ...CAL,
            weekly: {
                ...CAL.weekly,
                sat: [
                    { start: "14:00", end: "18:00" },
                    { start: "09:00", end: "12:00" },
                ],
            },
        };
        assert.equal(local(addBusinessMinutes(t("2026-07-04T11:00"), 90, lunch, NONE)), "2026-07-04T14:30");
        assert.equal(businessMinutesBetween(t("2026-07-04T08:00"), t("2026-07-04T20:00"), lunch, NONE), 420);
    });

    test("a calendar with no hours refuses instead of looping", ({ assert }) => {
        const closed: BusinessCalendar = { ...CAL, weekly: { sat: [], sun: [], mon: [], tue: [], wed: [], thu: [], fri: [] } };
        assert.throws(() => addBusinessMinutes(t("2026-07-04T10:00"), 10, closed, NONE), new NoBusinessHoursError().message);
        assert.throws(() => nextOpeningAt(t("2026-07-04T10:00"), closed, NONE));
    });
});

test.group("Support SLA calendar | businessMinutesBetween", () => {
    test("counts only open minutes across days, Thursday and Friday", ({ assert }) => {
        assert.equal(businessMinutesBetween(t("2026-07-08T17:00"), t("2026-07-11T10:00"), CAL, NONE), 60 + 240 + 60);
        assert.equal(businessMinutesBetween(t("2026-07-10T00:00"), t("2026-07-10T23:59"), CAL, NONE), 0);
        assert.equal(businessMinutesBetween(t("2026-07-11T10:00"), t("2026-07-08T17:00"), CAL, NONE), 0);
    });

    test("holidays count as closed", ({ assert }) => {
        assert.equal(businessMinutesBetween(t("2026-03-21T00:00"), t("2026-03-25T00:00"), CAL, SEEDED), 0);
        assert.equal(businessMinutesBetween(t("2026-03-21T00:00"), t("2026-03-25T00:00"), CAL, NONE), 4 * 540);
    });

    test("is the inverse of addBusinessMinutes over a grid of starts and lengths", ({ assert }) => {
        const starts = [
            "2026-07-04T00:00",
            "2026-07-06T08:59",
            "2026-07-08T17:59",
            "2026-07-09T12:30",
            "2026-07-10T09:00",
            "2026-03-19T16:00",
        ];
        for (const start of starts) {
            for (const minutes of [1, 59, 60, 239, 540, 1000, 2940, 9000]) {
                const due = addBusinessMinutes(t(start), minutes, CAL, SEEDED);
                assert.equal(businessMinutesBetween(t(start), due, CAL, SEEDED), minutes, `${start} + ${minutes}`);
            }
        }
    });
});

test.group("Support SLA calendar | openings and business days", () => {
    test("isOpenAt and nextOpeningAt", ({ assert }) => {
        assert.isTrue(isOpenAt(t("2026-07-04T09:00"), CAL, NONE));
        assert.isFalse(isOpenAt(t("2026-07-04T18:00"), CAL, NONE));
        assert.equal(local(nextOpeningAt(t("2026-07-09T14:00"), CAL, NONE)), "2026-07-11T09:00");
        assert.equal(local(nextOpeningAt(t("2026-07-06T10:15"), CAL, NONE)), "2026-07-06T10:15");
        assert.equal(local(nextOpeningAt(t("2026-03-20T10:00"), CAL, SEEDED)), "2026-03-25T09:00");
    });

    test("addBusinessDays keeps the wall time and skips Fridays and holidays", ({ assert }) => {
        assert.equal(local(addBusinessDays(t("2026-07-08T15:00"), 3, CAL, NONE)), "2026-07-12T15:00");
        assert.equal(local(addBusinessDays(t("2026-03-19T10:00"), 1, CAL, SEEDED)), "2026-03-25T10:00");
        assert.equal(local(addBusinessDays(t("2026-07-08T15:00"), 0, CAL, NONE)), "2026-07-08T15:00");
    });
});

test.group("Support SLA calendar | calendarProblems", () => {
    test("the default calendar is valid", ({ assert }) => {
        assert.deepEqual(calendarProblems(CAL), []);
    });

    test("reports bad times, reversed and overlapping windows, and an empty week", ({ assert }) => {
        const bad: BusinessCalendar = {
            ...CAL,
            halfDayEnd: "25:00",
            weekly: {
                sat: [{ start: "9:00", end: "18:00" }],
                sun: [{ start: "18:00", end: "09:00" }],
                mon: [
                    { start: "09:00", end: "13:00" },
                    { start: "12:00", end: "18:00" },
                ],
                tue: [],
                wed: [],
                thu: [],
                fri: [{ start: "00:00", end: "24:00" }],
            },
        };
        const problems = calendarProblems(bad);
        assert.includeMembers(problems, [
            "sat[0]: invalid time",
            "sun[0]: start must be before end",
            "mon: windows overlap",
            "half_day_end: invalid time",
        ]);
        assert.notInclude(problems, "no business hours in the week");
        const empty: BusinessCalendar = { ...CAL, weekly: { sat: [], sun: [], mon: [], tue: [], wed: [], thu: [], fri: [] } };
        assert.include(calendarProblems(empty), "no business hours in the week");
    });
});
