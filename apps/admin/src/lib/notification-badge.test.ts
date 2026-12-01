import { describe, expect, it } from "vitest";

import { BADGE_CAP, formatBadgeCount } from "./notification-badge";

describe("formatBadgeCount", () => {
    it.each([0, -3, Number.NaN])("shows no badge for %s", (count) => {
        expect(formatBadgeCount(count, "en")).toBeNull();
        expect(formatBadgeCount(count, "fa")).toBeNull();
    });

    it.each([
        [1, "1", "۱"],
        [BADGE_CAP, "9", "۹"],
        [BADGE_CAP + 1, "9+", "۹+"],
        [40, "9+", "۹+"],
        [1200, "9+", "۹+"],
    ])("renders %s as %s / %s", (count, en, fa) => {
        expect(formatBadgeCount(count, "en")).toBe(en);
        expect(formatBadgeCount(count, "fa")).toBe(fa);
    });
});
