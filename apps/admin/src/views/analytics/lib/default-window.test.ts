import { describe, expect, it } from "vitest";

import { todayIn } from "./default-window";

describe("todayIn", () => {
    it("reads the calendar day in the given zone", () => {
        const d = todayIn("Asia/Tehran", new Date("2026-03-20T21:00:00Z"));
        expect([d.getFullYear(), d.getMonth() + 1, d.getDate()]).toEqual([2026, 3, 21]);
    });
});
