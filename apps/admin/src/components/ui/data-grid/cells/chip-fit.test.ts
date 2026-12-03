import { describe, expect, it } from "vitest";

import { fitChips, sameChipFit } from "./chip-fit";

/** Chips of 60px with a 4px gap; the «+N» counter is 24px. */
const fit = (available: number, widths: number[] = [60, 60, 60]) => fitChips({ available, widths, gap: 4, counterWidth: 24 });

describe("fitChips", () => {
    it("shows nothing for an empty list", () => {
        expect(fit(200, [])).toEqual({ shown: 0, hidden: 0, squeeze: false });
    });

    it("shows every chip, with no counter, when the whole run fits", () => {
        /** 60 + 4 + 60 + 4 + 60 = 188 */
        expect(fit(188)).toEqual({ shown: 3, hidden: 0, squeeze: false });
    });

    it("drops the chips that do not fit whole and counts them in «+N», counter included in the room", () => {
        /** 187px: three chips need 188, so two chips (124) + gap + counter (24) = 152 fit. */
        expect(fit(187)).toEqual({ shown: 2, hidden: 1, squeeze: false });
        /** 151px: two chips + counter need 152, so one chip + counter (88) remains. */
        expect(fit(151)).toEqual({ shown: 1, hidden: 2, squeeze: false });
        expect(fit(88)).toEqual({ shown: 1, hidden: 2, squeeze: false });
    });

    it("squeezes (ellipsizes) the first chip only when not even one whole chip fits beside the counter", () => {
        expect(fit(87)).toEqual({ shown: 1, hidden: 2, squeeze: true });
        expect(fit(10)).toEqual({ shown: 1, hidden: 2, squeeze: true });
    });

    it("squeezes a single chip wider than the cell, with no counter", () => {
        expect(fit(50, [80])).toEqual({ shown: 1, hidden: 0, squeeze: true });
        expect(fit(80, [80])).toEqual({ shown: 1, hidden: 0, squeeze: false });
    });

    it("treats up to half a pixel of overflow as fitting (measured widths are fractional)", () => {
        expect(fit(187.6)).toEqual({ shown: 3, hidden: 0, squeeze: false });
        expect(fit(187.5)).toEqual({ shown: 3, hidden: 0, squeeze: false });
        expect(fit(187.4).shown).toBe(2);
    });

    it("keeps chips in order: a narrow later chip never jumps ahead of a wide earlier one", () => {
        /** 100 + 4 + 20 + 4 + 24 = 152 > 140, so only the first shows even though the second is small. */
        expect(fitChips({ available: 140, widths: [100, 20, 100], gap: 4, counterWidth: 24 })).toEqual({
            shown: 1,
            hidden: 2,
            squeeze: false,
        });
    });

    it("never shows more chips as the room shrinks (stable while a column is dragged narrower)", () => {
        const widths = [72, 41, 95, 33, 60];
        let previous = Number.POSITIVE_INFINITY;
        for (let available = 400; available >= 0; available -= 1) {
            const { shown, hidden } = fitChips({ available, widths, gap: 4, counterWidth: 26 });
            expect(shown + hidden).toBe(widths.length);
            expect(shown).toBeLessThanOrEqual(previous);
            previous = shown;
        }
    });
});

describe("sameChipFit", () => {
    it("compares every field", () => {
        expect(sameChipFit({ shown: 1, hidden: 2, squeeze: false }, { shown: 1, hidden: 2, squeeze: false })).toBe(true);
        expect(sameChipFit({ shown: 1, hidden: 2, squeeze: false }, { shown: 1, hidden: 2, squeeze: true })).toBe(false);
        expect(sameChipFit({ shown: 2, hidden: 1, squeeze: false }, { shown: 1, hidden: 2, squeeze: false })).toBe(false);
    });
});
