import { describe, expect, it } from "vitest";

import { BAZAAR_MANIFEST } from "../templates/bazaar";

import { runHints, translationHint } from "./hints";
import { applyText, countMissing, missingLocales, shownText, textIn, translatableTexts, withText } from "./i18n";
import type { SectionInstance } from "./types";
import { defaultDesign, validateDocument } from "./validate";

const manifest = BAZAAR_MANIFEST;

describe("shownText (the storefront's fallback)", () => {
    it.each([
        [{ fa: "سلام", en: "Hi" }, "fa", "setting", "سلام"],
        [{ fa: "سلام", en: "Hi" }, "en", "setting", "Hi"],
        [{ fa: "سلام" }, "en", "setting", "سلام"],
        [{ fa: "", en: "Hi" }, "fa", "setting", null],
        [{ fa: "  " }, "en", "setting", null],
        [null, "fa", "setting", null],
        [{ en: "Cart" }, "fa", "label", "Cart"],
        [{ fa: "سبد" }, "en", "label", "سبد"],
    ] as const)("%j in %s (%s) → %j", (value, locale, rule, expected) => {
        expect(shownText(value, locale, rule)).toBe(expected);
    });
});

describe("withText", () => {
    it("writes one locale and keeps the other", () => {
        expect(withText({ fa: "سلام" }, "en", " Hi ")).toEqual({ fa: "سلام", en: "Hi" });
        expect(withText({ fa: "سلام", en: "Hi" }, "fa", "درود")).toEqual({ fa: "درود", en: "Hi" });
    });
    it("drops an emptied secondary locale and keeps fa as the stored shape's key", () => {
        expect(withText({ fa: "سلام", en: "Hi" }, "en", "")).toEqual({ fa: "سلام" });
        expect(withText({ fa: "سلام", en: "Hi" }, "fa", "")).toEqual({ fa: "", en: "Hi" });
    });
    it("is null once no locale has text", () => {
        expect(withText({ fa: "سلام" }, "fa", "  ")).toBeNull();
        expect(withText(null, "en", "")).toBeNull();
    });
    it("label shape keeps only the locales with text", () => {
        expect(withText({ fa: "سبد" }, "en", "Cart", "label")).toEqual({ fa: "سبد", en: "Cart" });
        expect(withText({ fa: "سبد", en: "Cart" }, "fa", "", "label")).toEqual({ en: "Cart" });
    });
});

describe("missingLocales", () => {
    it("names the empty locales of a text that has some", () => {
        expect(missingLocales({ fa: "سلام" })).toEqual(["en"]);
        expect(missingLocales({ fa: "", en: "Hi" })).toEqual(["fa"]);
        expect(missingLocales({ fa: "سلام", en: "Hi" })).toEqual([]);
    });
    it("an empty text is not missing anything (nothing to translate)", () => {
        expect(missingLocales(null)).toEqual([]);
        expect(missingLocales({ fa: "" })).toEqual([]);
    });
    it("only counts the served locales", () => {
        expect(missingLocales({ fa: "سلام" }, ["fa"])).toEqual([]);
    });
});

const sectionOf = (type: string, settings: Record<string, unknown>): SectionInstance => ({
    id: "s_test_1",
    type,
    v: 1,
    settings,
});

