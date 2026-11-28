import { describe, expect, it } from "vitest";

import { normalizeTagName, parseTagInput } from "./customer-tags";

describe("normalizeTagName", () => {
    it.each([
        ["VIP", "vip"],
        ["  big spender ", "big-spender"],
        ["b2b\twholesale", "b2b-wholesale"],
    ])("normalises %j to %j", (raw, expected) => {
        expect(normalizeTagName(raw)).toBe(expected);
    });
});

describe("parseTagInput", () => {
    it("splits on Latin and Persian commas, normalises, and drops empties", () => {
        expect(parseTagInput("VIP, b2b،  , Big Spender")).toEqual(["vip", "b2b", "big-spender"]);
    });

    it("dedupes names that normalise to the same tag", () => {
        expect(parseTagInput("vip, VIP , vip")).toEqual(["vip"]);
    });

    it("returns an empty list for blank input", () => {
        expect(parseTagInput(" , ")).toEqual([]);
    });
});
