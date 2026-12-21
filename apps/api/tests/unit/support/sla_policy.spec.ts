import { test } from "@japa/runner";
import { toJalaali } from "@mohammadxali/jalaali-js";

import { IRANIAN_HOLIDAYS_1405_1406 } from "#services/support/iranian_holidays";
import { DEFAULT_BUSINESS_CALENDAR, TEHRAN_UTC_OFFSET_MINUTES, WEEKDAYS } from "#services/support/sla_calendar";
import {
    computeDues,
    defaultSlaMatrix,
    nextResponseDue,
    pausedMinutes,
    PLAN_TIER_SLA_MULTIPLIER,
    resolvePolicy,
    type SlaContext,
    slaState,
    warnAt,
} from "#services/support/sla_policy";
import { TICKET_PRIORITIES } from "#services/support/ticket_rules";

/**
 * SLA policy matrix and due-time maths (`docs/support.md` §4, owner decisions §7.2), plus the
 * seeded 1405–1406 holiday table.
 */

function t(local: string): Date {
    return new Date(`${local}:00+03:30`);
}

function local(date: Date): string {
    return new Date(date.getTime() + TEHRAN_UTC_OFFSET_MINUTES * 60_000).toISOString().slice(0, 16);
}

const ctx: SlaContext = { calendar: DEFAULT_BUSINESS_CALENDAR, holidays: [] };

test.group("Support SLA policy | default matrix (owner decisions)", () => {
    test("base plan first-response targets: urgent 1h, high 4h, normal 8h, low 16h", ({ assert }) => {
        const matrix = defaultSlaMatrix();
        const starter = Object.fromEntries(matrix.filter((p) => p.planTier === "starter").map((p) => [p.priority, p]));
        assert.equal(starter.urgent!.firstResponseMin, 60);
        assert.equal(starter.high!.firstResponseMin, 240);
        assert.equal(starter.normal!.firstResponseMin, 480);
        assert.equal(starter.low!.firstResponseMin, 960);
    });

    test("urgent runs on the calendar clock (24/7), the rest on business hours", ({ assert }) => {
        for (const policy of defaultSlaMatrix()) {
            assert.equal(
                policy.clock,
                policy.priority === "urgent" ? "calendar" : "business",
                `${policy.planTier}/${policy.priority}`,
            );
        }
    });

    test("higher plans are twice as fast on every target", ({ assert }) => {
        const matrix = defaultSlaMatrix();
        for (const tier of ["growth", "scale"]) {
            assert.equal(PLAN_TIER_SLA_MULTIPLIER[tier], 0.5);
            for (const priority of TICKET_PRIORITIES) {
                const base = matrix.find((p) => p.planTier === "starter" && p.priority === priority)!;
                const row = matrix.find((p) => p.planTier === tier && p.priority === priority)!;
                assert.equal(row.firstResponseMin * 2, base.firstResponseMin);
                assert.equal(row.nextResponseMin * 2, base.nextResponseMin);
                assert.equal(row.resolutionMin * 2, base.resolutionMin);
            }
        }
        assert.lengthOf(matrix, 3 * 4);
    });

    test("resolvePolicy falls back to the base plan, then to none", ({ assert }) => {
        const matrix = defaultSlaMatrix();
        assert.equal(resolvePolicy(matrix, "growth", "high")?.firstResponseMin, 120);
        assert.equal(resolvePolicy(matrix, "enterprise", "high")?.planTier, "starter");
        assert.equal(resolvePolicy(matrix, null, "low")?.firstResponseMin, 960);
        assert.isNull(resolvePolicy([], "starter", "low"));
    });
});

