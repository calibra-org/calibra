import { test } from "@japa/runner";

import { incidentBroadcastText } from "#services/support/console_incidents";
import { macroActions, replyMoment } from "#services/support/console_ticket_service";
import { savedFilters } from "#services/support/console_tickets";
import { pausedOnClock } from "#services/support/sla_service";
import { pendingBreaches } from "#services/support/support_jobs";
import { csatScore, deflectionOf, percentile, spread, tehranDay, tehranSlot } from "#services/support/support_reports";
import { errorsUrl } from "#services/support/ticket_context";

/** The console's pure helpers: report maths, breach detection, macro actions, saved filters, links. */
test.group("Support console helpers", () => {
    test("a public reply's moment: solved, waiting on the shop, or a plain reply", ({ assert }) => {
        assert.equal(replyMoment({ to: "solved", changed: true }), "solved");
        assert.equal(replyMoment({ to: "awaiting_customer", changed: true }), "awaiting_you");
        assert.equal(replyMoment({ to: "awaiting_customer", changed: false }), "replied");
        assert.equal(replyMoment({ to: "on_hold", changed: true }), "replied");
    });

    test("paused minutes are read on the policy's clock", ({ assert }) => {
        const ticket = { slaPausedMinutes: 120, slaPausedCalendarMinutes: 2880 };
        assert.equal(pausedOnClock(ticket, { clock: "calendar" }), 2880);
        assert.equal(pausedOnClock(ticket, { clock: "business" }), 120);
        assert.equal(pausedOnClock(ticket, null), 120);
    });

    test("percentile and spread use nearest rank; empty is null", ({ assert }) => {
        assert.isNull(percentile([], 0.5));
        assert.equal(percentile([1, 2, 3, 4], 0.5), 2);
        assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9), 9);
        assert.deepEqual(spread([30, 10, 20]), { p50: 20, p90: 30, n: 3 });
    });

    test("CSAT is %great minus %unhappy; deflection over deflected + tickets", ({ assert }) => {
        assert.isNull(csatScore([]));
        assert.equal(csatScore([3, 3, 2, 1]), 25);
        assert.equal(csatScore([1]), -100);
        assert.deepEqual(deflectionOf(1, 3), { deflected: 1, tickets: 3, rate: 25 });
        assert.isNull(deflectionOf(0, 0).rate);
    });

    test("Tehran day and Saturday-first slot", ({ assert }) => {
        const fridayNightUtc = new Date("2026-12-18T21:00:00Z");
        assert.equal(tehranDay(fridayNightUtc), "2026-12-19");
        assert.deepEqual(tehranSlot(fridayNightUtc), { weekday: 0, hour: 0 });
        assert.deepEqual(tehranSlot(new Date("2026-12-18T08:00:00Z")), { weekday: 6, hour: 11 });
    });

    test("pending breaches: once per target, a new next-response target counts again, paused resolution waits", ({ assert }) => {
        const now = new Date("2026-12-20T10:00:00Z");
        const before = new Date("2026-12-20T09:00:00Z");
        const base = {
            firstRespondedAt: null,
            firstResponseDueAt: before,
            nextResponseDueAt: null,
            resolutionDueAt: null,
            slaFirstBreachedAt: null,
            slaNextBreachedAt: null,
            slaResolutionBreachedAt: null,
            slaPausedSince: null,
        };
        assert.deepEqual(pendingBreaches(base, now), ["first"]);
        assert.deepEqual(pendingBreaches({ ...base, slaFirstBreachedAt: before }, now), []);
        assert.deepEqual(pendingBreaches({ ...base, firstRespondedAt: before }, now), []);
        assert.deepEqual(
            pendingBreaches(
                {
                    ...base,
                    firstRespondedAt: before,
                    nextResponseDueAt: before,
                    slaNextBreachedAt: new Date("2026-12-19T00:00:00Z"),
                },
                now,
            ),
            ["next"],
        );
        assert.deepEqual(
            pendingBreaches({ ...base, firstRespondedAt: before, nextResponseDueAt: before, slaNextBreachedAt: now }, now),
            [],
        );
        assert.deepEqual(
            pendingBreaches({ ...base, firstRespondedAt: before, resolutionDueAt: before, slaPausedSince: before }, now),
            [],
        );
    });

    test("macro actions drop unknown and unsettable values", ({ assert }) => {
        assert.deepEqual(macroActions({ status: "closed", priority: "urgent", tags: ["A", 1, "a"], team: "", x: 1 }), {
            priority: "urgent",
            tags: ["a"],
        });
        assert.deepEqual(macroActions(null), {});
        assert.deepEqual(macroActions({ status: "solved", team: "billing" }), { status: "solved", team: "billing" });
    });

    test("saved filters keep known keys and valid values only", ({ assert }) => {
        assert.deepEqual(savedFilters({ status: ["open", 3], assignee: "me", sla: "late", spam: true, other: 1 }), {
            status: ["open"],
            assignee: "me",
            spam: true,
        });
        assert.deepEqual(savedFilters("nope"), {});
    });

    test("incident broadcast text and the error tracker link", ({ assert }) => {
        assert.equal(incidentBroadcastText("کندی درگاه", "monitoring", ""), "به‌روزرسانی اختلال «کندی درگاه»: در حال پایش");
        assert.include(incidentBroadcastText("کندی درگاه", "resolved", " برطرف شد. "), "\n\nبرطرف شد.");
        assert.equal(errorsUrl("https://key@errors.example.test/3"), "https://errors.example.test/");
        assert.isNull(errorsUrl("not a url"));
        assert.isNull(errorsUrl(undefined));
    });
});
