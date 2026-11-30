import { describe, expect, it } from "vitest";

import { LUCIDE_ICON_NAMES } from "#/icons/lucide-icon-names";

import { automaticIcon, searchIcons, suggestedIcons } from "./icon-search";

describe("searchIcons", () => {
    it("lists the whole catalogue for an empty query", () => {
        expect(searchIcons(LUCIDE_ICON_NAMES, "  ")).toHaveLength(LUCIDE_ICON_NAMES.length);
    });

    it("finds icons by a Persian keyword first", () => {
        expect(searchIcons(LUCIDE_ICON_NAMES, "گوشی")[0]).toBe("smartphone");
        expect(searchIcons(LUCIDE_ICON_NAMES, "کنسول")).toEqual(["gamepad-2"]);
    });

    it("ranks name prefixes before substrings and folds spaces to hyphens", () => {
        const laptop = searchIcons(LUCIDE_ICON_NAMES, "laptop");
        expect(laptop[0]).toBe("laptop");
        expect(searchIcons(LUCIDE_ICON_NAMES, "Gamepad 2")).toContain("gamepad-2");
        const phone = searchIcons(LUCIDE_ICON_NAMES, "phone");
        expect(phone.indexOf("smartphone")).toBeLessThan(phone.indexOf("phone-call"));
    });

    it("returns nothing for gibberish", () => {
        expect(searchIcons(LUCIDE_ICON_NAMES, "zzqqxx")).toEqual([]);
    });
});

describe("suggestedIcons", () => {
    it("derives suggestions from the category name and keeps the current pick", () => {
        expect(suggestedIcons(LUCIDE_ICON_NAMES, "کنسول بازی", "rocket")).toEqual(["gamepad-2", "rocket"]);
        expect(suggestedIcons(LUCIDE_ICON_NAMES, "", null)).toEqual([]);
    });

    it("previews the automatic icon", () => {
        expect(automaticIcon("هدفون، هدست و هندزفری")).toBe("headphones");
        expect(automaticIcon("چیزی دیگر")).toBeNull();
    });
});