test.group("Support SLA policy | due times", () => {
    const matrix = defaultSlaMatrix();
    const high = resolvePolicy(matrix, "starter", "high")!;
    const urgent = resolvePolicy(matrix, "starter", "urgent")!;

    test("a high ticket on Wednesday afternoon is due Thursday then Saturday", ({ assert }) => {
        const dues = computeDues({ createdAt: t("2026-07-08T16:00"), policy: high, pausedMinutes: 0 }, ctx);
        /** 2h Wed + 2h Thu (9–11). */
        assert.equal(local(dues.firstResponseDueAt), "2026-07-09T11:00");
        /** 1080 business minutes: 120 Wed, 240 Thu, 540 Sat, 180 Sun. */
        assert.equal(local(dues.resolutionDueAt), "2026-07-12T12:00");
    });

    test("an urgent ticket counts wall-clock minutes, Friday night included", ({ assert }) => {
        const dues = computeDues({ createdAt: t("2026-07-10T23:30"), policy: urgent, pausedMinutes: 0 }, ctx);
        assert.equal(local(dues.firstResponseDueAt), "2026-07-11T00:30");
        assert.equal(local(dues.resolutionDueAt), "2026-07-11T07:30");
    });

    test("paused minutes push only the resolution due", ({ assert }) => {
        const plain = computeDues({ createdAt: t("2026-07-04T09:00"), policy: high, pausedMinutes: 0 }, ctx);
        const paused = computeDues({ createdAt: t("2026-07-04T09:00"), policy: high, pausedMinutes: 540 }, ctx);
        assert.equal(paused.firstResponseDueAt.getTime(), plain.firstResponseDueAt.getTime());
        assert.equal(local(plain.resolutionDueAt), "2026-07-05T18:00");
        assert.equal(local(paused.resolutionDueAt), "2026-07-06T18:00");
    });

    test("a priority change recomputes from the original creation time", ({ assert }) => {
        const created = t("2026-07-04T09:00");
        const asNormal = computeDues(
            { createdAt: created, policy: resolvePolicy(matrix, "starter", "normal")!, pausedMinutes: 0 },
            ctx,
        );
        const asHigh = computeDues({ createdAt: created, policy: high, pausedMinutes: 0 }, ctx);
        assert.equal(local(asNormal.firstResponseDueAt), "2026-07-04T17:00");
        assert.equal(local(asHigh.firstResponseDueAt), "2026-07-04T13:00");
    });

    test("next response, paused minutes and the 75% warning use the policy's clock", ({ assert }) => {
        assert.equal(local(nextResponseDue(t("2026-07-09T12:00"), high, ctx)), "2026-07-11T12:00");
        assert.equal(pausedMinutes(t("2026-07-09T12:00"), t("2026-07-11T10:00"), high, ctx), 60 + 60);
        assert.equal(pausedMinutes(t("2026-07-09T12:00"), t("2026-07-11T10:00"), urgent, ctx), 46 * 60);
        assert.equal(pausedMinutes(t("2026-07-09T12:00"), t("2026-07-11T10:00"), null, ctx), 120);
        assert.equal(local(warnAt(t("2026-07-04T09:00"), 240, "business", ctx)), "2026-07-04T12:00");
    });

    test("slaState", ({ assert }) => {
        const due = t("2026-07-04T13:00");
        const warn = t("2026-07-04T12:00");
        assert.equal(slaState(null, null, due), "none");
        assert.equal(slaState(due, warn, t("2026-07-04T11:59")), "ok");
        assert.equal(slaState(due, warn, t("2026-07-04T12:00")), "due_soon");
        assert.equal(slaState(due, warn, t("2026-07-04T13:00")), "breached");
    });
});

test.group("Support SLA policy | seeded holidays 1405–1406", () => {
    test("every fixed row is the Jalali date it claims", ({ assert }) => {
        for (const holiday of IRANIAN_HOLIDAYS_1405_1406) {
            const [gy, gm, gd] = holiday.date.split("-").map(Number);
            const j = toJalaali(gy!, gm!, gd!);
            assert.equal(`${j.jy}/${j.jm}/${j.jd}`, holiday.jalali, holiday.date);
        }
    });

    test("each year has the ten fixed Solar Hijri holidays", ({ assert }) => {
        for (const year of ["1405", "1406"]) {
            const fixed = IRANIAN_HOLIDAYS_1405_1406.filter((h) => h.kind === "fixed" && h.jalali.startsWith(`${year}/`)).map(
                (h) => h.jalali,
            );
            assert.deepEqual(fixed, [
                `${year}/1/1`,
                `${year}/1/2`,
                `${year}/1/3`,
                `${year}/1/4`,
                `${year}/1/12`,
                `${year}/1/13`,
                `${year}/3/14`,
                `${year}/3/15`,
                `${year}/11/22`,
                `${year}/12/29`,
            ]);
        }
    });

    test("each year carries the lunar holidays, rows are sorted and (date, title) is unique", ({ assert }) => {
        for (const year of ["1405", "1406"]) {
            const lunar = IRANIAN_HOLIDAYS_1405_1406.filter((h) => h.kind === "lunar" && h.jalali.startsWith(`${year}/`));
            assert.isAtLeast(lunar.length, 16, year);
        }
        const keys = IRANIAN_HOLIDAYS_1405_1406.map((h) => `${h.date}|${h.title}`);
        assert.equal(new Set(keys).size, keys.length);
        const dates = IRANIAN_HOLIDAYS_1405_1406.map((h) => h.date);
        assert.deepEqual(dates, [...dates].sort());
    });

    test("the default week is Sat–Wed 9–18, Thu 9–13, Fri off", ({ assert }) => {
        assert.deepEqual([...WEEKDAYS], ["sat", "sun", "mon", "tue", "wed", "thu", "fri"]);
        for (const day of ["sat", "sun", "mon", "tue", "wed"] as const) {
            assert.deepEqual(DEFAULT_BUSINESS_CALENDAR.weekly[day], [{ start: "09:00", end: "18:00" }]);
        }
        assert.deepEqual(DEFAULT_BUSINESS_CALENDAR.weekly.thu, [{ start: "09:00", end: "13:00" }]);
        assert.deepEqual(DEFAULT_BUSINESS_CALENDAR.weekly.fri, []);
    });
});
