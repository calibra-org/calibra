import { applyCommand, defaultDesign, type Slide, type SlidesField } from "@calibra/composer";
import { BAZAAR_MANIFEST, HERO, PROMO_TILES, slidesFieldOf } from "@calibra/composer/bazaar";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
    adoptable,
    altFromFilename,
    fileProblem,
    fromLocalInput,
    legacyPlacementOf,
    MAX_IMAGE_BYTES,
    moveSlide,
    newSlide,
    parseLink,
    patchSlide,
    removeSlide,
    textProblem,
    toLocalInput,
    windowProblem,
    withLocale,
} from "./model";

const hero = slidesFieldOf(HERO) as SlidesField;
const tiles = slidesFieldOf(PROMO_TILES) as SlidesField;

/** Whether the package accepts `slides` on the default hero (what the store's dispatch checks). */
function accepted(slides: Slide[]): boolean {
    return applyCommand(defaultDesign(BAZAAR_MANIFEST), BAZAAR_MANIFEST, {
        op: "setting",
        page: "home",
        id: "d_hero",
        key: "slides",
        value: slides,
    }).ok;
}

test("a new slide from a dropped file is valid at once", () => {
    const slide = newSlide(42, altFromFilename("summer-sale_2026.webp", "بنر اصلی"));
    assert.equal(slide.alt.fa, "summer sale 2026");
    assert.match(slide.id, /^sl_/);
    assert.ok(accepted([slide]));
});

test("camera-style or numeric file names fall back to the section name", () => {
    assert.equal(altFromFilename("IMG_2041.jpg", "بنر اصلی"), "بنر اصلی");
    assert.equal(altFromFilename("12345.png", "بنر اصلی"), "بنر اصلی");
    assert.equal(altFromFilename("<b>.png", "کاشی"), "کاشی");
    assert.equal(altFromFilename(".png", ""), "بنر");
});

test("files are checked before an upload", () => {
    assert.equal(fileProblem({ type: "image/webp", size: 1000 }), null);
    assert.equal(fileProblem({ type: "application/pdf", size: 1000 }), "type");
    assert.equal(fileProblem({ type: "image/png", size: MAX_IMAGE_BYTES + 1 }), "size");
});

test("moving slides keeps every slide once", () => {
    assert.deepEqual(moveSlide(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
    assert.deepEqual(moveSlide(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
    assert.deepEqual(moveSlide(["a", "b"], 0, 5), ["a", "b"]);
});

test("patch removes keys set to undefined; remove drops by id", () => {
    const a = { ...newSlide(1, "x"), starts_at: "2026-12-01T00:00:00.000Z" };
    const b = newSlide(2, "y");
    const patched = patchSlide([a, b], a.id, { starts_at: undefined, active: false });
    assert.equal("starts_at" in patched[0]!, false);
    assert.equal(patched[0]!.active, false);
    assert.equal(patched[1], b);
    assert.deepEqual(removeSlide(patched, a.id), [b]);
});

test("text problems mirror the validator", () => {
    assert.equal(textProblem("", 10, true), "required");
    assert.equal(textProblem("", 10, false), null);
    assert.equal(textProblem("<img src=x>", 100, false), "html");
    assert.equal(textProblem("x".repeat(11), 10, false), "too_long");
    assert.equal(textProblem("‮abc", 10, false), "control");
    assert.equal(textProblem("حراج‌ پاییز", 40, true), null);
});

test("a localized text drops empty locales", () => {
    assert.deepEqual(withLocale({ fa: "الف" }, "en", "A"), { fa: "الف", en: "A" });
    assert.deepEqual(withLocale({ fa: "الف", en: "A" }, "en", ""), { fa: "الف" });
    assert.equal(withLocale({ fa: "الف" }, "fa", " "), null);
});

test("links: shop paths and http(s) only", () => {
    assert.deepEqual(parseLink(" /deals "), { value: "/deals", problem: null });
    assert.deepEqual(parseLink(""), { value: null, problem: null });
    assert.equal(parseLink("javascript:alert(1)").problem, "invalid");
    assert.equal(parseLink("//evil.example").problem, "invalid");
    assert.equal(parseLink("https://example.com").value, "https://example.com/");
});

test("schedule inputs round-trip through local time", () => {
    const iso = "2026-12-01T08:30:00.000Z";
    assert.equal(fromLocalInput(toLocalInput(iso)), iso);
    assert.equal(toLocalInput(null), "");
    assert.equal(fromLocalInput(""), null);
    assert.equal(windowProblem("2026-12-02T00:00:00Z", "2026-12-01T00:00:00Z"), "order");
    assert.equal(windowProblem("2026-12-01T00:00:00Z", null), null);
});

test("adoption caps at the field's maximum and drops what the field does not carry", () => {
    const many = Array.from({ length: 6 }, (_, i) => ({
        ...newSlide(i + 1, `s${i}`),
        mobile_image: { media_id: 99 },
        title: { fa: "t" },
    }));
    const adopted = adoptable(many, tiles);
    assert.equal(adopted.length, 4);
    assert.equal("mobile_image" in adopted[0]!, false);
    assert.deepEqual(adopted[0]!.title, { fa: "t" });
    assert.equal(adoptable(many, hero)[0]!.mobile_image?.media_id, 99);
});

test("legacy placement detection", () => {
    assert.equal(legacyPlacementOf({ source: { legacy_placement: "home_hero" } }), "home_hero");
    assert.equal(legacyPlacementOf({ source: null }), null);
    assert.equal(legacyPlacementOf({}), null);
});
