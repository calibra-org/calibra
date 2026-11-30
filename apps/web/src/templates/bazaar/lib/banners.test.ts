import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    artDirection,
    aspectValue,
    type BannerLike,
    bannerLabel,
    bannerTarget,
    hasOverlay,
    largeProductImage,
    placementBanners,
    promoGridClass,
} from "#/templates/bazaar/lib/banners";

function banner(id: number, over: Partial<BannerLike> = {}): BannerLike {
    return {
        id,
        link_url: "/deals",
        alt: `b${id}`,
        title: null,
        subtitle: null,
        cta_label: null,
        image: { url: `https://cdn/b${id}.webp`, width: 1800, height: 500 },
        mobile_image: null,
        ...over,
    };
}

const HERO = {
    key: "home_hero",
    layout: "carousel",
    desktop_aspect: { width: 1800, height: 500 },
    mobile_aspect: { width: 1200, height: 600 },
};

describe("placementBanners", () => {
    it("returns null for a missing or empty placement", () => {
        assert.equal(placementBanners([], "home_hero"), null);
        assert.equal(placementBanners([{ ...HERO, banners: [] }], "home_hero"), null);
    });

    it("returns the banners in order with the art direction", () => {
        const got = placementBanners([{ ...HERO, banners: [banner(2), banner(1)] }], "home_hero");
        assert.deepEqual(
            got?.banners.map((b) => b.id),
            [2, 1],
        );
        assert.deepEqual(got?.mobile, HERO.desktop_aspect);
    });
});

describe("artDirection", () => {
    it("keeps the desktop ratio on phones when no banner has mobile artwork", () => {
        assert.deepEqual(artDirection({ ...HERO, banners: [banner(1)] }).mobile, { width: 1800, height: 500 });
    });

    it("switches phones to the mobile ratio once any banner brings mobile artwork", () => {
        const withMobile = banner(2, { mobile_image: { url: "https://cdn/m.webp", width: 1200, height: 600 } });
        const got = artDirection({ ...HERO, banners: [banner(1), withMobile] });
        assert.deepEqual(got, { desktop: { width: 1800, height: 500 }, mobile: { width: 1200, height: 600 } });
    });
});

describe("bannerTarget", () => {
    const cases: Array<[string | null, ReturnType<typeof bannerTarget>]> = [
        [null, null],
        ["", null],
        ["/category/phones?sort=newest", { kind: "internal", href: "/category/phones?sort=newest" }],
        ["https://brand.test/x", { kind: "external", href: "https://brand.test/x" }],
        ["//evil.test", null],
        ["/\\evil.test", null],
        ["javascript:alert(1)", null],
        ["deals", null],
    ];
    for (const [input, expected] of cases) {
        it(`${String(input)} → ${expected?.kind ?? "none"}`, () => assert.deepEqual(bannerTarget(input), expected));
    }
});

describe("bannerLabel / hasOverlay", () => {
    it("prefers alt, then title, then the fallback", () => {
        assert.equal(bannerLabel({ alt: "Sale", title: "T" }, "F"), "Sale");
        assert.equal(bannerLabel({ alt: " ", title: "Title" }, "F"), "Title");
        assert.equal(bannerLabel({ alt: "", title: null }, "Fallback"), "Fallback");
    });

    it("treats blank copy as artwork-only", () => {
        assert.equal(hasOverlay({ title: " ", subtitle: null, cta_label: "" }), false);
        assert.equal(hasOverlay({ title: null, subtitle: null, cta_label: "Shop" }), true);
    });
});

describe("promoGridClass", () => {
    it("lays out 1–4 tiles", () => {
        assert.equal(promoGridClass(1), "grid-cols-1");
        assert.equal(promoGridClass(2), "grid-cols-2");
        assert.match(promoGridClass(3), /lg:grid-cols-3/);
        assert.equal(promoGridClass(4), "grid-cols-2 lg:grid-cols-4");
    });
});

describe("aspectValue / largeProductImage", () => {
    it("formats a CSS aspect ratio", () => assert.equal(aspectValue({ width: 1800, height: 500 }), "1800 / 500"));

    it("picks the largest image the payload has", () => {
        assert.equal(
            largeProductImage({ featured_image: { url: "full" }, gallery_image_urls: ["g"], featured_image_url: "t" }),
            "full",
        );
        assert.equal(largeProductImage({ featured_image: null, gallery_image_urls: ["g"], featured_image_url: "t" }), "g");
        assert.equal(largeProductImage({ gallery_image_urls: [], featured_image_url: "t" }), "t");
        assert.equal(largeProductImage({}), null);
    });
});
