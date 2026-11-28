/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import { parseColumnPrefs } from "./column-prefs";
import { formatRelativeTime, pageRange } from "./format";

const DEFAULTS = { domain: false, storage: false };

describe("column prefs", () => {
    it("falls back to the defaults for missing or corrupt storage", () => {
        expect(parseColumnPrefs(null, DEFAULTS)).toEqual(DEFAULTS);
        expect(parseColumnPrefs("{not json", DEFAULTS)).toEqual(DEFAULTS);
    });

    it("keeps known boolean keys only", () => {
        expect(parseColumnPrefs('{"domain":true,"storage":"yes","extra":true}', DEFAULTS)).toEqual({
            domain: true,
            storage: false,
        });
    });
});

describe("pager + relative time", () => {
    it("labels the visible range", () => {
        expect(pageRange(1, 20, 140, "en")).toEqual({ from: "1", to: "20", total: "140" });
        expect(pageRange(7, 20, 140, "en")).toEqual({ from: "121", to: "140", total: "140" });
        expect(pageRange(1, 20, 0, "en")).toEqual({ from: "0", to: "0", total: "0" });
        expect(pageRange(2, 25, 30, "fa")).toEqual({ from: "۲۶", to: "۳۰", total: "۳۰" });
    });

    it("picks the coarsest unit", () => {
        const now = new Date("2026-11-28T12:00:00Z");
        expect(formatRelativeTime("2026-11-28T11:59:40Z", "en", now)).toBe("this minute");
        expect(formatRelativeTime("2026-11-28T11:55:00Z", "en", now)).toBe("5 minutes ago");
        expect(formatRelativeTime("2026-11-28T09:00:00Z", "en", now)).toBe("3 hours ago");
        expect(formatRelativeTime("2026-11-25T12:00:00Z", "en", now)).toBe("3 days ago");
        expect(formatRelativeTime(null, "en", now)).toBe("—");
    });
});
