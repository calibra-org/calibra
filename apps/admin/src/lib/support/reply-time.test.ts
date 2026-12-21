import { describe, expect, it } from "vitest";

import { durationParts, replyMoment, tehranDayDiff } from "./reply-time";

/** «پاسخ اول تا یکشنبه ساعت ۱۱:۰۰» on Tehran's clock (`docs/support.md` §2 step 11). */
describe("tehranDayDiff", () => {
    it("counts Tehran days, not UTC days", () => {
        /** 21:00 UTC on 20 Dec is 00:30 on 21 Dec in Tehran (UTC+3:30). */
        const now = new Date("2026-12-20T19:00:00Z");
        expect(tehranDayDiff(new Date("2026-12-20T21:00:00Z"), now)).toBe(1);
        expect(tehranDayDiff(new Date("2026-12-20T20:00:00Z"), now)).toBe(0);
    });
});

describe("replyMoment", () => {
    const now = new Date("2026-12-21T06:00:00Z");

    it("says today and tomorrow with a 24-hour Tehran time", () => {
        expect(replyMoment("2026-12-21T07:30:00Z", now, "en")).toEqual({ day: { kind: "today" }, time: "11:00" });
        expect(replyMoment("2026-12-22T07:30:00Z", now, "en").day).toEqual({ kind: "tomorrow" });
    });

    it("names the weekday within the week and the date beyond it", () => {
        expect(replyMoment("2026-12-24T07:30:00Z", now, "en").day).toEqual({ kind: "weekday", name: "Thursday" });
        expect(replyMoment("2027-01-05T07:30:00Z", now, "en").day.kind).toBe("date");
    });

    it("writes Persian digits for fa", () => {
        expect(replyMoment("2026-12-21T07:30:00Z", now, "fa").time).toBe("۱۱:۰۰");
    });

    it("treats a past moment as today (an overdue promise is still today's)", () => {
        expect(replyMoment("2026-12-20T07:30:00Z", now, "en").day).toEqual({ kind: "today" });
    });
});

describe("durationParts", () => {
    it.each([
        [0, { unit: "minutes", value: 1 }],
        [60, { unit: "minutes", value: 60 }],
        [89, { unit: "minutes", value: 89 }],
        [90, { unit: "hours", value: 2 }],
        [240, { unit: "hours", value: 4 }],
        [47 * 60, { unit: "hours", value: 47 }],
        [48 * 60, { unit: "days", value: 2 }],
    ])("%i minutes → %j", (minutes, parts) => {
        expect(durationParts(minutes)).toEqual(parts);
    });
});
