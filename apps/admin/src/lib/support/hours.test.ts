import { describe, expect, it } from "vitest";

import { clockLabel, hoursRuns } from "./hours";

const DAY = [{ start: "09:00", end: "17:00" }];

/** The published hours in words, grouped into runs of days (`docs/support.md` §1 rule 4). */
describe("hoursRuns", () => {
    it("groups Saturday to Wednesday and keeps Thursday's half day apart", () => {
        const weekly = { sat: DAY, sun: DAY, mon: DAY, tue: DAY, wed: DAY, thu: [{ start: "09:00", end: "13:00" }], fri: [] };
        expect(hoursRuns(weekly)).toEqual([
            { from: "sat", to: "wed", windows: DAY },
            { from: "thu", to: "thu", windows: [{ start: "09:00", end: "13:00" }] },
        ]);
    });

    it("does not join runs across a closed day", () => {
        const weekly = { sat: DAY, sun: [], mon: DAY };
        expect(hoursRuns(weekly).map((run) => [run.from, run.to])).toEqual([
            ["sat", "sat"],
            ["mon", "mon"],
        ]);
    });

    it("is empty for a week without hours", () => {
        expect(hoursRuns({})).toEqual([]);
    });
});

describe("clockLabel", () => {
    it("drops the leading zero and localizes digits", () => {
        expect(clockLabel("09:00", "en")).toBe("9:00");
        expect(clockLabel("17:30", "fa")).toBe("۱۷:۳۰");
    });
});
