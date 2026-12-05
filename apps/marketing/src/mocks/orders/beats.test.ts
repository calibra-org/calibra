import { describe, expect, it } from "vitest";

import { SCRIPT_MAX_MS } from "#/lib/in-view-script";

import { ORDERS_BEATS, REFUND_COUNT_MS } from "./beats";

describe("orders script", () => {
    it("plays in order and has finished counting inside five seconds", () => {
        const times = ORDERS_BEATS.map((beat) => beat.at);
        expect(times).toEqual([...times].sort((a, b) => a - b));
        expect(Math.max(...times) + REFUND_COUNT_MS).toBeLessThan(SCRIPT_MAX_MS);
    });

    it("selects the row before the dialog opens, and opens it before anything is picked", () => {
        expect(ORDERS_BEATS.map((beat) => beat.step)).toEqual(["select", "open", "pick"]);
    });
});
