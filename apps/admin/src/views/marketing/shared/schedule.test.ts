import { describe, expect, it } from "vitest";

import { defaultWindow, isInvertedWindow, isoToSchedule, previewDiscount, scheduleToIso } from "./schedule";

describe("marketing schedule fields", () => {
    it("round-trips an instant through the shop's (Tehran) day + time fields, whatever the browser zone", () => {
        const field = isoToSchedule("2026-11-30T11:00:00.000Z");
        expect(field).toEqual({ date: "2026-11-30", time: "14:30" });
        expect(scheduleToIso(field)).toBe("2026-11-30T11:00:00.000Z");
        expect(isoToSchedule("2026-11-30T21:00:00Z")).toEqual({ date: "2026-12-01", time: "00:30" });
    });

    it("treats a missing time as the start of the day and a missing day as no bound", () => {
        expect(scheduleToIso({ date: "2026-12-01", time: "" })).toBe("2026-11-30T20:30:00.000Z");
        expect(scheduleToIso({ date: "", time: "10:00" })).toBeNull();
        expect(isoToSchedule(null)).toEqual({ date: "", time: "" });
    });

    it("flags an end that is not after the start", () => {
        expect(isInvertedWindow({ date: "2026-12-01", time: "10:00" }, { date: "2026-12-01", time: "10:00" })).toBe(true);
        expect(isInvertedWindow({ date: "2026-12-01", time: "10:00" }, { date: "2026-12-02", time: "00:00" })).toBe(false);
        expect(isInvertedWindow({ date: "", time: "" }, { date: "2026-12-01", time: "" })).toBe(false);
    });

    it("defaults a new deal to now → the shop's next midnight", () => {
        const { start, end } = defaultWindow(new Date("2026-11-30T05:45:00Z"));
        expect(start).toEqual({ date: "2026-11-30", time: "09:15" });
        expect(end).toEqual({ date: "2026-12-01", time: "00:00" });
        /** 22:00Z is already the next day in Tehran. */
        expect(defaultWindow(new Date("2026-11-30T22:00:00Z")).end).toEqual({ date: "2026-12-02", time: "00:00" });
    });

    it("previews the discount only when the price is below regular", () => {
        expect(previewDiscount(12_345_000, 9_870_000)).toBe(20);
        expect(previewDiscount(1_000_000, 1_000_000)).toBeNull();
        expect(previewDiscount(null, 500_000)).toBeNull();
    });
});
