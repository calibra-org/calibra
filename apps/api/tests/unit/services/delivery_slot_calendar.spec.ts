import { test } from "@japa/runner";
import { DateTime } from "luxon";

import {
    buildSlotCalendar,
    findSlot,
    type SlotCalendarRules,
    type SlotWindowRule,
    usageKey,
} from "#services/delivery_slots/calendar";

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

function rules(overrides: Partial<SlotCalendarRules> = {}): SlotCalendarRules {
    return {
        deliveryDays: EVERY_DAY,
        leadTimeMinutes: 0,
        sameDayCutoff: null,
        daysAhead: 3,
        daySurcharges: {},
        closedDates: [],
        ...overrides,
    };
}

const WINDOWS: SlotWindowRule[] = [
    { id: 1, startsAt: "09:00", endsAt: "13:00", capacity: null, surcharge: 0 },
    { id: 2, startsAt: "13:00", endsAt: "17:00", capacity: 2, surcharge: 0 },
    { id: 3, startsAt: "17:00", endsAt: "22:00", capacity: null, surcharge: 150_000 },
];

/** A Tehran wall-clock instant (Iran is a fixed UTC+03:30). */
function tehran(iso: string): DateTime {
    return DateTime.fromISO(iso, { zone: "Asia/Tehran" });
}

test.group("delivery slot calendar", () => {
    test("Asia/Tehran stays a fixed UTC+03:30 (a stale ICU would shift every slot)", ({ assert }) => {
        assert.equal(tehran("2026-06-21T12:00").offset, 210);
        assert.equal(tehran("2026-12-21T12:00").offset, 210);
    });

    test("one day per offset from today, with Luxon weekdays", ({ assert }) => {
        const days = buildSlotCalendar(rules({ daysAhead: 3 }), WINDOWS, new Map(), tehran("2026-12-05T06:00"));
        assert.deepEqual(
            days.map((d) => d.date),
            ["2026-12-05", "2026-12-06", "2026-12-07"],
        );
        /** 2026-12-05 is a Saturday. */
        assert.equal(days[0]!.weekday, 6);
        assert.isTrue(days.every((d) => d.available));
    });

    test("today is computed in Tehran: 21:00 UTC on Dec 1 is already Dec 2 there", ({ assert }) => {
        const days = buildSlotCalendar(rules({ daysAhead: 1 }), WINDOWS, new Map(), DateTime.fromISO("2026-12-01T21:00:00Z"));
        assert.equal(days[0]!.date, "2026-12-02");
        const before = buildSlotCalendar(rules({ daysAhead: 1 }), WINDOWS, new Map(), DateTime.fromISO("2026-12-01T20:00:00Z"));
        assert.equal(before[0]!.date, "2026-12-01");
    });

    test("lead time marks windows starting too soon; later windows stay open", ({ assert }) => {
        const [today] = buildSlotCalendar(rules({ leadTimeMinutes: 120 }), WINDOWS, new Map(), tehran("2026-12-05T11:30"));
        assert.deepEqual(
            today!.windows.map((w) => [w.id, w.reason]),
            [
                [1, "too_soon"],
                [2, "too_soon"],
                [3, null],
            ],
        );
        assert.isTrue(today!.available);
    });

    test("after the same-day cutoff today is closed for ordering, tomorrow is not", ({ assert }) => {
        const days = buildSlotCalendar(rules({ sameDayCutoff: "12:00" }), WINDOWS, new Map(), tehran("2026-12-05T12:00"));
        assert.isFalse(days[0]!.available);
        assert.equal(days[0]!.reason, "cutoff");
        assert.isTrue(days[0]!.windows.every((w) => w.reason === "cutoff"));
        assert.isTrue(days[1]!.available);

        const early = buildSlotCalendar(rules({ sameDayCutoff: "12:00" }), WINDOWS, new Map(), tehran("2026-12-05T11:59"));
        assert.isTrue(early[0]!.windows.find((w) => w.id === 3)!.available);
    });

    test("capacity counts bookings per date and window", ({ assert }) => {
        const usage = new Map([
            [usageKey("2026-12-06", 2), 2],
            [usageKey("2026-12-07", 2), 1],
        ]);
        const days = buildSlotCalendar(rules(), WINDOWS, usage, tehran("2026-12-05T06:00"));
        const full = findSlot(days, "2026-12-06", 2)!;
        assert.isFalse(full.window.available);
        assert.equal(full.window.reason, "full");
        assert.equal(full.window.remaining, 0);
        const oneLeft = findSlot(days, "2026-12-07", 2)!;
        assert.isTrue(oneLeft.window.available);
        assert.equal(oneLeft.window.remaining, 1);
        assert.isNull(findSlot(days, "2026-12-06", 1)!.window.remaining);
    });

    test("a day whose every window is full reports full", ({ assert }) => {
        const capped = WINDOWS.map((w) => ({ ...w, capacity: 1 }));
        const usage = new Map(capped.map((w) => [usageKey("2026-12-06", w.id), 1]));
        const days = buildSlotCalendar(rules(), capped, usage, tehran("2026-12-05T06:00"));
        assert.isFalse(days[1]!.available);
        assert.equal(days[1]!.reason, "full");
    });

    test("closed dates and non-delivery weekdays are listed but not bookable", ({ assert }) => {
        /** Fridays (5) off; 2026-12-06 closed. 2026-12-11 is a Friday. */
        const days = buildSlotCalendar(
            rules({ deliveryDays: [1, 2, 3, 4, 6, 7], closedDates: ["2026-12-06"], daysAhead: 7 }),
            WINDOWS,
            new Map(),
            tehran("2026-12-05T06:00"),
        );
        assert.equal(days.find((d) => d.date === "2026-12-06")!.reason, "closed");
        assert.equal(days.find((d) => d.date === "2026-12-11")!.reason, "no_delivery");
        assert.isTrue(days.find((d) => d.date === "2026-12-07")!.available);
    });

    test("surcharges add up per day and window", ({ assert }) => {
        /** Saturday (6) costs 50,000 extra. */
        const days = buildSlotCalendar(rules({ daySurcharges: { "6": 50_000 } }), WINDOWS, new Map(), tehran("2026-12-05T06:00"));
        const saturdayEvening = findSlot(days, "2026-12-05", 3)!;
        assert.equal(saturdayEvening.day.surcharge, 50_000);
        assert.equal(saturdayEvening.window.totalSurcharge, 200_000);
        assert.equal(findSlot(days, "2026-12-06", 3)!.window.totalSurcharge, 150_000);
        assert.equal(findSlot(days, "2026-12-06", 1)!.window.totalSurcharge, 0);
    });

    test("days_ahead is capped at 30", ({ assert }) => {
        const days = buildSlotCalendar(rules({ daysAhead: 400 }), WINDOWS, new Map(), tehran("2026-12-05T06:00"));
        assert.lengthOf(days, 30);
    });
});
