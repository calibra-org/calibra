import { describe, expect, it } from "vitest";

import type { SetupGuide } from "#/lib/queries/setup-guide";

import { asksForDesign, guideState, openStep } from "./setup-guide-model";

const OWNER = { canManage: true, impersonating: false };

function guide(done: SetupGuide["steps"][number]["key"][] = [], overrides: Partial<SetupGuide> = {}): SetupGuide {
    const steps = (["product", "design", "shipping", "payment", "account"] as const).map((key) => ({
        key,
        done: done.includes(key),
    }));
    return {
        dismissed: false,
        complete: steps.every((step) => step.done),
        steps,
        samples: { state: "none", products: 0, orders: 0 },
        storefront: { paused_reason: null },
        trial_ends_at: null,
        ...overrides,
    } as SetupGuide;
}

const ALL = ["product", "design", "shipping", "payment", "account"] as const;

describe("guideState", () => {
    it("is open for a shop with steps left, held for review included", () => {
        expect(guideState(guide(["product"]), OWNER, false)).toBe("open");
        expect(guideState(guide([], { storefront: { paused_reason: "signup_review" } }), OWNER, false)).toBe("open");
    });

    it.each([
        ["put away", guide([], { dismissed: true }), OWNER],
        ["no steps for this member", guide([], { steps: [] }), OWNER],
        ["the trial ended", guide([], { storefront: { paused_reason: "trial_expired" } }), OWNER],
        ["staff", guide(), { canManage: false, impersonating: false }],
        ["a console operator", guide(), { canManage: true, impersonating: true }],
        ["not read yet", undefined, OWNER],
    ])("is hidden when %s", (_why, value, viewer) => {
        expect(guideState(value, viewer, true)).toBe("hidden");
    });

    it("says it is finished only to the visit that finished it", () => {
        expect(guideState(guide([...ALL]), OWNER, true)).toBe("finished");
        expect(guideState(guide([...ALL]), OWNER, false)).toBe("hidden");
    });
});

describe("openStep", () => {
    it("opens the first step left, and moves on when the chosen one gets done", () => {
        expect(openStep(guide().steps, null)).toBe("product");
        expect(openStep(guide(["product"]).steps, null)).toBe("design");
        expect(openStep(guide().steps, "payment")).toBe("payment");
        expect(openStep(guide(["payment"]).steps, "payment")).toBe("product");
        expect(openStep(guide([...ALL]).steps, null)).toBeNull();
    });
});

describe("asksForDesign", () => {
    it("hides the shop-look card only while an open guide has that step to do", () => {
        expect(asksForDesign(guide(), "open")).toBe(true);
        expect(asksForDesign(guide(["design"]), "open")).toBe(false);
        expect(asksForDesign(guide(), "hidden")).toBe(false);
    });
});
