import { describe, expect, it } from "vitest";

import { suggestShopSlug } from "./slug";

describe("suggestShopSlug", () => {
    it.each([
        ["Aurora Home", "aurora-home"],
        ["  Mehr -- Store!! ", "mehr-store"],
        ["Café Nour", "cafe-nour"],
        ["shop 24", "shop-24"],
        ["فروشگاه مهر", ""],
        ["2024", ""],
        ["", ""],
    ])("%j → %j", (name, slug) => {
        expect(suggestShopSlug(name)).toBe(slug);
    });

    it("stops at 40 characters without a trailing dash", () => {
        const slug = suggestShopSlug(`${"a".repeat(39)} bcd`);
        expect(slug).toBe("a".repeat(39));
        expect(suggestShopSlug("x".repeat(60))).toHaveLength(40);
    });
});
