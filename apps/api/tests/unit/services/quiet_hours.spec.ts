import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { QUIET_HOURS_DEFAULTS, QUIET_HOURS_TIMEZONE, quietHoursRelease } from "#services/messaging/quiet_hours";
import { TEMPLATES } from "#services/messaging/templates";

/** A Tehran wall-clock instant. */
function tehran(iso: string): DateTime {
    return DateTime.fromISO(iso, { zone: QUIET_HOURS_TIMEZONE });
}

function releaseIso(nowIso: string, config = QUIET_HOURS_DEFAULTS): string | null {
    return quietHoursRelease(tehran(nowIso), config)?.setZone(QUIET_HOURS_TIMEZONE).toISO({ suppressMilliseconds: true }) ?? null;
}

test.group("Quiet hours / Iran time zone", () => {
    test("Asia/Tehran is a fixed UTC+03:30 (DST abolished in 2022)", ({ assert }) => {
        for (const day of ["2026-01-15", "2026-03-21", "2026-06-21", "2026-09-22", "2027-07-01"]) {
            assert.equal(tehran(`${day}T12:00`).offset, 210, day);
        }
        /** The last Iranian DST period (2022) still shows the historical +04:30 — tzdata is current. */
        assert.equal(tehran("2022-06-01T12:00").offset, 270);
    });

    test("the release instant is expressed in UTC", ({ assert }) => {
        const release = quietHoursRelease(tehran("2026-06-21T23:00"), QUIET_HOURS_DEFAULTS);
        assert.equal(release?.toUTC().toISO(), "2026-06-22T04:30:00.000Z");
    });
});

test.group("Quiet hours / window crossing midnight (22:00–08:00)", () => {
    for (const [now, expected] of [
        ["2026-06-21T21:59", null],
        ["2026-06-21T22:00", "2026-06-22T08:00:00+03:30"],
        ["2026-06-21T23:30", "2026-06-22T08:00:00+03:30"],
        ["2026-06-21T23:59", "2026-06-22T08:00:00+03:30"],
        ["2026-06-22T00:00", "2026-06-22T08:00:00+03:30"],
        ["2026-06-22T03:00", "2026-06-22T08:00:00+03:30"],
        ["2026-06-22T07:59", "2026-06-22T08:00:00+03:30"],
        ["2026-06-22T08:00", null],
        ["2026-06-22T12:00", null],
        ["2026-12-31T23:15", "2027-01-01T08:00:00+03:30"],
        ["2026-03-20T22:30", "2026-03-21T08:00:00+03:30"],
    ] as const) {
        test(`${now} → ${expected ?? "send now"}`, ({ assert }) => {
            assert.equal(releaseIso(now), expected);
        });
    }
});

test.group("Quiet hours / same-day window and edge configs", () => {
    const afternoon = { enabled: true, start: "13:00", end: "16:30" };
    for (const [now, expected] of [
        ["2026-06-21T12:59", null],
        ["2026-06-21T13:00", "2026-06-21T16:30:00+03:30"],
        ["2026-06-21T16:29", "2026-06-21T16:30:00+03:30"],
        ["2026-06-21T16:30", null],
    ] as const) {
        test(`13:00–16:30 at ${now} → ${expected ?? "send now"}`, ({ assert }) => {
            assert.equal(releaseIso(now, afternoon), expected);
        });
    }

    test("disabled never holds", ({ assert }) => {
        assert.isNull(releaseIso("2026-06-21T23:00", { ...QUIET_HOURS_DEFAULTS, enabled: false }));
    });

    test("start == end never holds", ({ assert }) => {
        assert.isNull(releaseIso("2026-06-21T08:00", { enabled: true, start: "08:00", end: "08:00" }));
    });

    test("malformed times never hold", ({ assert }) => {
        assert.isNull(releaseIso("2026-06-21T23:00", { enabled: true, start: "25:00", end: "08:00" }));
        assert.isNull(releaseIso("2026-06-21T23:00", { enabled: true, start: "22:00", end: "8" }));
    });

    test("a UTC instant is read in Tehran time, not server time", ({ assert }) => {
        /** 19:00Z = 22:30 Tehran → inside the default window. */
        const release = quietHoursRelease(DateTime.fromISO("2026-06-21T19:00:00Z"), QUIET_HOURS_DEFAULTS);
        assert.equal(release?.toUTC().toISO(), "2026-06-22T04:30:00.000Z");
        /** 04:30Z = 08:00 Tehran → released, send now. */
        assert.isNull(quietHoursRelease(DateTime.fromISO("2026-06-22T04:30:00Z"), QUIET_HOURS_DEFAULTS));
    });
});

test.group("Quiet hours / which messages may be held", () => {
    test("security and transactional-critical templates are never held", ({ assert }) => {
        for (const type of ["otp", "password_reset", "account_invite"] as const) {
            assert.isFalse(TEMPLATES[type].holdInQuietHours, type);
        }
    });

    test("order updates and owner alerts are held", ({ assert }) => {
        for (const type of [
            "order_placed",
            "order_paid",
            "order_shipped",
            "order_cancelled",
            "order_refunded",
            "owner_new_order",
        ] as const) {
            assert.isTrue(TEMPLATES[type].holdInQuietHours, type);
        }
    });
});
