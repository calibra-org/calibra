import { describe, expect, it } from "vitest";

import { settingsDefaults } from "../../core/fields";
import { runHints } from "../../core/hints";
import { applyCommand, type Command } from "../../core/ops";
import type { DesignDocument, SectionInstance } from "../../core/types";
import { defaultDesign, normalizeDesign, type RefResolver, validateDesign, validateDocument } from "../../core/validate";

import {
    CATEGORY_RAIL,
    COLLECTION_RAIL,
    FOR_YOU_RAIL,
    HOME_CLASSIC_SECTIONS,
    HOME_NEW_SECTIONS,
    HOME_PAGE,
    SERVICE_BADGE_ICONS,
    SERVICE_BADGE_PRESETS,
    SERVICE_BADGES,
    STORY,
} from "./home";
import { BAZAAR_MANIFEST } from "./index";

const manifest = BAZAAR_MANIFEST;
const fresh = (): DesignDocument => structuredClone(defaultDesign(manifest));
const main = (doc: DesignDocument): SectionInstance[] => doc.pages.home!.zones.main!;
const find = (doc: DesignDocument, id: string) => main(doc).find((s) => s.id === id)!;
const errorCodes = (doc: unknown) => validateDocument(doc, manifest).errors.map((issue) => issue.code);

function apply(doc: DesignDocument, command: Command): DesignDocument {
    const result = applyCommand(doc, manifest, command);
    if (!result.ok) throw new Error(result.reason.key);
    return result.doc;
}

/** Inserts `type` (with `preset`) at the end of the home and returns the doc + the new section. */
function insert(type: string, preset?: string, doc = fresh()) {
    const next = apply(doc, { op: "insert", page: "home", zone: "main", index: main(doc).length, type, preset });
    return { doc: next, section: main(next).at(-1)! };
}

const allowAll: RefResolver = {
    media: async (ids) => new Set(ids),
    collections: async (ids) => new Set(ids),
    categories: async (ids) => new Set(ids),
};
const allowNone: RefResolver = {
    media: async () => new Set(),
    collections: async () => new Set(),
    categories: async () => new Set(),
};

describe("home catalogue registration", () => {
    it("registers every home type in the manifest and in the main zone", () => {
        const accepts = HOME_PAGE.zones.find((z) => z.key === "main")!.accepts;
        for (const definition of [...HOME_CLASSIC_SECTIONS, ...HOME_NEW_SECTIONS]) {
            expect(manifest.sections[definition.type]).toBe(definition);
            expect(accepts).toContain(definition.type);
            expect(definition.pages).toContain("home");
            expect(definition.zones).toContain("main");
            expect(definition.presets.length).toBeGreaterThan(0);
        }
    });

    it("gives every type unique field keys, sensible ranges and in-range defaults", () => {
        for (const definition of [...HOME_CLASSIC_SECTIONS, ...HOME_NEW_SECTIONS]) {
            const keys = definition.settings.map((f) => f.key);
            expect(new Set(keys).size, definition.type).toBe(keys.length);
            for (const field of definition.settings) {
                if (field.kind === "range") {
                    expect(field.default).toBeGreaterThanOrEqual(field.min);
                    expect(field.default).toBeLessThanOrEqual(field.max);
                    expect((field.default - field.min) % field.step).toBe(0);
                }
                if (field.kind === "select" || field.kind === "segmented") {
                    expect(field.options.map((o) => o.value)).toContain(field.default);
                }
                if (field.kind === "tone") expect(field.allowed).toContain(field.default);
                if (field.kind === "text") expect(field.maxLength).toBeLessThanOrEqual(120);
            }
        }
    });

    it("every preset validates when inserted (settings, icons and texts)", () => {
        for (const definition of HOME_NEW_SECTIONS.concat(HOME_CLASSIC_SECTIONS)) {
            for (const preset of definition.presets) {
                const base = fresh();
                /** Make room for the unique classic types by removing their default instance first. */
                const existing = main(base).find((s) => s.type === definition.type);
                const doc = existing ? apply(base, { op: "remove", page: "home", id: existing.id }) : base;
                const { doc: next, section } = insert(definition.type, preset.key, doc);
                expect(section.settings, `${definition.type}/${preset.key}`).toMatchObject(preset.settings);
                expect(validateDocument(next, manifest).errors, `${definition.type}/${preset.key}`).toEqual([]);
            }
        }
    });

    it("the badge presets only use curated icons and stay within the item cap", () => {
        for (const items of Object.values(SERVICE_BADGE_PRESETS)) {
            expect(items.length).toBeGreaterThanOrEqual(3);
            expect(items.length).toBeLessThanOrEqual(4);
            for (const item of items) expect(SERVICE_BADGE_ICONS).toContain(item.icon as (typeof SERVICE_BADGE_ICONS)[number]);
        }
    });

    it("shared types name the product and listing zones they are meant for", () => {
        expect(COLLECTION_RAIL.pages).toEqual(["home", "product", "listing", "content"]);
        expect(COLLECTION_RAIL.zones).toEqual(expect.arrayContaining(["rails", "landing", "above_grid"]));
        expect(SERVICE_BADGES.zones).toEqual(expect.arrayContaining(["details", "landing", "above_grid"]));
    });
});

