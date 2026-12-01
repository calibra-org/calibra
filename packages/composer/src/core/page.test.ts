import { describe, expect, it } from "vitest";

import { BAZAAR_MANIFEST } from "../templates/bazaar/index";

import { runHints } from "./hints";
import { CONTENT_PAGE, pageDefinitionOf, pageLimits } from "./manifest";
import { applyCommand } from "./ops";
import {
    defaultPageDocument,
    faqEntries,
    hasScheduledSlides,
    linkRefKeys,
    mergeRefs,
    pageExcerpt,
    pageHasLocaleContent,
    pageShowsAddress,
    publishIssues,
    type RefMaps,
    splitPageComposition,
    withPageComposition,
} from "./page";
import type { DesignDocument, PageDocument, SectionInstance } from "./types";
import {
    defaultDesign,
    normalizePageDocument,
    validateDesign,
    validateDocument,
    validatePageDesign,
    validatePageDocument,
} from "./validate";
import type { RefResolver } from "./validate";

const manifest = BAZAAR_MANIFEST;

function pageOf(sections: SectionInstance[]): PageDocument {
    return { schema: 1, template: "bazaar", page: { zones: { main: sections }, settings: {} } };
}

const heading = (id = "s_heading1", settings: Record<string, unknown> = {}): SectionInstance => ({
    id,
    type: "bazaar.page_heading",
    v: 1,
    settings,
});
const rich = (id: string, fa: string, en?: string): SectionInstance => ({
    id,
    type: "bazaar.rich_text",
    v: 1,
    settings: {
        body: {
            fa: { v: 1, blocks: [{ t: "p", runs: [{ text: fa }] }] },
            ...(en ? { en: { v: 1, blocks: [{ t: "p", runs: [{ text: en }] }] } } : {}),
        },
    },
});
const faq = (
    id: string,
    items: { q: Record<string, string>; a: Record<string, string> }[],
    hidden?: boolean,
): SectionInstance => ({
    id,
    type: "bazaar.faq",
    v: 1,
    settings: { items: items.map((item, index) => ({ id: `fq_00000${index}`, ...item })) },
    ...(hidden ? { hidden: { mobile: true, desktop: true } } : {}),
});

const codes = (issues: { code: string }[]) => issues.map((issue) => issue.code);

