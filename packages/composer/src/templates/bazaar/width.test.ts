import { describe, expect, it } from "vitest";

import type { SegmentedField } from "../../core/fields";
import type { DesignDocument, SectionInstance } from "../../core/types";
import { defaultDesign, normalizeDesign, validateDocument } from "../../core/validate";

import { HERO, IMAGE_BANNER } from "./banners";
import { BAZAAR_MANIFEST } from "./index";
import { SECTION_WIDTHS, sectionWidth, widthField } from "./shared";

const manifest = BAZAAR_MANIFEST;
const fresh = (): DesignDocument => structuredClone(defaultDesign(manifest));
const hero = (doc: DesignDocument): SectionInstance => doc.pages.home!.zones.main!.find((s) => s.id === "d_hero")!;

function withHeroWidth(value: unknown): DesignDocument {
    const doc = fresh();
    const section = hero(doc);
    section.settings = { ...section.settings, width: value };
    return doc;
}

describe("section width field", () => {
    it("is a segmented contained | full choice, contained by default, previewed by attribute", () => {
        const field = widthField as SegmentedField;
        expect(field.kind).toBe("segmented");
        expect(field.options.map((option) => option.value)).toEqual([...SECTION_WIDTHS]);
        expect(field.default).toBe("contained");
        expect(field.preview).toBe("attribute");
        expect(field.options.every((option) => typeof option.icon === "string")).toBe(true);
    });

    it.each([HERO, IMAGE_BANNER])("$type carries it in the appearance group", (definition) => {
        expect(definition.settings.find((field) => field.key === "width")).toBe(widthField);
    });

    it("only the full-bleed candidates carry it", () => {
        const carriers = Object.values(manifest.sections)
            .filter((definition) => definition.settings.some((field) => field.key === "width"))
            .map((definition) => definition.type)
            .sort();
        /** `rich_text` reuses it as the reading width: contained is the reading column, full the page container. */
        expect(carriers).toEqual(["bazaar.hero", "bazaar.image_banner", "bazaar.rich_text"]);
    });

    it("the shipped default composition keeps today's contained hero", () => {
        expect(hero(fresh()).settings.width).toBe("contained");
    });
});

describe("section width validation", () => {
    it.each(["contained", "full"])("accepts %s", (value) => {
        const { errors, document } = validateDocument(withHeroWidth(value), manifest);
        expect(errors).toEqual([]);
        expect(hero(document).settings.width).toBe(value);
    });

    it.each(["wide", "FULL", "", 1, true, null, { value: "full" }])("rejects %o", (value) => {
        const { errors } = validateDocument(withHeroWidth(value), manifest);
        expect(errors).toContainEqual(
            expect.objectContaining({
                code: "setting_invalid",
                path: ["pages", "home", "zones", "main", 0, "settings", "width"],
            }),
        );
    });

    it("an older document without the setting reads (and validates) as contained", () => {
        const doc = fresh();
        delete hero(doc).settings.width;
        expect(hero(normalizeDesign(doc, manifest)).settings.width).toBe("contained");
        const { errors, document } = validateDocument(doc, manifest);
        expect(errors).toEqual([]);
        expect(hero(document).settings.width).toBe("contained");
    });

    it("the read path drops an invalid stored value back to contained", () => {
        expect(hero(normalizeDesign(withHeroWidth("edge"), manifest)).settings.width).toBe("contained");
    });
});

describe("sectionWidth", () => {
    it.each([
        [{ width: "full" }, "full"],
        [{ width: "contained" }, "contained"],
        [{}, "contained"],
        [{ width: "wide" }, "contained"],
    ] as const)("%o → %s", (settings, expected) => {
        expect(sectionWidth(settings)).toBe(expected);
    });
});