describe("home defaults are today's home", () => {
    it("the default composition fills every setting with the type's defaults", () => {
        for (const section of main(fresh())) {
            const definition = manifest.sections[section.type]!;
            const defaults = settingsDefaults(definition.settings);
            for (const [key, value] of Object.entries(defaults)) {
                if (key.startsWith("divider_")) continue;
                expect(section.settings[key], `${section.type}.${key}`).toEqual(value);
            }
        }
    });

    it("keeps today's titles, counts and looks", () => {
        const doc = fresh();
        expect(find(doc, "d_deals_rail").settings).toMatchObject({ title: null, count: 16, countdown: true, personalize: true });
        expect(find(doc, "d_best_sellers").settings).toMatchObject({ title: null, count: 9, rank: "best_selling" });
        expect(find(doc, "d_category_tiles").settings).toMatchObject({ count: 8, divider_before: "band" });
        expect(find(doc, "d_category_rails").settings).toMatchObject({ max_rails: 3, card: "boxed" });
        expect(find(doc, "d_offer_grids").settings).toMatchObject({
            max_grids: 4,
            personalize: true,
            keep_shopping: true,
            deals_card: true,
            price_band: true,
        });
        expect(find(doc, "d_top_rated").settings).toMatchObject({ min_rating: "any" });
        expect(find(doc, "d_newest_rail").settings).toMatchObject({ count: 12 });
        expect(find(doc, "d_promo_strip").settings).toMatchObject({ style: "deal" });
        expect(find(doc, "d_shortcuts").settings).toMatchObject({ account_links: true });
        expect(find(doc, "d_trust_strip").settings).toMatchObject({ tone: "muted" });
        expect(find(doc, "d_brands").settings).toMatchObject({ logos_only: false, divider_after: "band" });
    });

    it("a design stored before these settings existed reads back with the defaults", () => {
        const doc = fresh();
        for (const section of main(doc)) {
            const { divider_before, divider_after } = section.settings;
            section.settings = { divider_before, divider_after };
        }
        const normalized = normalizeDesign(doc, manifest);
        expect(normalized).toEqual(fresh());
    });
});

