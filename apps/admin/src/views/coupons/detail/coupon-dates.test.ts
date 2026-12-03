import { describe, expect, it } from "vitest";

import { couponDatePatch, couponDateToIso, isoToCouponDate, tehranToday } from "./coupon-dates";

describe("coupon dates in Asia/Tehran", () => {
    it("stores an expiry as the last instant of its Tehran day", () => {
        expect(couponDateToIso("2026-12-09", "end")).toBe("2026-12-09T20:29:59.999Z");
    });

    it("stores a start as the first instant of its Tehran day (20:30 UTC the day before)", () => {
        expect(couponDateToIso("2026-12-09", "start")).toBe("2026-12-08T20:30:00.000Z");
    });

    it("clears with an empty day and rejects malformed ones", () => {
        expect(couponDateToIso("", "end")).toBeNull();
        expect(couponDateToIso("9 Azar", "end")).toBeNull();
    });

    it("derives the shown day in Tehran, across the 20:30 UTC edge", () => {
        expect(isoToCouponDate("2026-12-09T20:29:59.999Z")).toBe("2026-12-09");
        expect(isoToCouponDate("2026-12-09T20:30:00.000Z")).toBe("2026-12-10");
        expect(isoToCouponDate("2026-12-09T00:00:00.000Z")).toBe("2026-12-09");
        expect(isoToCouponDate(null)).toBe("");
        expect(isoToCouponDate("not a date")).toBe("");
    });

    it("round-trips its own instants", () => {
        for (const day of ["2026-01-01", "2026-03-21", "2026-12-31"]) {
            expect(isoToCouponDate(couponDateToIso(day, "start"))).toBe(day);
            expect(isoToCouponDate(couponDateToIso(day, "end"))).toBe(day);
        }
    });

    it("never sends an unchanged day, so a saved …T14:47:48Z stays as it was", () => {
        const saved = "2026-12-09T14:47:48Z";
        expect(couponDatePatch(saved, isoToCouponDate(saved), "end")).toBeUndefined();
        expect(couponDatePatch(saved, "2026-12-10", "end")).toBe("2026-12-10T20:29:59.999Z");
        expect(couponDatePatch(saved, "", "end")).toBeNull();
        expect(couponDatePatch(null, "", "start")).toBeUndefined();
    });

    it("knows today in Tehran even when UTC is still on yesterday", () => {
        expect(tehranToday(new Date("2026-12-09T21:00:00Z"))).toBe("2026-12-10");
    });
});
