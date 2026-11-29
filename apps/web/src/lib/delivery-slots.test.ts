import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { dayCardLabel, dayPrice, firstAvailableDay, reasonKey, type SlotDay, windowLabel } from "#/lib/delivery-slots";

function day(date: string, windows: Array<Partial<SlotDay["windows"][number]>>, extra: Partial<SlotDay> = {}): SlotDay {
    return {
        date,
        weekday: 7,
        available: windows.some((w) => w.available !== false),
        reason: null,
        surcharge: 0,
        windows: windows.map((w, i) => ({
            id: i + 1,
            starts_at: "09:00",
            ends_at: "13:00",
            available: true,
            reason: null,
            remaining: null,
            surcharge: 0,
            total_surcharge: 0,
            ...w,
        })),
        ...extra,
    };
}

describe("delivery slot rendering", () => {
    it("day cards use the Jalali calendar in Persian and Gregorian in English", () => {
        const fa = dayCardLabel("2026-12-06", "fa");
        assert.equal(fa.weekday, "یکشنبه");
        assert.match(fa.dayMonth, /۱۵ آذر/);
        const en = dayCardLabel("2026-12-06", "en");
        assert.equal(en.weekday, "Sun");
        assert.equal(en.dayMonth, "Dec 6");
    });

    it("the calendar day never shifts with the viewer's timezone", () => {
        /** 23:30 Tehran on the 5th is still the 5th. */
        assert.match(dayCardLabel("2026-12-05", "en").dayMonth, /Dec 5/);
    });

    it("windows read like Digikala's in Persian", () => {
        assert.equal(windowLabel("09:00", "13:00", "fa"), "ساعت ۹ تا ۱۳");
        assert.equal(windowLabel("17:30", "22:00", "fa"), "ساعت ۱۷:۳۰ تا ۲۲");
        assert.equal(windowLabel("09:00", "13:00", "en"), "9:00–13:00");
    });

    it("a day's price is the base plus its cheapest bookable surcharge", () => {
        const sunday = day("2026-12-06", [
            { total_surcharge: 40_000 },
            { total_surcharge: 0, available: false, reason: "full" },
            { total_surcharge: 190_000 },
        ]);
        assert.equal(dayPrice(sunday, 500_000), 540_000);
        assert.equal(dayPrice(day("2026-12-07", [{ available: false, reason: "closed" }]), 500_000), null);
    });

    it("maps every unavailable reason to a message key", () => {
        assert.equal(reasonKey("no_delivery"), "noDelivery");
        assert.equal(reasonKey("too_soon"), "tooSoon");
        assert.equal(reasonKey("full"), "full");
        assert.equal(reasonKey(null), "unavailable");
    });

    it("opens on the first bookable day", () => {
        const days = [
            day("2026-12-05", [{ available: false, reason: "cutoff" }], { available: false, reason: "cutoff" }),
            day("2026-12-06", [{}]),
        ];
        assert.equal(firstAvailableDay(days)?.date, "2026-12-06");
    });
});
