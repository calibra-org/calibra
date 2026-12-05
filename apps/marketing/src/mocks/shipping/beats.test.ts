import { describe, expect, it } from "vitest";

import { SCRIPT_MAX_MS } from "#/lib/in-view-script";
import { slotWindows } from "#/mocks/demo-shop";

import { SHIPPING_BEATS, WINDOW_RISE_MS, WINDOW_STAGGER_MS } from "./beats";

describe("shipping script", () => {
    it("picks the day before its windows re-enter, books one, then the SMS goes out and is delivered", () => {
        expect(SHIPPING_BEATS.map((beat) => beat.step)).toEqual(["day", "windows", "pick", "sms", "delivered"]);
        const times = SHIPPING_BEATS.map((beat) => beat.at);
        expect(times).toEqual([...times].sort((a, b) => a - b));
    });

    it("has every window in before one is booked, and ends inside five seconds", () => {
        const at = (step: string) => SHIPPING_BEATS.find((beat) => beat.step === step)?.at ?? 0;
        expect(at("windows") + (slotWindows.length - 1) * WINDOW_STAGGER_MS + WINDOW_RISE_MS).toBeLessThan(at("pick"));
        expect(at("delivered") + 300).toBeLessThan(SCRIPT_MAX_MS);
    });
});
