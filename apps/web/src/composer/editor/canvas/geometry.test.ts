import assert from "node:assert/strict";
import { test } from "node:test";

import {
    autoScrollStep,
    type Box,
    dropTarget,
    framePlacement,
    phonePlacement,
    seamAt,
    spanOf,
    toFrameY,
    toolbarTop,
    toOverlay,
} from "./geometry";

const box = (top: number, height: number, left = 0, width = 100): Box => ({ top, left, width, height });

test("maps frame boxes into the scrolled, scaled overlay and back", () => {
    const viewport = { scrollX: 0, scrollY: 200, scale: 0.5 };
    assert.deepEqual(toOverlay(box(300, 100, 40, 200), viewport), { top: 50, left: 20, width: 100, height: 50 });
    assert.equal(toFrameY(50, viewport), 300);
});

test("a seam sits in the middle of the gap between rendered neighbours", () => {
    const boxes = [box(0, 100), box(120, 100), box(240, 100)];
    assert.equal(seamAt(boxes, 0), 0);
    assert.equal(seamAt(boxes, 1), 110);
    assert.equal(seamAt(boxes, 3), 340);
    assert.equal(seamAt([], 0), null);
});

test("unrendered sections are skipped when finding a seam", () => {
    const boxes = [box(0, 100), null, box(200, 100)];
    assert.equal(seamAt(boxes, 1), 150);
    assert.equal(seamAt(boxes, 2), 150);
});

test("the drop index is the first section whose middle is below the pointer", () => {
    const others = [box(0, 100), box(120, 100), box(240, 100)];
    assert.deepEqual(dropTarget(others, -20), { index: 0, y: 0 });
    assert.deepEqual(dropTarget(others, 60), { index: 1, y: 110 });
    assert.deepEqual(dropTarget(others, 175), { index: 2, y: 230 });
    assert.deepEqual(dropTarget(others, 9999), { index: 3, y: 340 });
});

test("the zone span covers every rendered section", () => {
    assert.deepEqual(spanOf([box(0, 10, 20, 100), null, box(20, 10, 0, 60)]), { left: 0, width: 120 });
    assert.equal(spanOf([null]), null);
});

test("auto-scroll is still in the middle and strongest at the edges", () => {
    assert.equal(autoScrollStep(400, 800), 0);
    assert.equal(autoScrollStep(0, 800), -22);
    assert.equal(autoScrollStep(800, 800), 22);
    assert.ok(autoScrollStep(60, 800) < 0 && autoScrollStep(60, 800) > -22);
});

test("the toolbar sits above, pins inside, or hides with the section", () => {
    assert.equal(toolbarTop(box(100, 300), 36, 800), 56);
    assert.equal(toolbarTop(box(-50, 600), 36, 800), 8);
    assert.equal(toolbarTop(box(-500, 300), 36, 800), null);
    assert.equal(toolbarTop(box(900, 300), 36, 800), null);
});

test("a narrow desktop preview keeps the desktop width and scales down", () => {
    assert.deepEqual(framePlacement("desktop", { width: 1200, height: 800 }), { width: 1200, height: 800, scale: 1 });
    assert.deepEqual(framePlacement("desktop", { width: 512, height: 400 }), { width: 1024, height: 800, scale: 0.5 });
    assert.deepEqual(framePlacement("mobile", { width: 1200, height: 800 }), { width: 390, height: 800, scale: 1 });
    assert.deepEqual(framePlacement("mobile", { width: 360, height: 800 }), { width: 360, height: 800, scale: 1 });
});

test("the framed phone keeps its proportions and scales as a whole", () => {
    assert.deepEqual(phonePlacement({ width: 1200, height: 1000 }), { width: 390, height: 766, scale: 1 });
    assert.deepEqual(phonePlacement({ width: 1200, height: 436 * 1.5 }), { width: 390, height: 766, scale: 0.75 });
    assert.equal(phonePlacement({ width: 0, height: 0 }).scale, 0.5);
});
