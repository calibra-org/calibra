import { test } from "@japa/runner";

import { addCycle, addDays, billingToday, daysBetween, toIsoDate } from "#services/platform/billing_dates";

test.group("billing dates", () => {
    test("addCycle {from} + {cycle} = {expected}")
        .with([
            { from: "2026-01-31", cycle: "monthly" as const, expected: "2026-02-28" },
            { from: "2028-01-31", cycle: "monthly" as const, expected: "2028-02-29" },
            { from: "2026-03-15", cycle: "monthly" as const, expected: "2026-04-15" },
            { from: "2026-12-31", cycle: "monthly" as const, expected: "2027-01-31" },
            { from: "2026-05-10", cycle: "yearly" as const, expected: "2027-05-10" },
            { from: "2028-02-29", cycle: "yearly" as const, expected: "2029-02-28" },
        ])
        .run(({ assert }, row) => {
            assert.equal(addCycle(row.from, row.cycle), row.expected);
        });

    test("addDays and daysBetween are inverse", ({ assert }) => {
        assert.equal(addDays("2026-02-27", 3), "2026-03-02");
        assert.equal(addDays("2026-03-02", -3), "2026-02-27");
        assert.equal(daysBetween("2026-02-27", "2026-03-02"), 3);
        assert.equal(daysBetween("2026-03-02", "2026-02-27"), -3);
    });

    test("toIsoDate reads a driver Date by its local calendar components", ({ assert }) => {
        assert.equal(toIsoDate(new Date(2026, 0, 5)), "2026-01-05");
        assert.equal(toIsoDate("2026-01-05"), "2026-01-05");
        assert.isNull(toIsoDate(null));
    });

    test("billingToday honours the override and the zone", ({ assert }) => {
        assert.equal(billingToday("Asia/Tehran", "2026-06-01"), "2026-06-01");
        assert.match(billingToday("Asia/Tehran"), /^\d{4}-\d{2}-\d{2}$/);
    });
});
