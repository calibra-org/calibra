import { describe, expect, it } from "vitest";

import { suggestShopSlug } from "./slug";

describe("suggestShopSlug", () => {
    it.each([
        ["Aurora Home", "aurora-home"],
        ["  Mehr -- Store!! ", "mehr-store"],
        ["Café Nour", "cafe-nour"],
        ["shop 24", "shop-24"],
        ["فروشگاه مهر", "mehr"],
        ["گل‌فروشی بهار", "gol-foroushi-bahar"],
        ["2024", ""],
        ["", ""],
    ])("%j → %j", (name, slug) => {
        expect(suggestShopSlug(name)).toBe(slug);
    });

    it("stops at 30 characters without a trailing dash", () => {
        expect(suggestShopSlug(`${"a".repeat(29)} bcd`)).toBe("a".repeat(29));
        expect(suggestShopSlug("x".repeat(60))).toHaveLength(30);
    });
});
