import { describe, expect, it } from "vitest";

import { type LinkValue, linkKey } from "./model";
import { groupTargets, type LinkTarget, matchScore, rankTargets } from "./rank";
import { foldSearchText, searchTokens } from "./text";

function target(kind: LinkValue["kind"], id: number, label: string, extra: Partial<LinkTarget> = {}): LinkTarget {
    const link = { kind, id } as LinkValue;
    return { key: linkKey(link), kind, link, label, secondary: null, path: null, thumbnail: null, published: true, ...extra };
}

describe("foldSearchText", () => {
    it("folds Arabic letters, digits, ZWNJ and diacritics", () => {
        expect(foldSearchText("كيف")).toBe(foldSearchText("کیف"));
        expect(foldSearchText("می‌خواهم")).toBe("میخواهم");
        expect(foldSearchText("آیفون ۱۵")).toBe("آیفون 15");
        expect(foldSearchText("٢٠٢٦")).toBe("2026");
        expect(foldSearchText("مُحَمَّد")).toBe("محمد");
        expect(foldSearchText("  Galaxy   S25 ")).toBe("galaxy s25");
    });

    it("tokenizes, dedupes and caps", () => {
        expect(searchTokens("a b a c d e f g h")).toEqual(["a", "b", "c", "d", "e", "f"]);
        expect(searchTokens("   ")).toEqual([]);
    });
});

describe("matchScore", () => {
    it("orders exact > prefix > word prefix > contains > none", () => {
        const exact = matchScore("گوشی", "گوشی");
        const prefix = matchScore("گوشی", "گوشی موبایل");
        const word = matchScore("موب", "گوشی موبایل");
        const contains = matchScore("بایل", "گوشی موبایل");
        expect(exact).toBeGreaterThan(prefix);
        expect(prefix).toBeGreaterThan(word);
        expect(word).toBeGreaterThan(contains);
        expect(contains).toBeGreaterThan(0);
        expect(matchScore("لپتاپ", "گوشی موبایل")).toBe(0);
    });

    it("matches whatever spelling was typed", () => {
        expect(matchScore("كفش", "کفش ورزشی")).toBeGreaterThan(0);
        expect(matchScore("می خواهم", "می‌خواهم")).toBeGreaterThan(0);
        expect(matchScore("s۲۵", "Galaxy S25")).toBeGreaterThan(0);
    });

    it("needs every word", () => {
        expect(matchScore("galaxy s25", "Galaxy S25 Ultra")).toBeGreaterThan(0);
        expect(matchScore("galaxy s99", "Galaxy S25 Ultra")).toBe(0);
    });
});

describe("rankTargets", () => {
    it("puts the category above products with the same name and drops non-matches", () => {
        const ranked = rankTargets("گوشی", [
            target("product", 1, "گوشی سامسونگ A55"),
            target("category", 2, "گوشی موبایل"),
            target("product", 3, "لپ‌تاپ"),
            target("brand", 4, "گوشی‌سازان"),
        ]);
        expect(ranked.map((entry) => entry.key)).toEqual(["category:2", "brand:4", "product:1"]);
    });

    it("prefers an exact product name over a loose category match", () => {
        const ranked = rankTargets("galaxy s25", [
            target("category", 1, "Galaxy accessories s25 cases"),
            target("product", 2, "Galaxy S25"),
        ]);
        expect(ranked[0]!.key).toBe("product:2");
    });

    it("sinks unpublished targets and uses the secondary line a little", () => {
        const ranked = rankTargets("phone", [
            target("product", 1, "Phone case", { published: false }),
            target("product", 2, "Phone stand"),
            target("product", 3, "Cable", { secondary: "Phones" }),
        ]);
        expect(ranked.map((entry) => entry.key)).toEqual(["product:2", "product:1", "product:3"]);
    });

    it("is stable for equal scores", () => {
        const ranked = rankTargets("a", [target("product", 1, "ab"), target("product", 2, "ac")]);
        expect(ranked.map((entry) => entry.key)).toEqual(["product:1", "product:2"]);
    });
});

describe("groupTargets", () => {
    it("orders groups by their best hit and caps each", () => {
        const groups = groupTargets(
            [
                target("category", 1, "a"),
                target("product", 2, "b"),
                target("product", 3, "c"),
                target("product", 4, "d"),
                target("brand", 5, "e"),
            ],
            2,
        );
        expect(groups.map((group) => [group.group, group.targets.length])).toEqual([
            ["categories", 1],
            ["products", 2],
            ["brands", 1],
        ]);
    });
});
