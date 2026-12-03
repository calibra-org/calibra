import { describe, expect, it } from "vitest";

import { activityDayLabel, groupActivityByDay, resolveReason, sortActivity } from "./activity";

const NOW = new Date(2026, 11, 2, 15, 0, 0);

describe("sortActivity", () => {
    it("puts the newest first and breaks equal timestamps by id, descending", () => {
        const at = new Date(2026, 11, 2, 10, 0).toISOString();
        const items = [
            { id: 3, at },
            { id: 9, at: new Date(2026, 11, 1, 10, 0).toISOString() },
            { id: 12, at },
            { id: 4, at: new Date(2026, 11, 2, 11, 0).toISOString() },
        ];
        expect(sortActivity(items).map((item) => item.id)).toEqual([4, 12, 3, 9]);
    });

    it("is stable across calls and does not mutate its input", () => {
        const at = NOW.toISOString();
        const items = [
            { id: "b", at },
            { id: "a", at },
        ];
        expect(sortActivity(items).map((item) => item.id)).toEqual(["b", "a"]);
        expect(sortActivity(sortActivity(items)).map((item) => item.id)).toEqual(["b", "a"]);
        expect(items.map((item) => item.id)).toEqual(["b", "a"]);
    });
});

describe("groupActivityByDay", () => {
    it("groups under today / yesterday / dated headers, newest day first", () => {
        const days = groupActivityByDay(
            [
                { id: 1, at: new Date(2026, 10, 20, 9, 0).toISOString() },
                { id: 2, at: new Date(2026, 11, 1, 9, 0).toISOString() },
                { id: 3, at: new Date(2026, 11, 2, 9, 0).toISOString() },
                { id: 4, at: new Date(2026, 11, 2, 12, 0).toISOString() },
            ],
            "en",
            NOW,
        );
        expect(days.map((day) => day.items.map((item) => item.id))).toEqual([[4, 3], [2], [1]]);
        expect(days[0]?.label).toBe("today");
        expect(days[1]?.label).toBe("yesterday");
        expect(days[2]?.label).toMatch(/November 20/);
    });

    it("labels in Persian under fa", () => {
        expect(activityDayLabel(new Date(2026, 11, 2, 1, 0).toISOString(), "fa", NOW)).toBe("امروز");
        expect(activityDayLabel(new Date(2026, 11, 1, 23, 0).toISOString(), "fa", NOW)).toBe("دیروز");
        expect(activityDayLabel(new Date(2026, 10, 30, 9, 0).toISOString(), "fa", NOW)).toMatch(/آذر/);
    });
});

describe("resolveReason", () => {
    const table = { "checkout.submit": "reasons.checkoutSubmit", payment_verified: "reasons.paymentVerified" };

    it("maps a known code to its message key", () => {
        expect(resolveReason("checkout.submit", table)).toEqual({ key: "reasons.checkoutSubmit", known: true });
    });

    it("never returns an unknown code as the text, but keeps it for a title", () => {
        expect(resolveReason("payment.cod.no_redirect", table)).toEqual({
            key: null,
            known: false,
            code: "payment.cod.no_redirect",
        });
        expect(resolveReason(null, table)).toEqual({ key: null, known: false, code: "" });
    });

    it("ignores inherited object keys", () => {
        expect(resolveReason("toString", table).known).toBe(false);
    });
});
