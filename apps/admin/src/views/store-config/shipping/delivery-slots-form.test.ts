import { describe, expect, it } from "vitest";

import type { AdminDeliverySlotConfig } from "#/lib/queries/shipping";

import { draftFromConfig, draftToPayload, newWindow, reorderWindows, validateDraft } from "./delivery-slots-form";

const CONFIG: AdminDeliverySlotConfig = {
    shipping_method_id: 3,
    timezone: "Asia/Tehran",
    configured: true,
    enabled: true,
    delivery_days: [1, 2, 6, 7],
    lead_time_minutes: 120,
    same_day_cutoff: "12:00",
    days_ahead: 7,
    day_surcharges: { "6": 30_000 },
    closed_dates: ["2026-12-20"],
    windows: [
        { id: 11, starts_at: "09:00", ends_at: "13:00", capacity: 20, surcharge: 0, position: 0 },
        { id: 12, starts_at: "17:00", ends_at: "22:00", capacity: null, surcharge: 120_000, position: 1 },
    ],
    updated_at: null,
};

describe("delivery slots form", () => {
    it("round-trips the API document into the PUT payload", () => {
        expect(draftToPayload(draftFromConfig(CONFIG))).toEqual({
            enabled: true,
            delivery_days: [1, 2, 6, 7],
            lead_time_minutes: 120,
            same_day_cutoff: "12:00",
            days_ahead: 7,
            day_surcharges: { "6": 30_000 },
            closed_dates: ["2026-12-20"],
            windows: [
                { id: 11, starts_at: "09:00", ends_at: "13:00", capacity: 20, surcharge: 0 },
                { id: 12, starts_at: "17:00", ends_at: "22:00", capacity: null, surcharge: 120_000 },
            ],
        });
    });

    it("a reorder changes the payload's window order (the stored display order)", () => {
        const draft = draftFromConfig(CONFIG);
        const reordered = reorderWindows(draft.windows, ["w-12", "w-11"]);
        expect(draftToPayload({ ...draft, windows: reordered }).windows.map((w) => w.id)).toEqual([12, 11]);
    });

    it("a new window starts where the last ends and is sent without an id", () => {
        const draft = draftFromConfig(CONFIG);
        const added = newWindow(draft.windows);
        expect(added).toMatchObject({ id: null, startsAt: "22:00", endsAt: "24:00" });
        const payload = draftToPayload({ ...draft, windows: [...draft.windows, added] });
        expect(payload.windows[2]).toEqual({ starts_at: "22:00", ends_at: "24:00", capacity: null, surcharge: 0 });
    });

    it("drops zero weekday surcharges, clamps days ahead and sorts days + dates", () => {
        const draft = {
            ...draftFromConfig(CONFIG),
            deliveryDays: [7, 1],
            daySurcharges: { "6": 0, "7": 10_000 },
            closedDates: ["2026-12-30", "2026-12-01"],
            daysAhead: 90,
        };
        const payload = draftToPayload(draft);
        expect(payload.delivery_days).toEqual([1, 7]);
        expect(payload.day_surcharges).toEqual({ "7": 10_000 });
        expect(payload.closed_dates).toEqual(["2026-12-01", "2026-12-30"]);
        expect(payload.days_ahead).toBe(30);
    });

    it("flags inverted and overlapping windows and an empty enabled calendar", () => {
        const draft = draftFromConfig(CONFIG);
        const inverted = { ...draft, windows: [{ ...draft.windows[0]!, startsAt: "13:00", endsAt: "09:00" }] };
        expect(validateDraft(inverted)).toEqual({ "w-11": "endBeforeStart" });

        const overlapping = { ...draft, windows: [draft.windows[0]!, { ...draft.windows[1]!, startsAt: "12:00" }] };
        expect(validateDraft(overlapping)).toEqual({ "w-12": "overlap" });

        expect(validateDraft({ ...draft, windows: [] })).toEqual({ form: "windowsRequired" });
        expect(validateDraft({ ...draft, enabled: false, windows: [] })).toEqual({});
        expect(validateDraft({ ...draft, deliveryDays: [] })).toEqual({ form: "daysRequired" });
        expect(validateDraft(draft)).toEqual({});
    });
});
