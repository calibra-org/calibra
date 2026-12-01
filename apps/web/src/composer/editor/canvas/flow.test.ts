import assert from "node:assert/strict";
import { test } from "node:test";

import { flowDrop, flowRows, flowSeam, flowsInline, moveSteps, stepForArrow } from "./flow";
import { type Box, dropTarget } from "./geometry";

const box = (top: number, height: number, left = 0, width = 100): Box => ({ top, left, width, height });

/** A stacked zone (the home's main): one section per row. */
const stack = [box(0, 100), box(120, 100), box(240, 100)];

/**
 * The footer on desktop, left to right (en): contact and promises full rows, then the link
 * columns (wide, tall) beside social (narrow, short), then about beside the seals.
 */
const footerLtr = [
    box(0, 40, 0, 1000),
    box(80, 120, 0, 1000),
    box(240, 220, 0, 640),
    box(240, 90, 680, 320),
    box(500, 160, 0, 640),
    box(500, 110, 680, 320),
];
/** The same footer in Persian: each row starts on the right. */
const footerRtl = footerLtr.map((b) => (b.width === 1000 ? b : { ...b, left: 1000 - b.left - b.width }));

test("a stacked zone is one section per row and drops exactly like the vertical rule", () => {
    assert.deepEqual(
        flowRows(stack).map((row) => row.indexes),
        [[0], [1], [2]],
    );
    assert.equal(flowsInline(stack), false);
    for (const y of [-10, 10, 49, 51, 110, 170, 300, 400]) {
        for (const rtl of [false, true]) {
            assert.equal(flowDrop(stack, { x: 50, y }, rtl).index, dropTarget(stack, y).index, `y=${y} rtl=${rtl}`);
        }
    }
    assert.deepEqual(flowSeam(stack, 1, false), { axis: "y", y: 110, left: 0, width: 100 });
});

test("side-by-side sections share a row, in document order", () => {
    assert.deepEqual(
        flowRows(footerLtr).map((row) => row.indexes),
        [[0], [1], [2, 3], [4, 5]],
    );
    assert.deepEqual(
        flowRows(footerRtl).map((row) => row.indexes),
        [[0], [1], [2, 3], [4, 5]],
    );
    assert.equal(flowsInline(footerLtr), true);
});

test("inside a row the drop follows the pointer along the inline axis (left to right)", () => {
    assert.equal(flowDrop(footerLtr, { x: 100, y: 300 }, false).index, 2);
    assert.equal(flowDrop(footerLtr, { x: 500, y: 300 }, false).index, 3);
    assert.equal(flowDrop(footerLtr, { x: 900, y: 300 }, false).index, 4);
    const seam = flowDrop(footerLtr, { x: 500, y: 300 }, false).seam;
    assert.deepEqual(seam, { axis: "x", x: 660, top: 240, height: 220 });
});

test("in a right-to-left page 'next' is to the left", () => {
    /** Links sit on the right (left 360..1000), social on the left (0..320). */
    assert.equal(flowDrop(footerRtl, { x: 950, y: 300 }, true).index, 2);
    assert.equal(flowDrop(footerRtl, { x: 500, y: 300 }, true).index, 3);
    assert.equal(flowDrop(footerRtl, { x: 100, y: 300 }, true).index, 4);
    assert.deepEqual(flowSeam(footerRtl, 3, true), { axis: "x", x: 340, top: 240, height: 220 });
});

test("between rows the seam is horizontal; above a row the drop goes before it", () => {
    assert.equal(flowDrop(footerLtr, { x: 900, y: 480 }, false).index, 4);
    assert.deepEqual(flowSeam(footerLtr, 4, false), { axis: "y", y: 480, left: 0, width: 1000 });
    assert.deepEqual(flowSeam(footerLtr, 6, false), { axis: "y", y: 660, left: 0, width: 1000 });
    assert.equal(flowDrop(footerLtr, { x: 10, y: 9999 }, false).index, 6);
    /** The dragged section is left out of the boxes: dragging social leaves links alone in its row. */
    const withoutSocial = footerLtr.filter((_, index) => index !== 3);
    assert.deepEqual(flowDrop(withoutSocial, { x: 900, y: 300 }, false), {
        index: 3,
        seam: { axis: "x", x: 646, top: 240, height: 220 },
    });
    const withoutSocialRtl = footerRtl.filter((_, index) => index !== 3);
    assert.deepEqual(flowDrop(withoutSocialRtl, { x: 100, y: 300 }, true), {
        index: 3,
        seam: { axis: "x", x: 354, top: 240, height: 220 },
    });
    assert.equal(flowDrop(withoutSocialRtl, { x: 600, y: 250 }, true).index, 2);
    /** In a zone that lays sections side by side, a lone section's inline halves decide (fa: right = before). */
    assert.deepEqual(flowDrop(withoutSocialRtl, { x: 900, y: 420 }, true, { inline: true }), {
        index: 2,
        seam: { axis: "x", x: 1006, top: 240, height: 220 },
    });
    assert.equal(flowDrop(withoutSocialRtl, { x: 600, y: 250 }, true, { inline: true }).index, 3);
    assert.equal(flowDrop(withoutSocial, { x: 100, y: 420 }, false, { inline: true }).index, 2);
    /** A stack never turns sideways: full-width sections keep the vertical rule. */
    assert.equal(flowDrop(stack, { x: 90, y: 40 }, false, { inline: flowsInline(stack) }).index, 0);
});

test("sections the page did not render keep their index but take no room", () => {
    const boxes = [box(0, 100, 0, 300), null, box(0, 100, 400, 300)];
    assert.deepEqual(
        flowRows(boxes).map((row) => row.indexes),
        [[0, 2]],
    );
    assert.equal(flowDrop(boxes, { x: 450, y: 50 }, false).index, 2);
    assert.equal(flowDrop(boxes, { x: 600, y: 50 }, false).index, 3);
    assert.deepEqual(flowSeam(boxes, 1, false), { axis: "x", x: 350, top: 0, height: 100 });
});

test("the toolbar's arrows point where one step goes", () => {
    assert.deepEqual(moveSteps(stack, 1, false), { previous: "up", next: "down" });
    assert.deepEqual(moveSteps(footerLtr, 2, false), { previous: "up", next: "right" });
    assert.deepEqual(moveSteps(footerLtr, 3, false), { previous: "left", next: "down" });
    assert.deepEqual(moveSteps(footerRtl, 2, true), { previous: "up", next: "left" });
    assert.deepEqual(moveSteps(footerRtl, 3, true), { previous: "right", next: "down" });
});

test("Alt+arrows: up/down are always back/forward, left/right only towards a row neighbour", () => {
    assert.equal(stepForArrow(footerRtl, 2, true, "left"), 1);
    assert.equal(stepForArrow(footerRtl, 3, true, "right"), -1);
    assert.equal(stepForArrow(footerRtl, 2, true, "right"), null);
    assert.equal(stepForArrow(footerLtr, 2, false, "right"), 1);
    assert.equal(stepForArrow(stack, 1, false, "left"), null);
    assert.equal(stepForArrow(stack, 1, false, "up"), -1);
    assert.equal(stepForArrow(stack, 1, false, "down"), 1);
});
