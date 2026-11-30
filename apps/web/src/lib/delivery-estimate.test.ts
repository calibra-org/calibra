import { daysBetween, formatDeliveryDay, formatDeliveryRange, formatDeliveryWeekday } from "@calibra/shared/delivery-estimate";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deliveryPromise, fastestEstimate, isFreeRate } from "./delivery-estimate";

describe("delivery estimate formatting", () => {
    it("prints Tehran days in Jalali for Persian and Gregorian for English", () => {
        assert.equal(formatDeliveryDay("2026-12-03", "fa"), "۱۲ آذر");
        assert.equal(formatDeliveryDay("2026-12-03", "en"), "Dec 3");
        assert.equal(formatDeliveryWeekday("2026-12-03", "fa"), "پنجشنبه ۱۲ آذر");
    });

    it("collapses a range inside one Jalali month and spells both months across a boundary", () => {
        assert.equal(formatDeliveryRange("2026-12-04", "2026-12-07", "fa"), "۱۳ تا ۱۶ آذر");
        assert.equal(formatDeliveryRange("2026-11-20", "2026-11-23", "fa"), "۲۹ آبان تا ۲ آذر");
        assert.equal(formatDeliveryRange("2027-03-19", "2027-03-22", "fa"), "۲۸ اسفند تا ۲ فروردین");
        assert.equal(formatDeliveryRange("2026-12-04", "2026-12-04", "fa"), "۱۳ آذر");
        assert.match(formatDeliveryRange("2026-12-04", "2026-12-07", "en"), /^Dec 4\s?–\s?7$/);
    });

    it("counts days between two dates", () => {
        assert.equal(daysBetween("2026-11-30", "2026-12-03"), 3);
    });
});

describe("deliveryPromise", () => {
    it("maps each delivery mode to what the option promises", () => {
        assert.deepEqual(
            deliveryPromise(
                {
                    delivery_mode: "carrier",
                    dispatch_date: "2026-12-03",
                    estimated_delivery: { from: "2026-12-04", to: "2026-12-07" },
                },
                "fa",
            ),
            { kind: "range", dispatch: "۱۲ آذر", range: "۱۳ تا ۱۶ آذر" },
        );
        assert.deepEqual(
            deliveryPromise({ delivery_mode: "carrier", dispatch_date: "2026-12-03", estimated_delivery: null }, "fa"),
            {
                kind: "dispatch",
                dispatch: "۱۲ آذر",
            },
        );
        assert.deepEqual(
            deliveryPromise({ delivery_mode: "pickup", dispatch_date: "2026-12-03", estimated_delivery: null }, "en"),
            {
                kind: "ready",
                dispatch: "Dec 3",
            },
        );
        assert.deepEqual(deliveryPromise({ delivery_mode: "scheduled", dispatch_date: null, estimated_delivery: null }, "fa"), {
            kind: "scheduled",
        });
        assert.deepEqual(deliveryPromise({ delivery_mode: "carrier", dispatch_date: null, estimated_delivery: null }, "fa"), {
            kind: "none",
        });
    });

    it("picks the quickest carrier estimate and ignores scheduled / pickup rates", () => {
        const tipax = { code: "tipax", name: "تیپاکس" };
        const post = { code: "post_pishtaz", name: "پست پیشتاز" };
        assert.deepEqual(
            fastestEstimate([
                {
                    delivery_mode: "carrier",
                    dispatch_date: "2026-12-01",
                    estimated_delivery: { from: "2026-12-03", to: "2026-12-07" },
                    carrier: post,
                },
                {
                    delivery_mode: "carrier",
                    dispatch_date: "2026-12-01",
                    estimated_delivery: { from: "2026-12-02", to: "2026-12-03" },
                    carrier: tipax,
                },
                {
                    delivery_mode: "pickup",
                    dispatch_date: "2026-12-01",
                    estimated_delivery: { from: "2026-12-01", to: "2026-12-01" },
                    carrier: null,
                },
                { delivery_mode: "scheduled", dispatch_date: null, estimated_delivery: null, carrier: null },
            ]),
            { from: "2026-12-02", to: "2026-12-03", carrier: tipax },
        );
        assert.equal(fastestEstimate([]), null);
    });

    it("calls a rate free only at exactly zero", () => {
        assert.equal(isFreeRate(0), true);
        assert.equal(isFreeRate(1), false);
    });
});
