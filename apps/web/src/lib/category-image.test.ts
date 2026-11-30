import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pickCategoryImage } from "#/lib/category-image";

const p = (name: string, image: string | null) => ({ name, featured_image_url: image });

describe("pickCategoryImage", () => {
    it("prefers a product whose name mentions the category", () => {
        const products = [p("کابل AUX", "aux.png"), p("لپ‌تاپ ایسوس مدل X", "asus.png")];
        assert.equal(pickCategoryImage("لپ تاپ", products), "asus.png");
    });

    it("falls back to the first product with a photo", () => {
        assert.equal(pickCategoryImage("Cameras", [p("A", null), p("B", "b.png")]), "b.png");
        assert.equal(pickCategoryImage("Cameras", [p("A", null)]), null);
    });

    it("avoids a photo a sibling tile already uses, but repeats rather than show nothing", () => {
        const used = new Set<string>();
        const router = [p("Router R1", "r1.png"), p("Router R2", "r2.png")];
        assert.equal(pickCategoryImage("Network", router, used), "r1.png");
        assert.equal(pickCategoryImage("ADSL modems", router, used), "r2.png");
        assert.equal(pickCategoryImage("Routers", [p("Router R1", "r1.png")], used), "r1.png");
        assert.deepEqual([...used], ["r1.png", "r2.png"]);
    });
});