describe("translatableTexts", () => {
    it("lists plain texts, slides, promises, columns and link labels with their paths", () => {
        const links = manifest.sections["bazaar.footer_links"]!;
        const texts = translatableTexts(links.settings, {
            columns: [
                {
                    id: "fc_one",
                    title: { fa: "راهنما", en: "Help" },
                    source: "links",
                    links: [
                        { id: "fl_a", link: { v: 1, kind: "deals", label: { fa: "تخفیف" } } },
                        { id: "fl_b", link: { v: 1, kind: "page", key: "cart" } },
                    ],
                },
                { id: "fc_two", title: { fa: "دسته‌ها" }, source: "top_categories", links: [] },
            ],
        });
        expect(texts.map((text) => [text.part, text.path])).toEqual([
            ["column_title", [0, "title"]],
            ["link_label", [0, "links", 0, "link", "label"]],
            ["column_title", [1, "title"]],
        ]);
        expect(texts[1]!.shape).toBe("label");
        expect(countMissing(texts)).toBe(2);
    });

    it("walks slides by the field's parts", () => {
        const hero = manifest.sections["bazaar.hero"]!;
        const slides = hero.settings.find((field) => field.kind === "slides")!;
        const texts = translatableTexts([slides], {
            [slides.key]: [{ id: "sl_one_1", image: { media_id: 1 }, link: null, alt: { fa: "بنر" }, title: { fa: "حراج" } }],
        });
        expect(texts[0]).toMatchObject({ part: "slide_alt", path: [0, "alt"], required: true });
        expect(texts.some((text) => text.part === "slide_title")).toBe(true);
    });

    it("lists each FAQ item's question and answer, and writes a translation back in place", () => {
        const faq = manifest.sections["bazaar.faq"]!;
        const field = faq.settings.find((candidate) => candidate.kind === "faq_items")!;
        const settings = { [field.key]: [{ id: "q_one", q: { fa: "ارسال؟" }, a: { fa: "دو روزه" } }] };
        const texts = translatableTexts([field], settings);
        expect(texts.map((text) => [text.part, text.path, text.multiline])).toEqual([
            ["faq_question", [0, "q"], false],
            ["faq_answer", [0, "a"], true],
        ]);
        expect(countMissing(texts, ["fa", "en"])).toBe(2);
        const next = applyText(settings, texts[1]!, "en", "Two days") as { a: { fa: string; en?: string } }[];
        expect(next[0]!.a).toEqual({ fa: "دو روزه", en: "Two days" });
    });
});

describe("applyText", () => {
    it("writes the locale at the text's path and validates", () => {
        const doc = defaultDesign(manifest);
        const footer = doc.site!.zones.footer!;
        const section = footer.find((candidate) => candidate.type === "bazaar.footer_links")!;
        const texts = translatableTexts(manifest.sections[section.type]!.settings, section.settings);
        const title = texts.find((text) => text.part === "column_title")!;
        const next = applyText(section.settings, title, "en", "Browse") as { title: { en?: string } }[];
        expect(next[title.index!]!.title.en).toBe("Browse");
        expect(textIn(next[title.index!]!.title, "fa")).not.toBe("");
        section.settings = { ...section.settings, columns: next };
        expect(validateDocument(doc, manifest).errors).toEqual([]);
    });

    it("removes a cleared optional text and a cleared label", () => {
        const settings = {
            columns: [
                {
                    id: "fc_one",
                    title: { fa: "راهنما" },
                    source: "links",
                    links: [{ id: "fl_a", link: { v: 1, kind: "deals", label: { en: "Deals" } } }],
                },
            ],
        };
        const next = applyText(settings, { field: "columns", path: [0, "links", 0, "link", "label"], shape: "label" }, "en", "");
        expect((next as { links: { link: object }[] }[])[0]!.links[0]!.link).toEqual({ v: 1, kind: "deals" });
        expect(applyText({ title: { fa: "x" } }, { field: "title", path: [], shape: "localized" }, "fa", "")).toBeNull();
    });
});

describe("translation hint", () => {
    it("is a tip with a translate action, only for served locales", () => {
        const section = sectionOf("bazaar.footer_about", { title: { fa: "دربارهٔ ما" } });
        const hint = translationHint(section, manifest);
        expect(hint).toMatchObject({ id: "translation_missing", level: "tip", action: { kind: "translate" } });
        expect(translationHint(section, manifest, ["fa"])).toBeNull();
    });

    it("runs on the site-wide footer sections a page shows", () => {
        const doc = defaultDesign(manifest);
        const about = doc.site!.zones.footer!.find((section) => section.type === "bazaar.footer_about")!;
        about.settings = { ...about.settings, title: { fa: "فروشگاه ما" } };
        const hints = runHints(doc, manifest, "home");
        const entry = hints.sections.find((candidate) => candidate.sectionId === about.id);
        expect(entry?.hints.map((hint) => hint.id)).toContain("translation_missing");
    });
});
