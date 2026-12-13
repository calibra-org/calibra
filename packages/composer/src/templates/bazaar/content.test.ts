import { describe, expect, it } from "vitest";

import { CONTENT_PAGE, pageDefinitionOf } from "../../core/manifest";
import { publishIssues } from "../../core/page";
import { validatePageDocument } from "../../core/validate";

import { CONTENT_SECTIONS } from "./content";
import { CONTENT_PRESETS } from "./content-presets";
import { BAZAAR_MANIFEST } from "./index";

const manifest = BAZAAR_MANIFEST;
const definition = manifest.contentPage!;
const main = definition.zones.find((zone) => zone.key === "main")!;
const document = (page: ReturnType<(typeof CONTENT_PRESETS)[number]["composition"]>) => ({ schema: 1, template: "bazaar", page });

describe("the bazaar content page", () => {
    it("is the manifest's content page, after its main zone the site footer", () => {
        expect(pageDefinitionOf(manifest, CONTENT_PAGE)).toBe(definition);
        expect(definition.zones.map((zone) => [zone.key, zone.site === true])).toEqual([
            ["main", false],
            ["footer", true],
        ]);
        expect(definition.limits).toEqual({ maxSectionsPerPage: 40, maxDocumentBytes: 196_608 });
        expect(Object.keys(manifest.pages)).not.toContain(CONTENT_PAGE);
    });

    it("registers every new section, named for the content page only", () => {
        for (const section of CONTENT_SECTIONS) {
            expect(manifest.sections[section.type]).toBe(section);
            expect(section.pages).toEqual([CONTENT_PAGE]);
            expect(main.accepts).toContain(section.type);
        }
    });

    it("every type the main zone accepts names the content page and the main zone", () => {
        for (const type of main.accepts) {
            const section = manifest.sections[type]!;
            expect(section.pages, type).toContain(CONTENT_PAGE);
            expect(section.zones, type).toContain("main");
        }
    });

    it("never accepts the home banner sections, product / category built-ins (but cat_text) or footer blocks", () => {
        for (const type of ["hero", "promo_tiles", "banner_pair"]) expect(main.accepts).not.toContain(`bazaar.${type}`);
        for (const type of main.accepts) {
            expect(type.startsWith("bazaar.pdp_"), type).toBe(false);
            expect(type.startsWith("bazaar.footer_"), type).toBe(false);
            if (type.startsWith("bazaar.cat_")) expect(type).toBe("bazaar.cat_text");
        }
        expect(manifest.sections["bazaar.hero"]!.pages).not.toContain(CONTENT_PAGE);
    });

    it("keeps message keys under composer.sections.<type>", () => {
        for (const section of CONTENT_SECTIONS) {
            const name = section.type.slice("bazaar.".length);
            expect(section.label).toBe(`composer.sections.${name}.label`);
            for (const field of section.settings) {
                if (field.key === "width") continue;
                expect(field.label.startsWith(`composer.sections.${name}.fields.`), field.key).toBe(true);
            }
        }
    });
});

describe("presets", () => {
    it("has the nine presets, the six recommended ones and the four legal ones", () => {
        expect(CONTENT_PRESETS.map((preset) => preset.key)).toEqual([
            "blank",
            "about",
            "contact",
            "faq",
            "terms",
            "privacy",
            "returns",
            "shipping",
            "landing",
        ]);
        expect(CONTENT_PRESETS.filter((preset) => preset.recommended).map((preset) => preset.key)).toEqual([
            "about",
            "contact",
            "terms",
            "privacy",
            "returns",
            "shipping",
        ]);
        expect(CONTENT_PRESETS.filter((preset) => preset.legal).map((preset) => preset.key)).toEqual([
            "terms",
            "privacy",
            "returns",
            "shipping",
        ]);
        expect(definition.presets).toBe(CONTENT_PRESETS);
    });

    for (const preset of CONTENT_PRESETS) {
        for (const locales of [["fa"], ["fa", "en"]] as const) {
            it(`${preset.key} validates for ${locales.join("+")}`, () => {
                const result = validatePageDocument(document(preset.composition(locales)), manifest);
                expect(result.errors).toEqual([]);
                const json = JSON.stringify(result.document);
                if (locales.length === 1) expect(json).not.toMatch(/"en":/);
                else if (preset.key !== "blank") expect(json).toMatch(/"en":/);
            });
        }

        it(`${preset.key} has fresh section ids on every call and never a hero`, () => {
            const ids = (page: ReturnType<typeof preset.composition>) => page.zones.main!.map((section) => section.id);
            const a = preset.composition(["fa"]);
            const b = preset.composition(["fa"]);
            expect(ids(a).some((id) => ids(b).includes(id))).toBe(false);
            expect(a.zones.main!.some((section) => section.type === "bazaar.hero")).toBe(false);
            expect(Object.keys(a.zones)).toEqual(["main"]);
        });

        it(`${preset.key} with a placeholder cannot be published in fa; filled in, it can`, () => {
            const doc = validatePageDocument(document(preset.composition(["fa"])), manifest).document;
            const json = JSON.stringify(doc);
            const issues = publishIssues(doc, manifest, ["fa"]);
            if (json.includes("⟦")) {
                expect(issues.some((issue) => issue.code === "placeholder_left")).toBe(true);
                const filled = JSON.parse(json.replace(/⟦[^⟧]*⟧/g, "x"));
                expect(publishIssues(filled, manifest, ["fa"])).toEqual([]);
            } else {
                expect(issues).toEqual([]);
            }
        });
    }

    it("legal presets show the update date and a table of contents", () => {
        for (const key of ["terms", "privacy", "returns"]) {
            const page = CONTENT_PRESETS.find((preset) => preset.key === key)!.composition(["fa"]);
            const [head, body] = page.zones.main!;
            expect(head!.settings.show_updated).toBe(true);
            expect(body!.settings.toc).toBe(true);
        }
    });

    it("the returns preset keeps the legal minimum window", () => {
        const page = CONTENT_PRESETS.find((preset) => preset.key === "returns")!.composition(["fa"]);
        expect(JSON.stringify(page)).toContain("حداقل ۷ روز کاری");
    });

    it("preset slugs are valid and unique", () => {
        const slugs = CONTENT_PRESETS.map((preset) => preset.slug).filter(Boolean);
        expect(new Set(slugs).size).toBe(slugs.length);
        for (const slug of slugs) expect(slug).toMatch(/^[a-z]+$/);
    });
});
