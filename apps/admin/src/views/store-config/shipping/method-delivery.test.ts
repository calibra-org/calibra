import { describe, expect, it } from "vitest";

import type { AdminShippingCarrier } from "#/lib/queries/shipping";

import { draftFromMethod, draftToPayload, methodLogoCode, suggestedTitles, validateMethodDraft } from "./method-delivery";

const CARRIERS: AdminShippingCarrier[] = [
    {
        code: "tipax",
        name: { fa: "تیپاکس", en: "Tipax" },
        default_title: { fa: "ارسال با تیپاکس", en: "Tipax" },
        kind: "carrier",
        transit_min_days: 1,
        transit_max_days: 3,
    },
];

describe("methodLogoCode", () => {
    it("uses the carrier logo, else the shop courier / pickup icons", () => {
        expect(methodLogoCode({ delivery_mode: "carrier", carrier_code: "tipax" })).toBe("tipax");
        expect(methodLogoCode({ delivery_mode: "scheduled", carrier_code: null })).toBe("own_courier");
        expect(methodLogoCode({ delivery_mode: "scheduled", carrier_code: "miare" })).toBe("miare");
        expect(methodLogoCode({ delivery_mode: "pickup", carrier_code: null })).toBe("pickup");
    });
});

describe("suggestedTitles", () => {
    it("never suggests a raw method type", () => {
        expect(suggestedTitles("carrier", "tipax", "", CARRIERS)).toEqual({ fa: "ارسال با تیپاکس", en: "Tipax" });
        expect(suggestedTitles("carrier", "other", "باربری نوین", CARRIERS)).toEqual({
            fa: "ارسال با باربری نوین",
            en: "باربری نوین",
        });
        expect(suggestedTitles("scheduled", null, "", CARRIERS).fa).toBe("پیک فروشگاه");
        expect(suggestedTitles("pickup", null, "", CARRIERS).fa).toBe("تحویل حضوری");
    });
});

describe("method draft", () => {
    it("starts a new method as Iran Post Pishtaz with a 2–5 day transit and a 14:00 cutoff", () => {
        const draft = draftFromMethod(null);
        expect(draft).toMatchObject({
            mode: "carrier",
            carrierCode: "post_pishtaz",
            transitMin: 2,
            transitMax: 5,
            cutoff: "14:00",
        });
    });

    it("flags a missing title, an unnamed other carrier and an inverted transit range", () => {
        const draft = { ...draftFromMethod(null), titleFa: " ", carrierCode: "other", transitMin: 5, transitMax: 2 };
        expect(validateMethodDraft(draft)).toEqual({ titleFa: true, carrierName: true, transit: true });
    });

    it("drops the carrier for pickup and the transit for non-carrier modes", () => {
        const pickup = draftToPayload({ ...draftFromMethod(null), mode: "pickup", titleFa: "تحویل حضوری" }, false);
        expect(pickup.carrier_code).toBeNull();
        expect(pickup.transit_min_days).toBeNull();
        const carrier = draftToPayload({ ...draftFromMethod(null), titleFa: "پست", titleEn: "" }, true);
        expect(carrier.translations).toEqual([{ locale: "fa", title: "پست", description: null }]);
        expect(carrier).not.toHaveProperty("code");
    });
});
