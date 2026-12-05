/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import { instagramHandle, isKnownRef, leadStatusTone, normalizeNote } from "./leads";
import { leadsQueryString } from "./queries/leads";

describe("instagramHandle", () => {
    it.each([
        ["@danehodam", "danehodam"],
        ["  @dane.ho_dam ", "dane.ho_dam"],
        ["instagram.com/danehodam", "danehodam"],
        ["https://www.instagram.com/danehodam/", "danehodam"],
        ["https://instagram.com/danehodam?igsh=abc", "danehodam"],
    ])("reads %j as the handle %j", (input, handle) => {
        expect(instagramHandle(input)).toBe(handle);
    });

    it.each([
        ["دانه و دم"],
        ["danehodam"],
        ["@"],
        ["@دانه"],
        ["@has space"],
        [`@${"a".repeat(31)}`],
        ["https://example.com/danehodam"],
        [""],
        [null],
        [undefined],
    ])("keeps %j as a shop name", (input) => {
        expect(instagramHandle(input)).toBeNull();
    });
});

describe("isKnownRef", () => {
    it("knows the marketing CTAs and nothing else", () => {
        expect(["hero", "header", "final", "start", "faq"].every((ref) => isKnownRef(ref))).toBe(true);
        expect(isKnownRef("newsletter")).toBe(false);
        expect(isKnownRef(null)).toBe(false);
    });
});

describe("leadStatusTone", () => {
    it("gives every status its own tone", () => {
        const tones = (["new", "contacted", "converted", "spam"] as const).map(leadStatusTone);
        expect(tones).toEqual(["info", "warning", "success", "neutral"]);
    });
});

describe("normalizeNote", () => {
    it("trims and turns blank into null", () => {
        expect(normalizeNote("  call after 5 ")).toBe("call after 5");
        expect(normalizeNote("   ")).toBeNull();
    });
});

describe("leadsQueryString", () => {
    it("sends page and limit, and no status for the all tab", () => {
        expect(leadsQueryString({ page: 1, tab: "all" })).toBe("page=1&limit=25");
    });

    it("sends the tab as status and the search as q", () => {
        const params = new URLSearchParams(leadsQueryString({ page: 3, tab: "spam", q: "۰۹۱۲" }));
        expect(Object.fromEntries(params)).toEqual({ page: "3", limit: "25", status: "spam", q: "۰۹۱۲" });
    });
});
