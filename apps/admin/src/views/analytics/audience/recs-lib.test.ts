import { describe, expect, it } from "vitest";

import { ctrPercent, fallbackPercent, recsState } from "./recs-lib";

describe("Recommendations card rules", () => {
    it("says where personal recommendations stand", () => {
        expect(recsState({ enabled: false, in_rollout: true })).toBe("off");
        expect(recsState({ enabled: true, in_rollout: false })).toBe("rollout");
        expect(recsState({ enabled: true, in_rollout: true })).toBe("live");
    });

    it("rates in percent units, null without data", () => {
        expect(ctrPercent({ ctr: 0.034 })).toBeCloseTo(3.4);
        expect(ctrPercent({ ctr: null })).toBeNull();
        expect(fallbackPercent({ impressions: 200, fallback_impressions: 50 })).toBe(25);
        expect(fallbackPercent({ impressions: 0, fallback_impressions: 0 })).toBeNull();
    });
});