describe("page documents", () => {
    it("a default page document is valid and empty", () => {
        const doc = defaultPageDocument(manifest);
        expect(doc).toEqual({ schema: 1, template: "bazaar", page: { zones: { main: [] }, settings: {} } });
        expect(validatePageDocument(doc, manifest).ok).toBe(true);
    });

    it("validates sections against the content page and fills defaults", () => {
        const result = validatePageDocument(pageOf([heading(), rich("s_rich_001", "سلام")]), manifest);
        expect(result.errors).toEqual([]);
        expect(result.document.page.zones.main![0]!.settings).toMatchObject({ align: "start", show_updated: false, title: null });
    });

    it.each([
        [{ schema: 2, template: "bazaar", page: { zones: {}, settings: {} } }, "invalid_document"],
        [{ schema: 1, template: "other", page: { zones: {}, settings: {} } }, "unknown_template"],
        [{ schema: 1, template: "bazaar" }, "invalid_document"],
        [null, "invalid_document"],
    ])("refuses broken documents (%#)", (raw, code) => {
        expect(codes(validatePageDocument(raw, manifest).errors)).toContain(code);
    });

    it("refuses sections a content page does not allow, and the footer zone", () => {
        const hero = pageOf([{ id: "s_hero_0001", type: "bazaar.hero", v: 1, settings: {} }]);
        expect(codes(validatePageDocument(hero, manifest).errors)).toContain("section_not_allowed_on_page");
        const pdp = pageOf([{ id: "s_pdp_00001", type: "bazaar.pdp_gallery", v: 1, settings: {} }]);
        expect(validatePageDocument(pdp, manifest).ok).toBe(false);
        const landing = pageOf([{ id: "s_cat_00001", type: "bazaar.cat_deals", v: 1, settings: {} }]);
        expect(codes(validatePageDocument(landing, manifest).errors)).toContain("section_not_allowed_on_page");
        const footer = { schema: 1, template: "bazaar", page: { zones: { main: [], footer: [] }, settings: {} } };
        expect(codes(validatePageDocument(footer, manifest).errors)).toContain("unknown_zone");
    });

    it("allows the reused sections, cat_text included", () => {
        for (const type of ["image_banner", "story", "cat_text", "collection_rail", "service_badges", "top_rated"]) {
            const doc = pageOf([{ id: `s_${type.slice(0, 8)}_x`, type: `bazaar.${type}`, v: 1, settings: {} }]);
            expect(validatePageDocument(doc, manifest).errors, type).toEqual([]);
        }
    });

    it("section ids must be clear of the main draft's site ids", () => {
        const doc = pageOf([heading("d_footer_links")]);
        const reservedIds = new Set(defaultDesign(manifest).site.zones.footer!.map((section) => section.id));
        expect(codes(validatePageDocument(doc, manifest, { reservedIds }).errors)).toEqual(["duplicate_id"]);
    });

    it("enforces the content page caps: 40 sections, not the fixed pages' 25", () => {
        const sections = Array.from({ length: 40 }, (_, i) => ({
            id: `s_spacer_${String(i).padStart(3, "0")}`,
            type: i < 10 ? "bazaar.spacer" : i < 30 ? "bazaar.rich_text" : "bazaar.faq",
            v: 1,
            settings: {},
        }));
        expect(validatePageDocument(pageOf(sections), manifest).errors).toEqual([]);
        const over = [...sections, { id: "s_one_more", type: "bazaar.story", v: 1, settings: {} }];
        expect(codes(validatePageDocument(pageOf(over), manifest).errors)).toEqual(["page_max_sections"]);
        expect(pageLimits(manifest, CONTENT_PAGE).maxSectionsPerPage).toBe(40);
        expect(pageLimits(manifest, "home").maxSectionsPerPage).toBe(25);
    });

    it("measures the size against the content page budget", () => {
        const long = "x".repeat(15_000);
        const sections = Array.from({ length: 14 }, (_, i) => rich(`s_big_${String(i).padStart(4, "0")}`, long));
        expect(codes(validatePageDocument(pageOf(sections), manifest).errors)).toEqual(["document_too_large"]);
    });

    it("normalizes stored documents without failing", () => {
        expect(normalizePageDocument(null, manifest)).toEqual(defaultPageDocument(manifest));
        const doc = normalizePageDocument(
            pageOf([heading(), { id: "s_hero_0001", type: "bazaar.hero", v: 1, settings: {} }]),
            manifest,
        );
        expect(doc.page.zones.main!.map((section) => section.type)).toEqual(["bazaar.page_heading"]);
    });

    it("a main design may never hold the content page", () => {
        const design = withPageComposition(defaultDesign(manifest), { zones: { main: [] }, settings: {} });
        expect(codes(validateDocument(design, manifest).errors)).toContain("content_page_in_design");
    });
});

