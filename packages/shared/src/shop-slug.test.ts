import { describe, expect, it } from "vitest";

import { persianToLatin } from "./persian-to-latin";
import { suggestShopSlug } from "./shop-slug";

/** The format rule of `apps/api/app/services/platform/signup_slug_policy.ts`. */
const API_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

describe("suggestShopSlug", () => {
    it.each([
        ["گل‌فروشی بهار", "gol-foroushi-bahar"],
        ["فروشگاه مهر", "mehr"],
        ["فروشگاه", "foroushgah"],
        ["خانهٔ چوبی", "khane-choobi"],
        ["گالری نقره", "gallery-noghre"],
        ["كيف و كفش سارا", "kif-va-kafsh-sara"],
        ["پوشاک آوا", "poushak-ava"],
        ["چرم ۲۴", "charm-24"],
        ["آجیل‌فروشی رضا", "ajil-foroushi-reza"],
        ["Aurora Home", "aurora-home"],
        ["  Mehr -- Store!! ", "mehr-store"],
        ["Café Nour", "cafe-nour"],
        ["Sara's Shop", "saras-shop"],
        ["shop 24", "shop-24"],
    ])("%j → %j", (name, slug) => {
        expect(suggestShopSlug(name)).toBe(slug);
    });

    it.each(["", "   ", "۲۰۲۴", "12 34", "🌸🌸", "مو", "!؟"])("gives nothing the API would refuse: %j", (name) => {
        const slug = suggestShopSlug(name);
        expect(slug === "" || (API_SLUG.test(slug) && slug.length >= 3)).toBe(true);
    });

    it("has nothing to offer for digits, symbols or one short word", () => {
        for (const name of ["۲۰۲۴", "🌸", "آب"]) expect(suggestShopSlug(name)).toBe("");
    });

    it("stops at 30 characters, between words", () => {
        expect(suggestShopSlug("فروشگاه بزرگ لوازم آشپزخانه و دکوراسیون بهار")).toMatch(/^[a-z-]{3,30}$/);
        expect(suggestShopSlug("alpha bravo charlie delta echo foxtrot")).toBe("alpha-bravo-charlie-delta-echo");
        expect(suggestShopSlug("x".repeat(60))).toHaveLength(30);
    });

    it("always fits the API's format", () => {
        for (const name of ["عطر و ادکلن شب", "مؤسسه هنر", "پوشاک بچگانه نی‌نی", "ژینا", "تک‌سایز", "a--b--c"]) {
            expect(suggestShopSlug(name)).toMatch(API_SLUG);
        }
    });
});

describe("persianToLatin", () => {
    it("spells known words the way people do and leaves Latin text alone", () => {
        expect(persianToLatin("جنس پارچه")).toBe("jens parche");
        expect(persianToLatin("مهر store")).toBe("mehr store");
    });
});
