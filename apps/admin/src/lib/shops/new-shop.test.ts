import { describe, expect, it } from "vitest";

import { localSlugReason, normaliseSlugInput, readShopKind, readSlugVerdict, slugNote } from "./new-shop";

describe("the address field", () => {
    it.each([
        ["Gol Foroushi.Bahar", "gol-foroushi-bahar"],
        ["shop۱۲", "shop12"],
        ["a__b--c", "a-b-c"],
    ])("tidies %j to %j", (typed, slug) => {
        expect(normaliseSlugInput(typed)).toBe(slug);
    });

    it.each([
        ["ab", "too_short"],
        ["abc", null],
        ["a".repeat(30), null],
        ["a".repeat(31), "too_long"],
        ["بهار", "invalid"],
        ["bahar-", "invalid"],
        ["123-456", "invalid"],
    ])("judges %j by itself as %j", (slug, reason) => {
        expect(localSlugReason(slug)).toBe(reason);
    });

    const taken = { slug: "bahar", available: false, reason: "taken" as const, suggestions: ["bahar-shop"] };
    const free = { slug: "bahar", available: true, reason: null, suggestions: [] };

    it("says one thing at a time", () => {
        const base = { slug: "bahar", checking: false, verdict: null, adjusted: false };
        expect(slugNote({ ...base, slug: "" })).toEqual({ kind: "hint" });
        expect(slugNote({ ...base, slug: "ab", checking: true })).toMatchObject({ kind: "refused", reason: "too_short" });
        expect(slugNote({ ...base, checking: true })).toEqual({ kind: "checking" });
        expect(slugNote({ ...base, verdict: free, adjusted: true })).toEqual({ kind: "available", adjusted: true });
        expect(slugNote({ ...base, verdict: taken })).toEqual({
            kind: "refused",
            reason: "taken",
            suggestions: ["bahar-shop"],
        });
    });

    it("stays quiet when the API cannot answer", () => {
        expect(slugNote({ slug: "bahar", checking: false, verdict: null, adjusted: false })).toEqual({ kind: "hint" });
    });
});

describe("what the API and a form send", () => {
    it("reads a verdict and drops what is not an address", () => {
        expect(
            readSlugVerdict({
                slug: "x-y",
                available: false,
                reason: "new_word",
                suggestions: ["x-y-1", "<b>", 4, "b", "c", "d"],
            }),
        ).toEqual({ slug: "x-y", available: false, reason: null, suggestions: ["x-y-1", "b", "c"] });
        expect(readSlugVerdict(null)).toBeNull();
        expect(readSlugVerdict({ slug: "x" })).toBeNull();
    });

    it("takes only a known kind", () => {
        expect(readShopKind("home")).toBe("home");
        expect(readShopKind("")).toBeNull();
        expect(readShopKind("cars")).toBeNull();
    });
});
