import { describe, expect, it } from "vitest";

import { defaultPublishTime, pendingTime } from "./publish-zone";

describe("pendingTime", () => {
    const scheduled = "2099-01-02T08:00:00Z";

    it("follows the saved schedule until something is picked", () => {
        expect(pendingTime(null, null)).toEqual({ when: "now", at: null });
        expect(pendingTime(null, scheduled)).toEqual({ when: "later", at: scheduled });
    });

    it("«همین حالا» on a scheduled post wins over the saved time", () => {
        expect(pendingTime({ when: "now" }, scheduled)).toEqual({ when: "now", at: null });
    });

    it("keeps the time last entered, a past one included, instead of an earlier valid pick", () => {
        const past = "2020-01-01T08:00:00Z";
        expect(pendingTime({ when: "later", at: past }, scheduled)).toEqual({ when: "later", at: past });
        expect(pendingTime({ when: "later", at: null }, scheduled)).toEqual({ when: "later", at: null });
    });
});

describe("defaultPublishTime", () => {
    /** 10:20 in Tehran (UTC+3:30). */
    const now = new Date("2026-12-19T06:50:00Z");

    it("starts today at the next full hour, another day at 09:00", () => {
        expect(defaultPublishTime("2026-12-19", now)).toBe("11:00");
        expect(defaultPublishTime("2026-12-20", now)).toBe("09:00");
    });

    it("never rolls past midnight", () => {
        expect(defaultPublishTime("2026-12-19", new Date("2026-12-19T20:00:00Z"))).toBe("23:59");
    });
});
