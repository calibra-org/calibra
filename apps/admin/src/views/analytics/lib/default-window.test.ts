import { describe, expect, it } from "vitest";

import { monthToDate, todayIn } from "./default-window";

describe("monthToDate", () => {
    it("starts on 1 Azar 1405 (2026-11-22) under the Jalali calendar, not the Gregorian 1st", () => {
        expect(monthToDate("jalali", new Date("2026-11-28T12:00:00Z"))).toEqual({
            from: "2026-11-22",
            to: "2026-11-28T23:59:59.999Z",
        });
    });

    it("starts on the Gregorian 1st under the Gregorian calendar", () => {
        expect(monthToDate("gregorian", new Date("2026-11-28T12:00:00Z")).from).toBe("2026-11-01");
    });

    it("resolves today in Tehran, so 01:00 Tehran on 1 Azar is already the new Jalali month", () => {
        /** 2026-11-21T21:30Z is 01:00 on 2026-11-22 (1 Azar) in Tehran, while UTC still says 21 Nov (30 Aban). */
        expect(monthToDate("jalali", new Date("2026-11-21T21:30:00Z"))).toEqual({
            from: "2026-11-22",
            to: "2026-11-22T23:59:59.999Z",
        });
    });

    it("returns the same window for every moment of the same Tehran day (stable query key)", () => {
        const morning = monthToDate("jalali", new Date("2026-11-28T00:10:00Z"));
        const evening = monthToDate("jalali", new Date("2026-11-28T19:00:00Z"));
        expect(evening).toEqual(morning);
    });
});

describe("todayIn", () => {
    it("reads the calendar day in the given zone", () => {
        const d = todayIn("Asia/Tehran", new Date("2026-03-20T21:00:00Z"));
        expect([d.getFullYear(), d.getMonth() + 1, d.getDate()]).toEqual([2026, 3, 21]);
    });
});
