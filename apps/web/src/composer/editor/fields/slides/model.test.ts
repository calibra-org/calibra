import { applyCommand, defaultDesign, type Slide } from "@raayti/composer";
import { BAZAAR_MANIFEST } from "@raayti/composer/bazaar";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
    altFromFilename,
    fileProblem,
    MAX_IMAGE_BYTES,
    moveSlide,
    newSlide,
    patchSlide,
    removeSlide,
    windowProblem,
} from "./model";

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

test("a schedule's end must come after its start", () => {
    assert.equal(windowProblem("2026-12-02T00:00:00Z", "2026-12-01T00:00:00Z"), "order");
    assert.equal(windowProblem("2026-12-01T00:00:00Z", null), null);
});
