import { describe, expect, it } from "vitest";

import type { PreviewResult } from "#/lib/imports/types";

import {
    choiceToFlags,
    effectiveOutcome,
    type ImportMode,
    previewFor,
    previewKeyFor,
    warningRowOutcomes,
    withPreview,
} from "./import-mode";

function preview(overrides: Partial<PreviewResult["totals"]> = {}, warn = { create: 0, update: 0 }): PreviewResult {
    return {
        totals: { create: 5, update: 2, skip: 1, fail: 1, warnings: 0, ...overrides },
        updatesPreview: [],
        warnings: [],
        failures: [],
        skips: [],
        warningRowOutcomes: warn,
    };
}

describe("choiceToFlags", () => {
    it.each<[ImportMode, "import" | "skip", ReturnType<typeof choiceToFlags>]>([
        ["createAndUpdate", "import", { update_existing: true, skip_new: false, skip_updates: false, skip_warning_rows: false }],
        ["createOnly", "import", { update_existing: false, skip_new: false, skip_updates: false, skip_warning_rows: false }],
        ["updateOnly", "import", { update_existing: true, skip_new: true, skip_updates: false, skip_warning_rows: false }],
        ["createAndUpdate", "skip", { update_existing: true, skip_new: false, skip_updates: false, skip_warning_rows: true }],
    ])("maps %s with warning rows %s onto the API flags", (mode, warningRows, flags) => {
        expect(choiceToFlags({ mode, warningRows })).toEqual(flags);
    });

    it("never sends the contradictory update_existing=true + skip_updates=true pair", () => {
        for (const mode of ["createAndUpdate", "createOnly", "updateOnly"] as const) {
            expect(choiceToFlags({ mode, warningRows: "import" }).skip_updates).toBe(false);
        }
    });
});

describe("preview cache", () => {
    it("shares one preview between create+update and update-only", () => {
        expect(previewKeyFor("createAndUpdate")).toBe(true);
        expect(previewKeyFor("updateOnly")).toBe(true);
        expect(previewKeyFor("createOnly")).toBe(false);
        const withUpdates = preview();
        const cache = withPreview({}, true, withUpdates);
        expect(previewFor(cache, "updateOnly")).toBe(withUpdates);
        expect(previewFor(cache, "createOnly")).toBeUndefined();
    });
});

describe("warningRowOutcomes", () => {
    it("estimates the split from distinct flagged rows when the API doesn't send it", () => {
        const legacy: PreviewResult = {
            ...preview({ create: 2, update: 5 }),
            warningRowOutcomes: undefined,
            warnings: [
                { code: "outlier_price", message: "", rowNumbers: [2, 3] },
                { code: "price_jump", message: "", rowNumbers: [3, 4] },
            ],
        };
        expect(warningRowOutcomes(legacy)).toEqual({ create: 2, update: 1 });
    });
});

describe("effectiveOutcome", () => {
    it("passes the preview through for create+update with warnings imported", () => {
        expect(effectiveOutcome(preview(), { mode: "createAndUpdate", warningRows: "import" })).toMatchObject({
            create: 5,
            update: 2,
            skip: 1,
            fail: 1,
        });
    });

    it("skips every new row in update-only mode and attributes it to the mode", () => {
        expect(effectiveOutcome(preview(), { mode: "updateOnly", warningRows: "import" })).toMatchObject({
            create: 0,
            update: 2,
            skip: 6,
            skippedByMode: 5,
            skippedByFile: 1,
        });
    });

    it("removes warning rows from the bucket they would have landed in", () => {
        expect(
            effectiveOutcome(preview({}, { create: 2, update: 1 }), { mode: "createAndUpdate", warningRows: "skip" }),
        ).toMatchObject({ create: 3, update: 1, skip: 4, skippedByWarnings: 3, warningRows: 3 });
    });

    it("does not count a warning row twice when update-only mode already skips it", () => {
        const outcome = effectiveOutcome(preview({}, { create: 2, update: 1 }), { mode: "updateOnly", warningRows: "skip" });
        expect(outcome).toMatchObject({ create: 0, update: 1, skippedByMode: 5, skippedByWarnings: 1, warningRows: 1 });
        expect(outcome.skip).toBe(1 + 5 + 1);
    });

    it("keeps the row total constant whatever the choice", () => {
        const p = preview({}, { create: 2, update: 1 });
        const total = 5 + 2 + 1 + 1;
        for (const mode of ["createAndUpdate", "updateOnly"] as const) {
            for (const warningRows of ["import", "skip"] as const) {
                const o = effectiveOutcome(p, { mode, warningRows });
                expect(o.create + o.update + o.skip + o.fail).toBe(total);
            }
        }
    });
});
