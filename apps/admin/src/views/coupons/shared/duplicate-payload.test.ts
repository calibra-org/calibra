import { describe, expect, it } from "vitest";

import { generateDuplicateCodes, normalizeCodePrefix, randomCodeSuffix } from "./duplicate-payload";

describe("randomCodeSuffix", () => {
    it("uses only the unambiguous alphabet at the requested length", () => {
        for (let i = 0; i < 50; i++) {
            expect(randomCodeSuffix(8)).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
        }
    });
});

describe("normalizeCodePrefix", () => {
    it.each([
        ["  summer sale ", "SUMMER-SALE"],
        ["--yalda--", "YALDA"],
        ["vip_10", "VIP_10"],
        ["تخفیف", ""],
    ])("normalizes %j to %j", (input, expected) => {
        expect(normalizeCodePrefix(input)).toBe(expected);
    });
});

describe("generateDuplicateCodes", () => {
    it("prefixes with the typed prefix when given", () => {
        let n = 0;
        const codes = generateDuplicateCodes(["A", "B"], "promo", { suffix: () => `S${++n}` });
        expect(codes).toEqual(["PROMO-S1", "PROMO-S2"]);
    });

    it("falls back to each source code when the prefix is empty", () => {
        const codes = generateDuplicateCodes(["spring10", "VIP"], "", { suffix: () => "X" });
        expect(codes[0]).toBe("SPRING10-X");
        expect(codes[1]).toBe("VIP-X");
    });

    it("regenerates on a collision within the batch or with taken codes", () => {
        const suffixes = ["DUP", "DUP", "NEW", "OK"];
        const codes = generateDuplicateCodes(["A", "B"], "P", {
            taken: ["p-ok"],
            suffix: () => suffixes.shift() ?? "Z",
        });
        expect(codes).toEqual(["P-DUP", "P-NEW"]);
    });

    it("keeps every code within the 64-character cap", () => {
        const [code] = generateDuplicateCodes(["X".repeat(80)], "", { suffix: () => "ABCDEF" });
        expect(code).toHaveLength(64);
        expect(code?.endsWith("-ABCDEF")).toBe(true);
    });
});
