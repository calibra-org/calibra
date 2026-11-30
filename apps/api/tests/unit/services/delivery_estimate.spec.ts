import { test } from "@japa/runner";
import { DateTime } from "luxon";

import {
    computeDeliveryEstimate,
    DEFAULT_WORKING_DAYS,
    type EstimateRules,
    type ShopCalendar,
} from "#services/shipping/delivery_estimate";

/** A Tehran wall-clock instant. */
function at(iso: string): DateTime {
    return DateTime.fromISO(iso, { zone: "Asia/Tehran" });
}

const IRANIAN_WEEK: ShopCalendar = { workingDays: [...DEFAULT_WORKING_DAYS], holidays: [] };

function carrier(overrides: Partial<EstimateRules> = {}): EstimateRules {
    return { mode: "carrier", handlingDays: 0, dispatchCutoff: "14:00", transitMinDays: 1, transitMaxDays: 3, ...overrides };
}

test.group("computeDeliveryEstimate", () => {
    test("an order before the cutoff on a working day ships the same day", ({ assert }) => {
        /** Monday 2026-11-30 (۹ آذر ۱۴۰۵) 10:00; carriers skip Friday 12-04. */
        const estimate = computeDeliveryEstimate(carrier(), IRANIAN_WEEK, at("2026-11-30T10:00"));
        assert.deepEqual(estimate, { dispatchDate: "2026-11-30", from: "2026-12-01", to: "2026-12-03" });
    });

    test("an order after the cutoff is accepted the next working day and transit skips Friday", ({ assert }) => {
        const estimate = computeDeliveryEstimate(carrier(), IRANIAN_WEEK, at("2026-11-30T15:00"));
        assert.deepEqual(estimate, { dispatchDate: "2026-12-01", from: "2026-12-02", to: "2026-12-05" });
    });

    test("the cutoff minute itself already counts as late", ({ assert }) => {
        const estimate = computeDeliveryEstimate(carrier(), IRANIAN_WEEK, at("2026-11-30T14:00"));
        assert.equal(estimate?.dispatchDate, "2026-12-01");
    });

    test("no cutoff means any time of a working day ships that day", ({ assert }) => {
        const estimate = computeDeliveryEstimate(carrier({ dispatchCutoff: null }), IRANIAN_WEEK, at("2026-11-30T23:30"));
        assert.equal(estimate?.dispatchDate, "2026-11-30");
    });

    test("handling days count working days only (Thursday evening → Saturday accept → Sunday dispatch)", ({ assert }) => {
        const estimate = computeDeliveryEstimate(
            carrier({ handlingDays: 1, transitMinDays: 2, transitMaxDays: 5 }),
            IRANIAN_WEEK,
            at("2026-12-03T16:00"),
        );
        assert.deepEqual(estimate, { dispatchDate: "2026-12-06", from: "2026-12-08", to: "2026-12-12" });
    });

    test("a shop closed on Thursdays dispatches on its own working days but carriers still deliver Thursday", ({ assert }) => {
        const calendar = { workingDays: [6, 7, 1, 2, 3], holidays: [] };
        const estimate = computeDeliveryEstimate(
            carrier({ transitMinDays: 1, transitMaxDays: 1 }),
            calendar,
            at("2026-12-02T16:00"),
        );
        /** Wednesday after cutoff → Thursday is off for the shop → Saturday 12-05 dispatch, Sunday delivery. */
        assert.deepEqual(estimate, { dispatchDate: "2026-12-05", from: "2026-12-06", to: "2026-12-06" });
        const wednesdayMorning = computeDeliveryEstimate(
            carrier({ transitMinDays: 1, transitMaxDays: 1 }),
            calendar,
            at("2026-12-02T09:00"),
        );
        assert.deepEqual(wednesdayMorning, { dispatchDate: "2026-12-02", from: "2026-12-03", to: "2026-12-03" });
    });

    test("holidays stop both dispatch and transit — Nowruz across the Jalali year boundary", ({ assert }) => {
        /** Thursday ۲۷ اسفند ۱۴۰۵; holidays ۲۹ اسفند – ۴ فروردین ۱۴۰۶ (2027-03-20 … 03-24). */
        const calendar = {
            workingDays: [...DEFAULT_WORKING_DAYS],
            holidays: ["2027-03-20", "2027-03-21", "2027-03-22", "2027-03-23", "2027-03-24"],
        };
        const estimate = computeDeliveryEstimate(
            carrier({ handlingDays: 1, dispatchCutoff: null, transitMinDays: 1, transitMaxDays: 2 }),
            calendar,
            at("2027-03-18T10:00"),
        );
        /** Dispatch ۵ فروردین (Thu 03-25); Friday 03-26 skipped → ۷ و ۸ فروردین. */
        assert.deepEqual(estimate, { dispatchDate: "2027-03-25", from: "2027-03-27", to: "2027-03-28" });
    });

    test("an order on Friday ۲۹ آبان ships on ۳۰ آبان and arrives ۱ آذر (Jalali month boundary)", ({ assert }) => {
        const estimate = computeDeliveryEstimate(
            carrier({ transitMinDays: 1, transitMaxDays: 1 }),
            IRANIAN_WEEK,
            at("2026-11-20T10:00"),
        );
        assert.deepEqual(estimate, { dispatchDate: "2026-11-21", from: "2026-11-22", to: "2026-11-22" });
    });

    test("transit uses Tehran days even when the server clock is UTC late evening", ({ assert }) => {
        /** 2026-11-30T21:00Z is 00:30 on Tuesday in Tehran. */
        const estimate = computeDeliveryEstimate(carrier(), IRANIAN_WEEK, DateTime.fromISO("2026-11-30T21:00:00Z"));
        assert.equal(estimate?.dispatchDate, "2026-12-01");
    });

    test("pickup is ready on the dispatch day; scheduled methods get no estimate", ({ assert }) => {
        const pickup = computeDeliveryEstimate(
            { mode: "pickup", handlingDays: 1, dispatchCutoff: null, transitMinDays: null, transitMaxDays: null },
            IRANIAN_WEEK,
            at("2026-11-30T10:00"),
        );
        assert.deepEqual(pickup, { dispatchDate: "2026-12-01", from: "2026-12-01", to: "2026-12-01" });
        assert.isNull(computeDeliveryEstimate(carrier({ mode: "scheduled" }), IRANIAN_WEEK, at("2026-11-30T10:00")));
    });

    test("no transit configured → dispatch day only", ({ assert }) => {
        const estimate = computeDeliveryEstimate(
            carrier({ transitMinDays: null, transitMaxDays: null }),
            IRANIAN_WEEK,
            at("2026-11-30T10:00"),
        );
        assert.deepEqual(estimate, { dispatchDate: "2026-11-30", from: null, to: null });
    });

    test("an empty working-day list falls back to the Iranian week; same-day couriers (0 transit) arrive on dispatch", ({
        assert,
    }) => {
        const estimate = computeDeliveryEstimate(
            carrier({ transitMinDays: 0, transitMaxDays: 1 }),
            { workingDays: [], holidays: [] },
            at("2026-12-04T10:00"),
        );
        assert.deepEqual(estimate, { dispatchDate: "2026-12-05", from: "2026-12-05", to: "2026-12-06" });
    });
});
