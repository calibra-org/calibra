import { test } from "@japa/runner";

import {
    MAX_REPORT_DAYS,
    parseComparePeriod,
    periodBounds,
    periodBuckets,
    resolveInterval,
    toReportPeriod,
} from "#services/reports/report_period";

test.group("report period", () => {
    test("a same-day window is that whole Tehran day, not an empty one", ({ assert }) => {
        const period = toReportPeriod("2026-11-22", "2026-11-22");
        assert.deepEqual(period, { from: "2026-11-22", to: "2026-11-22", days: 1 });
        const { start, end } = periodBounds(period!);
        assert.equal(start.toISOString(), "2026-11-21T20:30:00.000Z");
        assert.equal(end.toISOString(), "2026-11-22T20:30:00.000Z");
    });

    test("a legacy end-of-day timestamp is read by its date part", ({ assert }) => {
        assert.deepEqual(toReportPeriod("2026-11-01", "2026-11-30T23:59:59.999Z"), {
            from: "2026-11-01",
            to: "2026-11-30",
            days: 30,
        });
    });

    test("rejects inverted, malformed and over-long windows", ({ assert }) => {
        assert.isNull(toReportPeriod("2026-11-30", "2026-11-01"));
        assert.isNull(toReportPeriod("nope", "2026-11-01"));
        assert.isNull(toReportPeriod("2026-02-30", "2026-03-01"));
        assert.isNull(toReportPeriod("2020-01-01", "2026-01-01"));
        assert.equal(toReportPeriod("2024-01-01", "2026-12-31")?.days, MAX_REPORT_DAYS);
    });

    test("a comparison needs both bounds", ({ assert }) => {
        assert.isNull(parseComparePeriod(undefined, undefined));
        assert.throws(() => parseComparePeriod("2026-10-01", undefined));
        assert.deepEqual(parseComparePeriod("2026-10-01", "2026-10-30"), { from: "2026-10-01", to: "2026-10-30", days: 30 });
    });

    test("the automatic interval follows the window length", ({ assert }) => {
        assert.equal(resolveInterval(1), "day");
        assert.equal(resolveInterval(31), "day");
        assert.equal(resolveInterval(32), "week");
        assert.equal(resolveInterval(181), "month");
        assert.equal(resolveInterval(365, "day"), "day");
    });

    test("weeks run Saturday to Friday and are clamped to the window", ({ assert }) => {
        /** 2026-11-22 is a Sunday; 2026-11-28 a Saturday. */
        assert.deepEqual(periodBuckets({ from: "2026-11-22", to: "2026-12-06" }, "week", "jalali"), [
            { start: "2026-11-22", end: "2026-11-27" },
            { start: "2026-11-28", end: "2026-12-04" },
            { start: "2026-12-05", end: "2026-12-06" },
        ]);
    });

    test("months are Jalali months under the jalali calendar, Gregorian under gregorian", ({ assert }) => {
        /** 1 Aban 1405 = 2026-10-23, 1 Azar = 2026-11-22, 1 Dey = 2026-12-22. */
        assert.deepEqual(periodBuckets({ from: "2026-10-23", to: "2026-12-21" }, "month", "jalali"), [
            { start: "2026-10-23", end: "2026-11-21" },
            { start: "2026-11-22", end: "2026-12-21" },
        ]);
        assert.deepEqual(periodBuckets({ from: "2026-10-23", to: "2026-12-21" }, "month", "gregorian"), [
            { start: "2026-10-23", end: "2026-10-31" },
            { start: "2026-11-01", end: "2026-11-30" },
            { start: "2026-12-01", end: "2026-12-21" },
        ]);
    });

    test("daily buckets cover every day of the window", ({ assert }) => {
        const buckets = periodBuckets({ from: "2026-11-29", to: "2026-12-02" }, "day", "jalali");
        assert.deepEqual(
            buckets.map((b) => b.start),
            ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"],
        );
        assert.isTrue(buckets.every((b) => b.start === b.end));
    });
});