describe("references", () => {
    const resolver = (links: Record<string, boolean>): RefResolver => ({
        media: async (ids) => new Set(ids),
        collections: async (ids) => new Set(ids),
        categories: async (ids) => new Set(ids),
        links: async (refs) =>
            new Map(
                refs
                    .filter((ref) => `${ref.kind}:${ref.id}` in links)
                    .map((ref) => [`${ref.kind}:${ref.id}`, { published: links[`${ref.kind}:${ref.id}`]! }]),
            ),
    });
    const linked = pageOf([
        {
            id: "s_text_0001",
            type: "bazaar.cat_text",
            v: 1,
            settings: { title: { fa: "x" }, link: { kind: "shop_page", id: 7 }, cta: { fa: "go" } },
        },
    ]);

    it("a missing link target is an error, unless the stored draft already had it", async () => {
        const fresh = await validatePageDesign(linked, manifest, resolver({}));
        expect(codes(fresh.errors)).toEqual(["link_not_found"]);
        const tolerated = await validatePageDesign(linked, manifest, resolver({}), {
            tolerateMissingLinks: new Set(["shop_page:7"]),
        });
        expect(tolerated.errors).toEqual([]);
        expect(codes(tolerated.warnings)).toEqual(["link_missing"]);
        const other = await validatePageDesign(linked, manifest, resolver({}), {
            tolerateMissingLinks: new Set(["shop_page:8"]),
        });
        expect(codes(other.errors)).toEqual(["link_not_found"]);
    });

    it("an unpublished target is a warning", async () => {
        const result = await validatePageDesign(linked, manifest, resolver({ "shop_page:7": false }));
        expect(result.errors).toEqual([]);
        expect(codes(result.warnings)).toEqual(["link_unpublished"]);
    });

    it("validateDesign tolerates the same way", async () => {
        const design = defaultDesign(manifest);
        const footer = design.site.zones.footer!.find((section) => section.type === "bazaar.footer_links")!;
        (footer.settings.columns as { links: unknown[] }[])[0]!.links.push({
            id: "l_page_0001",
            link: { kind: "shop_page", id: 7 },
        });
        expect(codes((await validateDesign(design, manifest, resolver({}))).errors)).toEqual(["link_not_found"]);
        const tolerated = await validateDesign(design, manifest, resolver({}), { tolerateMissingLinks: linkRefKeys(design) });
        expect(tolerated.ok).toBe(true);
        expect(codes(tolerated.warnings)).toContain("link_missing");
    });

    it("linkRefKeys finds every entity link anywhere", () => {
        const doc = pageOf([
            {
                ...rich("s_rich_0001", "x"),
                settings: {
                    body: { fa: { v: 1, blocks: [{ t: "p", runs: [{ text: "t", link: { kind: "shop_page", id: 3 } }] }] } },
                },
            },
            { id: "s_text_0001", type: "bazaar.cat_text", v: 1, settings: { link: { kind: "category", id: 12 } } },
            { id: "s_text_0002", type: "bazaar.cat_text", v: 1, settings: { link: { kind: "page", key: "home" } } },
        ]);
        expect([...linkRefKeys(doc)].sort()).toEqual(["category:12", "shop_page:3"]);
        expect(linkRefKeys(null).size).toBe(0);
    });
});

describe("publish rules", () => {
    it("an empty page (or one whose sections are all hidden) cannot be published", () => {
        expect(codes(publishIssues(pageOf([]), manifest, ["fa"]))).toEqual(["page_empty"]);
        const hidden = { ...heading(), hidden: { mobile: true, desktop: true } };
        expect(codes(publishIssues(pageOf([hidden]), manifest, ["fa"]))).toEqual(["page_empty"]);
        expect(publishIssues(pageOf([heading()]), manifest, ["fa"])).toEqual([]);
    });

    it("reports placeholders only in the requested locales, with the locale and its path", () => {
        const doc = pageOf([rich("s_rich_0001", "نام: ⟦نام فروشگاه⟧", "Name: ⟦shop name⟧")]);
        expect(publishIssues(doc, manifest, ["fa"])).toEqual([
            { code: "placeholder_left", path: ["page", "zones", "main", 0, "settings", "body", "fa"], params: { locale: "fa" } },
        ]);
        expect(publishIssues(doc, manifest, ["fa", "en"]).map((issue) => issue.params?.locale)).toEqual(["fa", "en"]);
        const enOnly = pageOf([rich("s_rich_0001", "تمام", "Name: ⟦shop name⟧")]);
        expect(publishIssues(enOnly, manifest, ["fa"])).toEqual([]);
    });

    it("finds placeholders in FAQ answers and one per localized value", () => {
        const doc = pageOf([faq("s_faq_00001", [{ q: { fa: "⟦پرسش⟧ ⟦دوم⟧" }, a: { fa: "⟦پاسخ⟧" } }])]);
        expect(publishIssues(doc, manifest, ["fa"]).map((issue) => issue.path.join("."))).toEqual([
            "page.zones.main.0.settings.items.0.q.fa",
            "page.zones.main.0.settings.items.0.a.fa",
        ]);
    });
});

