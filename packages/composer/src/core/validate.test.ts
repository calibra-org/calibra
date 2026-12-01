import { describe, expect, it, vi } from "vitest";

import { BAZAAR_MANIFEST } from "../templates/bazaar/index";

import { canonicalJson } from "./ids";
import type { DesignDocument, SectionInstance } from "./types";
import { defaultDesign, normalizeDesign, validateDesign, validateDocument } from "./validate";
import type { RefResolver } from "./validate";

const manifest = BAZAAR_MANIFEST;
const fresh = (): DesignDocument => structuredClone(defaultDesign(manifest));
const main = (doc: DesignDocument): SectionInstance[] => doc.pages.home!.zones.main!;
const codes = (doc: unknown) => validateDocument(doc, manifest).errors.map((issue) => issue.code);

describe("default compositions", () => {
    it("every page's default validates clean and is already canonical", () => {
        const doc = fresh();
        const result = validateDocument(doc, manifest);
        expect(result.errors).toEqual([]);
        expect(canonicalJson(result.document)).toBe(canonicalJson(doc));
    });

    it("home default keeps today's 17 blocks in order", () => {
        expect(main(fresh()).map((s) => s.type.replace("bazaar.", ""))).toEqual([
            "hero",
            "promo_strip",
            "shortcuts",
            "deals_rail",
            "promo_tiles",
            "offer_grids",
            "banner_pair",
            "category_tiles",
            "best_sellers",
            "category_rails",
            "banner_pair",
            "home_collections",
            "top_rated",
            "brands",
            "newest_rail",
            "recently_viewed",
            "trust_strip",
        ]);
    });
});

describe("write validation", () => {
    it.each([
        [
            "unknown type",
            (d: DesignDocument) => main(d).push({ id: "abcdef1", type: "bazaar.nope", v: 1, settings: {} }),
            "unknown_section_type",
        ],
        ["locked zone", (d: DesignDocument) => (d.pages.home!.zones.header = []), "locked_zone"],
        ["unknown zone", (d: DesignDocument) => (d.pages.home!.zones.sidebar = []), "unknown_zone"],
        ["unknown page", (d: DesignDocument) => (d.pages.about = { zones: {}, settings: {} }), "unknown_page"],
        [
            "not allowed in zone",
            (d: DesignDocument) => main(d).push({ id: "abcdef2", type: "bazaar.pdp_specs", v: 1, settings: {} }),
            "section_not_allowed_on_page",
        ],
        [
            "second unique",
            (d: DesignDocument) => main(d).push({ ...structuredClone(main(d)[1]!), id: "dupe_ok" }),
            "max_per_page",
        ],
        ["duplicate id", (d: DesignDocument) => main(d).push({ ...structuredClone(main(d)[6]!) }), "duplicate_id"],
        ["bad id", (d: DesignDocument) => (main(d)[0]!.id = "x"), "bad_id"],
        [
            "required missing",
            (d: DesignDocument) => (d.pages.product!.zones.details = d.pages.product!.zones.details!.slice(1)),
            "required_section_missing",
        ],
        ["invalid setting", (d: DesignDocument) => (main(d)[1]!.settings.divider_before = "thick"), "setting_invalid"],
        ["bad theme", (d: DesignDocument) => (d.theme.corners = "blob" as never), "theme_invalid"],
        ["bad colour", (d: DesignDocument) => (d.theme.brand_color = "red; background:url(x)"), "theme_invalid"],
    ])("%s is rejected", (_name, mutate, code) => {
        const doc = fresh();
        mutate(doc);
        expect(codes(doc)).toContain(code);
    });

    it.each(["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"])(
        "refuses the built-in object property %j as a section type without throwing",
        (type) => {
            const doc = fresh();
            main(doc).push({ id: "proto_1", type, v: 1, settings: {} });
            expect(codes(doc)).toContain("unknown_section_type");
        },
    );

    it.each(["constructor", "toString", "hasOwnProperty"])("refuses the built-in object property %j as a page", (key) => {
        const doc = JSON.parse(JSON.stringify(fresh())) as { pages: Record<string, unknown> };
        doc.pages[key] = { zones: {}, settings: {} };
        expect(codes(doc)).toContain("unknown_page");
    });

    it("refuses control characters in links instead of storing them", () => {
        const doc = fresh();
        const hero = main(doc)[0]!;
        hero.settings.slides = [{ id: "slide_1", image: { media_id: 1 }, link: "/\u0000x", alt: { fa: "x" } }];
        expect(codes(doc)).toContain("link_invalid");
    });

    it("refuses more than 25 sections on a page", () => {
        const doc = fresh();
        for (let i = 0; i < 9; i += 1) {
            main(doc).push({ id: `extra_${i}x`, type: "bazaar.promo_tiles", v: 1, settings: {} });
        }
        const result = codes(doc);
        expect(result).toContain("page_max_sections");
    });

    it("refuses a document over 256 KB", () => {
        const doc = fresh() as DesignDocument & { padding?: string };
        doc.padding = "x".repeat(270_000);
        expect(codes(doc)).toEqual(["document_too_large"]);
    });

    it("drops unknown setting keys instead of rejecting them", () => {
        const doc = fresh();
        main(doc)[1]!.settings.future_flag = true;
        const result = validateDocument(doc, manifest);
        expect(result.ok).toBe(true);
        expect(main(result.document)[1]!.settings).not.toHaveProperty("future_flag");
    });

    it("validates slide text, links, schedules and media references", async () => {
        const doc = fresh();
        const slide = { id: "sl_one1", image: { media_id: 5 }, link: "javascript:alert(1)", alt: { fa: "<b>x</b>" } };
        main(doc)[0]!.settings = { ...main(doc)[0]!.settings, source: null, slides: [slide] };
        expect(codes(doc)).toEqual(expect.arrayContaining(["link_invalid", "text_html"]));

        main(doc)[0]!.settings.slides = [
            {
                id: "sl_one1",
                image: { media_id: 5 },
                link: "/category/x",
                alt: { fa: "بنر" },
                starts_at: "2026-02-01T00:00:00Z",
                ends_at: "2026-01-01T00:00:00Z",
            },
        ];
        expect(codes(doc)).toContain("schedule_invalid");

        main(doc)[0]!.settings.slides = [{ id: "sl_one1", image: { media_id: 5 }, link: "https://x.ir/a", alt: { fa: "بنر" } }];
        const resolver: RefResolver = {
            media: async () => new Set([7]),
            collections: async () => new Set(),
            categories: async () => new Set(),
        };
        const result = await validateDesign(doc, manifest, resolver);
        expect(result.errors.map((i) => i.code)).toEqual(["media_not_found"]);
        const ok = await validateDesign(doc, manifest, { ...resolver, media: async () => new Set([5]) });
        expect(ok.ok).toBe(true);
        expect(ok.warnings.map((i) => i.code)).toContain("slides_below_recommended");
    });
});

