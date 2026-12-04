import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { BEATS, S1_AT, SHORT_BEATS } from "./director";
import { REDUCED_MOTION_QUERY, SHORT_STORY_QUERY } from "./motion-gate";

/**
 * The hero motion contract (PLAN §4 P3): the reduced-motion query is spelled exactly (Linear shipped
 * `reduced`, which matches nothing), the beat tables run forward and end where §3.2 says, and every
 * step the director can set has a rule in `stage.css`, so no beat is silently a no-op.
 */
const stageCss = readFileSync(path.join(import.meta.dirname, "stage.css"), "utf8");

describe("hero motion", () => {
    it("pins the reduced-motion query, and the stylesheet uses the same one", () => {
        expect(REDUCED_MOTION_QUERY).toBe("(prefers-reduced-motion: reduce)");
        expect(stageCss).toContain(`@media ${REDUCED_MOTION_QUERY}`);
        expect(stageCss).not.toMatch(/prefers-reduced-motion:\s*reduced/);
    });

    it("runs the full story forward from S1 at 3200 to the hold at 9600", () => {
        const times = BEATS.map((beat) => beat.at);
        expect(times).toEqual([...times].sort((a, b) => a - b));
        expect(new Set(times).size).toBe(times.length);
        expect(BEATS[0]).toEqual({ step: "s1", at: S1_AT });
        expect(BEATS.at(-1)).toEqual({ step: "end", at: 9600 });
    });

    it("ends the short story (under 1024px) after S3, before the order sheet opens", () => {
        const times = SHORT_BEATS.map((beat) => beat.at);
        expect(times).toEqual([...times].sort((a, b) => a - b));
        expect(SHORT_BEATS.map((beat) => beat.step)).toEqual(["s1", "s1b", "s2", "s3", "s3b", "end"]);
        expect(SHORT_STORY_QUERY).toBe("(width < 1024px)");
        expect(stageCss).toContain("@media (width < 1024px)");
    });

    it.each([...BEATS.map((beat) => beat.step), "rewind"])("styles data-step=%s", (step) => {
        expect(stageCss).toContain(`[data-step="${step}"]`);
    });

    it("keeps every motion rule behind no-preference, and the final state under reduce", () => {
        const motionBlocks = stageCss.match(/@media \(prefers-reduced-motion: no-preference\)/g) ?? [];
        expect(motionBlocks.length).toBeGreaterThanOrEqual(2);
        const outside = stageCss.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}\n/g, "");
        expect(outside).not.toMatch(/^\s*animation:/m);
        expect(outside).not.toMatch(/^\s*transition-(?:duration|property):/m);
    });
});
