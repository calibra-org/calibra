import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import fa from "../../../messages/fa.json";

import { RAIL_GROUPS } from "./rail-logos";

const LOGOS = path.join(import.meta.dirname, "../../../../../packages/shared/src/provider-logos/logos");
const ALL = RAIL_GROUPS.flatMap((group) => group.logos);

describe("integrations strip logos", () => {
    it.each(ALL)("$code is an SVG in the registry whose viewBox matches its ratio", ({ code, ratio }) => {
        const svg = readFileSync(path.join(LOGOS, `${code}.logo.svg`), "utf8");
        const viewBox =
            /viewBox="([^"]+)"/
                .exec(svg)?.[1]
                ?.split(/[\s,]+/)
                .map(Number) ?? [];
        expect(viewBox).toHaveLength(4);
        expect(ratio).toBeCloseTo(viewBox[2]! / viewBox[3]!, 3);
    });

    it("shows only live providers, never a stub gateway", () => {
        const codes = ALL.map((logo) => logo.code as string);
        expect(codes).not.toEqual(expect.arrayContaining(["idpay"]));
        expect(codes.filter((code) => ["idpay", "nextpay", "payir"].includes(code))).toEqual([]);
    });

    it("has a Persian name and a group label for every logo", () => {
        for (const group of RAIL_GROUPS) {
            expect(fa.rails[group.key]).toBeTruthy();
            for (const logo of group.logos) expect(fa.rails.logos[logo.code]).toBeTruthy();
        }
    });
});