describe("structured links", () => {
    const resolver = (links: Record<string, { published: boolean }>): RefResolver => ({
        media: async (ids) => new Set(ids),
        collections: async (ids) => new Set(ids),
        categories: async (ids) => new Set(ids),
        links: async () => new Map(Object.entries(links)),
    });
    const withSlideLink = (link: unknown) => {
        const doc = fresh();
        main(doc)[0]!.settings = {
            ...main(doc)[0]!.settings,
            source: null,
            slides: [{ id: "sl_one1", image: { media_id: 5 }, link, alt: { fa: "بنر" } }],
        };
        return doc;
    };
    const slideLink = (doc: DesignDocument) => (main(doc)[0]!.settings.slides as { link: unknown }[])[0]!.link;

    it("reads legacy string links into structured ones", () => {
        expect(slideLink(validateDocument(withSlideLink("/category/253"), manifest).document)).toEqual({
            v: 1,
            kind: "category",
            id: 253,
        });
        expect(slideLink(validateDocument(withSlideLink("/deals"), manifest).document)).toEqual({ v: 1, kind: "deals" });
        expect(slideLink(validateDocument(withSlideLink("/about"), manifest).document)).toEqual({
            v: 1,
            kind: "path",
            href: "/about",
        });
        /** A stored unsafe link never reaches a shopper: the read path drops the field to its default. */
        expect(main(normalizeDesign(withSlideLink("javascript:alert(1)"), manifest))[0]!.settings.slides).toEqual([]);
    });

    it.each([
        { kind: "url", href: "javascript:alert(1)" },
        { kind: "path", href: "//evil.com" },
        { kind: "category", id: "x" },
        { kind: "script" },
    ])("refuses %j", (link) => {
        expect(codes(withSlideLink(link))).toContain("link_invalid");
    });

    it("checks every target for tenant ownership and warns on unpublished ones", async () => {
        const doc = withSlideLink({ kind: "product", id: 9 });
        expect(validateDocument(doc, manifest).refs.links).toEqual([
            { kind: "product", id: 9, path: ["pages", "home", "zones", "main", 0, "settings", "slides", 0, "link"] },
        ]);
        const missing = await validateDesign(doc, manifest, resolver({}));
        expect(missing.errors.map((issue) => issue.code)).toEqual(["link_not_found"]);
        const draft = await validateDesign(doc, manifest, resolver({ "product:9": { published: false } }));
        expect(draft.ok).toBe(true);
        expect(draft.warnings.map((issue) => issue.code)).toContain("link_unpublished");
        const live = await validateDesign(doc, manifest, resolver({ "product:9": { published: true } }));
        expect(live.ok).toBe(true);
        expect(live.warnings.map((issue) => issue.code)).not.toContain("link_unpublished");
    });
});

describe("normalizeDesign (read path)", () => {
    it("skips unknown and misplaced sections, defaults invalid settings, never throws", () => {
        const doc = fresh() as unknown as { pages: { home: { zones: { main: unknown[] } } } };
        doc.pages.home.zones.main.unshift({ id: "zzzzzz", type: "bazaar.gone", v: 1, settings: {} }, "garbage");
        (doc.pages.home.zones.main[3] as SectionInstance).settings.divider_before = 42;
        const out = normalizeDesign(doc, manifest);
        expect(main(out)).toHaveLength(17);
        expect(main(out)[1]!.settings.divider_before).toBe("none");
        expect(normalizeDesign(null, manifest).pages.home).toBeDefined();
        const proto = fresh() as unknown as { pages: { home: { zones: { main: unknown[] } } } };
        proto.pages.home.zones.main.push({ id: "proto_2", type: "constructor", v: 1, settings: {} });
        expect(main(normalizeDesign(proto, manifest))).toHaveLength(17);
        expect(normalizeDesign({ schema: 1, template: "bazaar", pages: {} }, manifest).pages.listing!.zones.landing).toHaveLength(
            7,
        );
    });

    it("reads no clock, so a cached page shell can normalize (scheduled slides included)", () => {
        const doc = fresh();
        const clock = vi.spyOn(Date, "now");
        try {
            normalizeDesign(doc, manifest);
            expect(clock).not.toHaveBeenCalled();
        } finally {
            clock.mockRestore();
        }
    });
});
