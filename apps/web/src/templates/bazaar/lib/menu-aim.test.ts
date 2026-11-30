import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { aimEdge, isAimingAt, pointInTriangle, railKeyTarget, towardPanelKey } from "#/templates/bazaar/lib/menu-aim";

describe("pointInTriangle", () => {
    const a = { x: 0, y: 0 };
    const b = { x: 10, y: 0 };
    const c = { x: 0, y: 10 };

    it("accepts interior points whatever the winding", () => {
        assert.equal(pointInTriangle({ x: 2, y: 2 }, a, b, c), true);
        assert.equal(pointInTriangle({ x: 2, y: 2 }, a, c, b), true);
    });

    it("includes edges and vertices", () => {
        assert.equal(pointInTriangle({ x: 5, y: 0 }, a, b, c), true);
        assert.equal(pointInTriangle({ x: 5, y: 5 }, a, b, c), true);
        assert.equal(pointInTriangle(a, a, b, c), true);
    });

    it("rejects points just outside", () => {
        assert.equal(pointInTriangle({ x: 5.1, y: 5.1 }, a, b, c), false);
        assert.equal(pointInTriangle({ x: -0.1, y: 1 }, a, b, c), false);
    });
});

describe("aimEdge", () => {
    const panel = { left: 100, right: 900, top: 108, bottom: 700 };

    it("faces the rail on its right in RTL (panel left of the rail)", () => {
        assert.deepEqual(aimEdge(panel, { left: 900, right: 1140 }, 10), { x: 900, top: 98, bottom: 710 });
    });

    it("faces the rail on its left in LTR (panel right of the rail)", () => {
        const ltr = { left: 340, right: 1140, top: 108, bottom: 700 };
        assert.equal(aimEdge(ltr, { left: 100, right: 340 }).x, 340);
    });
});

describe("isAimingAt (RTL: rail on the right, panel edge at x=900)", () => {
    const edge = { x: 900, top: 100, bottom: 700 };

    it("a diagonal move toward the panel is aiming, even across lower roots", () => {
        assert.equal(isAimingAt({ x: 1000, y: 150 }, { x: 980, y: 175 }, edge), true);
        assert.equal(isAimingAt({ x: 1000, y: 400 }, { x: 960, y: 330 }, edge), true);
    });

    it("a vertical slide along the rail is not aiming", () => {
        assert.equal(isAimingAt({ x: 1000, y: 150 }, { x: 1000, y: 190 }, edge), false);
    });

    it("moving away from the panel is not aiming", () => {
        assert.equal(isAimingAt({ x: 1000, y: 150 }, { x: 1020, y: 170 }, edge), false);
    });

    it("a steep move that leaves the triangle is not aiming", () => {
        /** 2px toward the panel while dropping 640px: below the cone from (1000,150) to the edge. */
        assert.equal(isAimingAt({ x: 1000, y: 150 }, { x: 998, y: 790 }, edge), false);
    });

    it("works mirrored in LTR (panel to the right, edge at x=340)", () => {
        const ltr = { x: 340, top: 100, bottom: 700 };
        assert.equal(isAimingAt({ x: 200, y: 150 }, { x: 230, y: 190 }, ltr), true);
        assert.equal(isAimingAt({ x: 200, y: 150 }, { x: 180, y: 190 }, ltr), false);
    });
});

describe("railKeyTarget", () => {
    it("moves and wraps with the vertical arrows", () => {
        assert.equal(railKeyTarget("ArrowDown", 0, 3), 1);
        assert.equal(railKeyTarget("ArrowDown", 2, 3), 0);
        assert.equal(railKeyTarget("ArrowUp", 0, 3), 2);
    });

    it("jumps with Home and End, ignores other keys and empty rails", () => {
        assert.equal(railKeyTarget("Home", 2, 3), 0);
        assert.equal(railKeyTarget("End", 0, 3), 2);
        assert.equal(railKeyTarget("Enter", 0, 3), null);
        assert.equal(railKeyTarget("ArrowDown", 0, 0), null);
    });

    it("points toward the panel with the reading direction's forward arrow", () => {
        assert.equal(towardPanelKey("rtl"), "ArrowLeft");
        assert.equal(towardPanelKey("ltr"), "ArrowRight");
    });
});
