import { describe, expect, it } from "vitest";

import { runHints } from "../../core/hints";
import { applyCommand } from "../../core/ops";
import type { DesignDocument, SectionInstance, Slide } from "../../core/types";
import { defaultDesign, validateDocument } from "../../core/validate";

import { HERO, IMAGE_BANNER, liveSlides, slideStatus, slidesFieldOf } from "./banners";
import { BAZAAR_MANIFEST } from "./index";

const manifest = BAZAAR_MANIFEST;
const NOW = Date.parse("2026-11-30T12:00:00Z");
const fresh = (): DesignDocument => structuredClone(defaultDesign(manifest));
const main = (doc: DesignDocument): SectionInstance[] => doc.pages.home!.zones.main!;

function slide(id: string, extra: Partial<Slide> = {}): Slide {
    return { id, image: { media_id: 7 }, link: { kind: "deals" }, alt: { fa: "بنر" }, ...extra };
}

function withHeroSlides(slides: unknown[]): DesignDocument {
    const doc = fresh();
    const hero = main(doc)[0]!;
    hero.settings = { ...hero.settings, source: null, slides };
    return doc;
}

describe("slideStatus / liveSlides", () => {
    it.each([
        [{}, "live"],
        [{ active: false }, "off"],
        [{ starts_at: "2026-12-01T00:00:00Z" }, "scheduled"],
        [{ ends_at: "2026-11-30T12:00:00Z" }, "ended"],
        [{ starts_at: "2026-11-30T12:00:00Z", ends_at: "2026-11-30T12:00:01Z" }, "live"],
        [{ active: false, ends_at: "2020-01-01T00:00:00Z" }, "off"],
    ] as const)("%o → %s", (extra, expected) => {
        expect(slideStatus(slide("sl_aaaaaa", extra), NOW)).toBe(expected);
    });

    it("keeps only live slides, in order", () => {
        const slides = [
            slide("sl_one111"),
            slide("sl_two222", { active: false }),
            slide("sl_thr333", { starts_at: "2027-01-01T00:00:00Z" }),
            slide("sl_fou444"),
        ];
        expect(liveSlides(slides, NOW).map((s) => s.id)).toEqual(["sl_one111", "sl_fou444"]);
    });
});

describe("slides validation", () => {
    it("keeps active: false and drops active: true (the default)", () => {
        const doc = withHeroSlides([slide("sl_off111", { active: false }), slide("sl_on2222", { active: true })]);
        const { errors, document } = validateDocument(doc, manifest);
        expect(errors).toEqual([]);
        const slides = main(document)[0]!.settings.slides as Slide[];
        expect(slides[0]!.active).toBe(false);
        expect("active" in slides[1]!).toBe(false);
    });

    it("warns when every slide is switched off", () => {
        const doc = withHeroSlides([slide("sl_off111", { active: false })]);
        const { warnings } = validateDocument(doc, manifest, { now: NOW });
        expect(warnings.map((w) => w.code)).toContain("slides_all_expired");
    });

    it("rejects a non-boolean active", () => {
        const doc = withHeroSlides([{ ...slide("sl_bad111"), active: "no" }]);
        expect(validateDocument(doc, manifest).errors.map((e) => e.code)).toContain("setting_invalid");
    });

    it("refuses a setting command that would store an HTML title", () => {
        const doc = withHeroSlides([]);
        const result = applyCommand(doc, manifest, {
            op: "setting",
            page: "home",
            id: "d_hero",
            key: "slides",
            value: [slide("sl_html11", { title: { fa: "<b>x</b>" } })],
        });
        expect(result.ok).toBe(false);
    });
});

describe("image_banner", () => {
    it("is insertable on the home with one slide at most", () => {
        const result = applyCommand(fresh(), manifest, {
            op: "insert",
            page: "home",
            zone: "main",
            index: 3,
            type: IMAGE_BANNER.type,
            id: "s_imgbnr",
        });
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(slidesFieldOf(IMAGE_BANNER)?.max).toBe(1);
        const two = applyCommand(result.doc, manifest, {
            op: "setting",
            page: "home",
            id: "s_imgbnr",
            key: "slides",
            value: [slide("sl_one111"), slide("sl_two222")],
        });
        expect(two.ok).toBe(false);
    });
});

describe("banner hints", () => {
    const hintIds = (doc: DesignDocument, id: string) =>
        (runHints(doc, manifest, "home").sections.find((entry) => entry.sectionId === id)?.hints ?? []).map((hint) => hint.id);

    it("asks for more slides on a short carousel", () => {
        expect(hintIds(withHeroSlides([slide("sl_one111")]), "d_hero")).toContain("slides_few");
    });

    it("says nothing about a hero still reading the legacy placement", () => {
        expect(hintIds(fresh(), "d_hero")).not.toContain("slides_few");
        expect(hintIds(fresh(), "d_hero")).not.toContain("slides_empty");
    });

    it("flags an empty hero only when it has no product fallback", () => {
        const doc = withHeroSlides([]);
        expect(hintIds(doc, "d_hero")).not.toContain("slides_empty");
        main(doc)[0]!.settings.fallback = "none";
        expect(hintIds(doc, "d_hero")).toContain("slides_empty");
    });

    it("the hero's slides field asks for 3", () => {
        expect(slidesFieldOf(HERO)?.recommendedMin).toBe(3);
    });
});