describe("derived text", () => {
    const doc = pageOf([
        heading("s_heading1", { intro: { fa: "معرفی کوتاه", en: "A short intro" } }),
        rich("s_rich_0001", "متن اصلی صفحه که بلند است.", "The main text of the page."),
        faq("s_faq_00001", [
            { q: { fa: "پرسش یک", en: "Q one" }, a: { fa: "پاسخ یک", en: "A one" } },
            { q: { fa: "بی‌پاسخ" }, a: { fa: "" } },
            { q: { fa: "پرسش دو" }, a: { fa: "پاسخ دو" } },
        ]),
        faq("s_faq_00002", [{ q: { fa: "پنهان" }, a: { fa: "پنهان" } }], true),
    ]);

    it("pageExcerpt summarizes in the locale with Persian fallback, cut at a word", () => {
        expect(pageExcerpt(doc, "en")).toBe("A short intro. The main text of the page. A one. پاسخ دو.");
        expect(pageExcerpt(doc, "fa", 20)).toMatch(/…$/);
        expect(Array.from(pageExcerpt(doc, "fa", 20)).length).toBeLessThanOrEqual(20);
        expect(pageExcerpt(pageOf([]), "fa")).toBe("");
    });

    it("pageExcerpt ends every line as a sentence (no run-on heading + text)", () => {
        const lines = pageOf([
            {
                id: "s_rich_0002",
                type: "bazaar.rich_text",
                v: 1,
                settings: {
                    body: {
                        fa: {
                            v: 1,
                            blocks: [
                                { t: "h2", text: "درباره ما" },
                                { t: "p", runs: [{ text: "ما فروشگاهی کوچک هستیم؟" }] },
                            ],
                        },
                    },
                },
            },
        ]);
        expect(pageExcerpt(lines, "fa")).toBe("درباره ما. ما فروشگاهی کوچک هستیم؟");
    });

    it("pageHasLocaleContent needs copy of a shown section in that language", () => {
        expect(pageHasLocaleContent(doc, "en")).toBe(true);
        expect(pageHasLocaleContent(pageOf([rich("s_rich_0001", "فقط فارسی")]), "en")).toBe(false);
        expect(pageHasLocaleContent(pageOf([heading("s_heading1", { intro: { fa: "x", en: "  " } })]), "en")).toBe(false);
        const hiddenEn = { ...rich("s_rich_0001", "فارسی", "English"), hidden: { mobile: true, desktop: true } };
        expect(pageHasLocaleContent(pageOf([hiddenEn]), "en")).toBe(false);
        expect(pageHasLocaleContent(null, "en")).toBe(false);
    });

    it("pageShowsAddress only for a shown contact section that keeps the address on", () => {
        const contact = (settings: Record<string, unknown>, hidden?: boolean): SectionInstance => ({
            id: "s_contact_01",
            type: "bazaar.contact_details",
            v: 1,
            settings,
            ...(hidden ? { hidden: { mobile: true, desktop: true } } : {}),
        });
        expect(pageShowsAddress(pageOf([rich("s_rich_0001", "x")]))).toBe(false);
        expect(pageShowsAddress(pageOf([contact({ show_address: true })]))).toBe(true);
        expect(pageShowsAddress(pageOf([contact({})]))).toBe(true);
        expect(pageShowsAddress(pageOf([contact({ show_address: false })]))).toBe(false);
        expect(pageShowsAddress(pageOf([contact({ show_address: true }, true)]))).toBe(false);
    });

    it("faqEntries lists answered questions of shown FAQ sections", () => {
        expect(faqEntries(doc, "en")).toEqual([
            { q: "Q one", a: "A one" },
            { q: "پرسش دو", a: "پاسخ دو" },
        ]);
    });

    it("hasScheduledSlides spots a slide window", () => {
        expect(hasScheduledSlides(doc)).toBe(false);
        const banner = pageOf([
            {
                id: "s_banner_001",
                type: "bazaar.image_banner",
                v: 1,
                settings: {
                    slides: [{ id: "sl_000001", image: { media_id: 1 }, alt: { fa: "x" }, ends_at: "2030-01-01T00:00:00.000Z" }],
                },
            },
        ]);
        expect(hasScheduledSlides(banner)).toBe(true);
    });
});

