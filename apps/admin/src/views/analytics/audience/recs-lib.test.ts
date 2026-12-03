import { describe, expect, it } from "vitest";

import type { RecsExperimentRead } from "#/lib/queries/audience";

import { ctrPercent, fallbackPercent, gainView, recsState } from "./recs-lib";

const read = (overrides: Partial<RecsExperimentRead>): RecsExperimentRead => ({
    status: "ok",
    treatment: { visitors: 9000, rate: 0.12 },
    holdout: { visitors: 1000, rate: 0.1 },
    lift: 0.2,
    ci_low: 0.05,
    ci_high: 0.35,
    srm_p: 0.5,
    shops: 3,
    ...overrides,
});

describe("Recommendations card rules", () => {
    it("shows a gain only for an ok read", () => {
        expect(gainView(undefined)).toEqual({ kind: "collecting" });
        expect(gainView(read({ status: "collecting", lift: null, ci_low: null, ci_high: null }))).toEqual({ kind: "collecting" });
        expect(gainView(read({ status: "srm" }))).toEqual({ kind: "paused" });
        const ok = gainView(read({}));
        expect(ok).toMatchObject({ kind: "ok", positive: true, uncertain: false });
        if (ok.kind === "ok") {
            expect(ok.lift).toBeCloseTo(20);
            expect(ok.low).toBeCloseTo(5);
            expect(ok.high).toBeCloseTo(35);
        }
        expect(gainView(read({ ci_low: -0.1 }))).toMatchObject({ kind: "ok", positive: false, uncertain: true });
    });

    it("says where personal recommendations stand", () => {
        expect(recsState({ enabled: false, in_rollout: true, rollout_percent: 20 })).toBe("off");
        expect(recsState({ enabled: true, in_rollout: false, rollout_percent: 20 })).toBe("rollout");
        expect(recsState({ enabled: true, in_rollout: true, rollout_percent: 20 })).toBe("live");
    });

    it("rates in percent units, null without data", () => {
        expect(ctrPercent({ ctr: 0.034 })).toBeCloseTo(3.4);
        expect(ctrPercent({ ctr: null })).toBeNull();
        expect(fallbackPercent({ impressions: 200, fallback_impressions: 50 })).toBe(25);
        expect(fallbackPercent({ impressions: 0, fallback_impressions: 0 })).toBeNull();
    });
});