describe("home settings validation (what the API enforces on every write)", () => {
    const cases: [string, (doc: DesignDocument) => void, string][] = [
        ["a count above the cap", (d) => (find(d, "d_deals_rail").settings.count = 17), "setting_invalid"],
        ["a count off its step", (d) => (find(d, "d_best_sellers").settings.count = 4), "setting_invalid"],
        ["a fractional count", (d) => (find(d, "d_newest_rail").settings.count = 6.5), "setting_invalid"],
        ["an unknown strip style", (d) => (find(d, "d_promo_strip").settings.style = "neon"), "setting_invalid"],
        ["a tone the section does not offer", (d) => (find(d, "d_trust_strip").settings.tone = "accent"), "setting_invalid"],
        ["a toggle as a string", (d) => (find(d, "d_shortcuts").settings.account_links = "yes"), "setting_invalid"],
        ["personal mode as a string", (d) => (find(d, "d_deals_rail").settings.personalize = "on"), "setting_invalid"],
        ["personal cards as a number", (d) => (find(d, "d_offer_grids").settings.personalize = 1), "setting_invalid"],
        ["a deals-card switch as a string", (d) => (find(d, "d_offer_grids").settings.deals_card = "no"), "setting_invalid"],
        ["a price-band switch as a number", (d) => (find(d, "d_offer_grids").settings.price_band = 0), "setting_invalid"],
        ["an unknown best-seller rank", (d) => (find(d, "d_best_sellers").settings.rank = "hot"), "setting_invalid"],
        ["an unknown rating floor", (d) => (find(d, "d_top_rated").settings.min_rating = "5"), "setting_invalid"],
        ["HTML in a title", (d) => (find(d, "d_deals_rail").settings.title = { fa: "<img src=x onerror=1>" }), "text_html"],
        ["an overlong title", (d) => (find(d, "d_newest_rail").settings.title = { fa: "ت".repeat(61) }), "text_too_long"],
        [
            "a bidi override in a subtitle",
            (d) => (find(d, "d_recently_viewed").settings.subtitle = { fa: `a${String.fromCodePoint(0x202e)}b` }),
            "text_control_chars",
        ],
        ["a title that is not localized text", (d) => (find(d, "d_brands").settings.title = "Brands"), "setting_invalid"],
    ];
    it.each(cases)("refuses %s", (_name, mutate, code) => {
        const doc = fresh();
        mutate(doc);
        expect(errorCodes(doc)).toContain(code);
    });

    it("Phase 2: trending ranks and the for-you sources behind the harness gate are valid choices (§6.9)", () => {
        const doc = fresh();
        find(doc, "d_best_sellers").settings.rank = "trending";
        find(doc, "d_offer_grids").settings.price_band = false;
        expect(errorCodes(doc)).toEqual([]);
        for (const source of ["trending_categories", "picked"]) {
            const { doc: withRail } = insert(FOR_YOU_RAIL.type);
            main(withRail).at(-1)!.settings.source = source;
            expect(errorCodes(withRail)).toEqual([]);
        }
        const { doc: rail } = insert(CATEGORY_RAIL.type);
        main(rail).at(-1)!.settings.sort = "trending";
        expect(errorCodes(rail).filter((code) => code === "setting_invalid")).toEqual([]);
    });

    it("Related to items you viewed: gallery-only, once per page, browsing source, a public fallback rail (§6.9)", () => {
        expect(main(fresh()).some((section) => section.type === FOR_YOU_RAIL.type)).toBe(false);
        const { doc, section } = insert(FOR_YOU_RAIL.type);
        expect(section.settings).toMatchObject({ source: "browsing", count: 12, fallback: "best_selling", title: null });
        expect(errorCodes(doc)).toEqual([]);
        expect(applyCommand(doc, manifest, { op: "duplicate", page: "home", id: section.id }).ok).toBe(false);
        const bad = structuredClone(doc);
        main(bad).at(-1)!.settings.source = "everything";
        expect(errorCodes(bad)).toContain("setting_invalid");
        const short = structuredClone(doc);
        main(short).at(-1)!.settings.count = 5;
        expect(errorCodes(short)).toContain("setting_invalid");
    });

    it("accepts a merchant's own titles in both languages, trimmed", () => {
        const doc = fresh();
        find(doc, "d_deals_rail").settings.title = { fa: "  تخفیف‌های امروز  ", en: "Today's deals" };
        const result = validateDocument(doc, manifest);
        expect(result.errors).toEqual([]);
        expect(find(result.document, "d_deals_rail").settings.title).toEqual({ fa: "تخفیف‌های امروز", en: "Today's deals" });
    });

    it("refuses a second copy of a unique classic block, allows up to the cap of a duplicable type", () => {
        expect(applyCommand(fresh(), manifest, { op: "duplicate", page: "home", id: "d_deals_rail" }).ok).toBe(false);
        let doc = fresh();
        for (let i = 0; i < CATEGORY_RAIL.limits.maxPerPage!; i += 1) doc = insert(CATEGORY_RAIL.type, undefined, doc).doc;
        const over = applyCommand(doc, manifest, {
            op: "insert",
            page: "home",
            zone: "main",
            index: 0,
            type: CATEGORY_RAIL.type,
        });
        expect(over.ok).toBe(false);
    });

    it("story: refuses script links, multi-line abuse and markup; keeps shop paths and https", () => {
        const { doc, section } = insert(STORY.type);
        const at = (d: DesignDocument) => main(d).find((s) => s.id === section.id)!;
        const bad = structuredClone(doc);
        at(bad).settings.link = "javascript:alert(1)";
        at(bad).settings.body = { fa: "a\nb\nc\nd\ne\nf" };
        at(bad).settings.cta = { fa: "<a href=x>go</a>" };
        expect(errorCodes(bad)).toEqual(expect.arrayContaining(["link_invalid", "text_html"]));
        expect(errorCodes(bad).length).toBeGreaterThanOrEqual(3);

        for (const link of ["/category/phones", "https://example.com/about"]) {
            const ok = structuredClone(doc);
            at(ok).settings.link = link;
            at(ok).settings.title = { fa: "داستان ما" };
            at(ok).settings.body = { fa: "خط اول\nخط دوم" };
            expect(validateDocument(ok, manifest).errors).toEqual([]);
        }
    });

    it("service badges: refuses icons outside the curated list and more than four promises", () => {
        const { doc, section } = insert(SERVICE_BADGES.type, "shipping");
        const at = (d: DesignDocument) => main(d).find((s) => s.id === section.id)!;
        const bad = structuredClone(doc);
        (at(bad).settings.items as { icon: string }[])[0]!.icon = "Skull";
        expect(errorCodes(bad)).toContain("setting_invalid");
        const many = structuredClone(doc);
        at(many).settings.items = [...SERVICE_BADGE_PRESETS.shipping!, ...SERVICE_BADGE_PRESETS.payment!];
        expect(errorCodes(many)).toContain("setting_invalid");
    });

    it("pickers point at the shop's own collections, categories and images only", async () => {
        let { doc } = insert(COLLECTION_RAIL.type);
        main(doc).at(-1)!.settings.collection = { id: 7 };
        doc = insert(CATEGORY_RAIL.type, undefined, doc).doc;
        main(doc).at(-1)!.settings.category = { id: 9 };
        doc = insert(STORY.type, undefined, doc).doc;
        main(doc).at(-1)!.settings.image = { media_id: 11 };

        expect((await validateDesign(doc, manifest, allowAll)).errors).toEqual([]);
        const foreign = (await validateDesign(doc, manifest, allowNone)).errors.map((issue) => issue.code);
        expect(foreign).toEqual(expect.arrayContaining(["collection_not_found", "category_not_found", "media_not_found"]));
    });

    it("an empty required picker is a warning (saved, publishable), not an error", () => {
        const { doc } = insert(COLLECTION_RAIL.type);
        const result = validateDocument(doc, manifest);
        expect(result.errors).toEqual([]);
        expect(result.warnings.map((issue) => issue.code)).toContain("picker_empty");
    });
});