describe("the merged editor view", () => {
    const design: DesignDocument = defaultDesign(manifest);
    const page = pageOf([heading()]);

    it("with / split round-trips and leaves the design untouched", () => {
        const merged = withPageComposition(design, page.page);
        expect(merged.pages[CONTENT_PAGE]).toBe(page.page);
        expect(design.pages[CONTENT_PAGE]).toBeUndefined();
        const split = splitPageComposition(merged);
        expect(split.page).toBe(page.page);
        expect(split.design).toEqual(design);
        expect(splitPageComposition(design)).toEqual({ design, page: null });
    });

    it("commands, the page definition and hints work on the merged view", () => {
        const merged = withPageComposition(design, page.page);
        expect(pageDefinitionOf(manifest, CONTENT_PAGE)?.key).toBe(CONTENT_PAGE);
        const inserted = applyCommand(merged, manifest, {
            op: "insert",
            page: CONTENT_PAGE,
            zone: "main",
            index: 1,
            type: "bazaar.faq",
        });
        expect(inserted.ok).toBe(true);
        if (!inserted.ok) return;
        expect(inserted.doc.pages[CONTENT_PAGE]!.zones.main!.map((s) => s.type)).toEqual(["bazaar.page_heading", "bazaar.faq"]);
        const footer = applyCommand(merged, manifest, {
            op: "hide",
            page: CONTENT_PAGE,
            id: "d_footer_about",
            device: "both",
            hidden: true,
        });
        expect(footer.ok).toBe(true);
        if (footer.ok) expect(footer.doc.site.zones.footer!.find((s) => s.id === "d_footer_about")!.hidden).toBeDefined();
        const hero = applyCommand(merged, manifest, {
            op: "insert",
            page: CONTENT_PAGE,
            zone: "main",
            index: 0,
            type: "bazaar.hero",
        });
        expect(hero.ok).toBe(false);
        const { page: hints } = runHints(merged, manifest, CONTENT_PAGE, undefined, {
            contentPage: { title: { fa: "قوانین" }, seoDescription: { fa: "" }, preset: "terms", displayStatus: "published" },
        });
        expect(hints.map((hint) => hint.id)).toEqual(["legal_review", "missing_seo_description"]);
        const fresh = runHints(merged, manifest, CONTENT_PAGE, undefined, {
            contentPage: { title: { fa: "قوانین" }, seoDescription: { fa: "" }, preset: "terms", displayStatus: "draft" },
        });
        expect(
            fresh.page.map((hint) => hint.id),
            "no SEO nag on a page never published",
        ).toEqual(["legal_review"]);
        const empty = runHints(withPageComposition(design, { zones: { main: [] }, settings: {} }), manifest, CONTENT_PAGE);
        expect(empty.page.map((hint) => hint.id)).toEqual(["empty_page"]);
    });

    it("mergeRefs joins the maps, the page winning", () => {
        const a: RefMaps = { media: { "1": "a" }, collections: {}, categories: { "3": "a" }, links: { "shop_page:1": "a" } };
        const b: RefMaps = { media: { "2": "b" }, collections: { "4": "b" }, categories: { "3": "b" }, links: {} };
        expect(mergeRefs(a, b)).toEqual({
            media: { "1": "a", "2": "b" },
            collections: { "4": "b" },
            categories: { "3": "b" },
            links: { "shop_page:1": "a" },
        });
    });
});