describe("home hints", () => {
    const hintIds = (doc: DesignDocument, id: string, refs?: Parameters<typeof runHints>[3]) =>
        /** One served language: the section rules alone (translation tips are tested in `core/i18n.test.ts`). */
        (runHints(doc, manifest, "home", refs, { locales: ["fa"] }).sections.find((s) => s.sectionId === id)?.hints ?? []).map(
            (h) => h.id,
        );

    it("the default home asks only for the promo tiles' first banner", () => {
        const sections = runHints(fresh(), manifest, "home").sections;
        expect(sections.map((entry) => [entry.sectionId, entry.hints.map((hint) => hint.id)])).toEqual([
            ["d_promo_tiles", ["slides_empty"]],
        ]);
    });

    it("asks to pick the collection, then warns when it is empty or picked twice", () => {
        let { doc, section } = insert(COLLECTION_RAIL.type);
        expect(hintIds(doc, section.id)).toContain("empty_collection");
        main(doc).at(-1)!.settings.collection = { id: 3 };
        expect(hintIds(doc, section.id)).not.toContain("empty_collection");
        const refs = { collectionEmpty: (id: number) => id === 3, mediaAspect: () => undefined };
        expect(hintIds(doc, section.id, refs)).toContain("collection_empty");

        const second = insert(COLLECTION_RAIL.type, undefined, doc);
        doc = second.doc;
        main(doc).at(-1)!.settings.collection = { id: 3 };
        expect(hintIds(doc, second.section.id)).toContain("duplicate_collection");
        expect(hintIds(doc, section.id)).not.toContain("duplicate_collection");
    });

    it("an empty picker speaks with the canvas placeholder's sentence and points at its field", () => {
        const { doc, section } = insert(CATEGORY_RAIL.type);
        const hints = runHints(doc, manifest, "home").sections.find((s) => s.sectionId === section.id)?.hints ?? [];
        expect(hints).toEqual([
            {
                id: "empty_category",
                level: "warning",
                message: "composer.sections.kit.empty.pick_category",
                action: { kind: "open_field", field: "category" },
            },
        ]);
    });

    it("the trust strip prefers the end and the deals band the top", () => {
        const moved = apply(fresh(), { op: "move", page: "home", id: "d_trust_strip", zone: "main", index: 3 });
        expect(hintIds(moved, "d_trust_strip")).toContain("prefer_last");
        const low = apply(fresh(), { op: "move", page: "home", id: "d_deals_rail", zone: "main", index: 12 });
        expect(hintIds(low, "d_deals_rail")).toContain("prefer_top");
    });

    it("badges: empty is a warning, fewer than three a tip, three or more nothing", () => {
        const { doc, section } = insert(SERVICE_BADGES.type, "shipping");
        expect(hintIds(doc, section.id)).toEqual([]);
        main(doc).at(-1)!.settings.items = SERVICE_BADGE_PRESETS.shipping!.slice(0, 2);
        expect(hintIds(doc, section.id)).toEqual(["badges_few"]);
        main(doc).at(-1)!.settings.items = [];
        expect(hintIds(doc, section.id)).toEqual(["badges_empty"]);
    });

    it("story: needs an image and a title; a button needs a link", () => {
        const { doc, section } = insert(STORY.type);
        expect(hintIds(doc, section.id)).toEqual(["story_empty"]);
        const story = main(doc).at(-1)!;
        story.settings.body = { fa: "از ما" };
        expect(hintIds(doc, section.id)).toEqual(["empty_image"]);
        story.settings.body = null;
        story.settings.image = { media_id: 1 };
        story.settings.title = { fa: "داستان ما" };
        story.settings.cta = { fa: "بیشتر" };
        expect(hintIds(doc, section.id)).toEqual(["story_cta_link"]);
        story.settings.link = "/about";
        expect(hintIds(doc, section.id)).toEqual([]);
    });
});
