import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { appFiles, brandSvgs, favicon, PALETTE } from "../../scripts/brand-shapes.mjs";

import { brandPalette } from "./brand";

const DIR = join(import.meta.dirname, "..", "..", "public", "brand");

describe("public/brand", () => {
    it.each(Object.entries(brandSvgs()))("%s is what scripts/render-brand.mjs writes", (name, svg) => {
        expect(readFileSync(join(DIR, name), "utf8")).toBe(svg);
    });

    it("the browser tab shows the brand's favicon", () => {
        expect(readFileSync(join(DIR, "..", "..", "src", "app", "icon.svg"), "utf8")).toBe(favicon());
    });

    it.each(Object.entries(appFiles()))("apps/%s is the same drawing", (path, svg) => {
        expect(readFileSync(join(DIR, "..", "..", "..", path), "utf8")).toBe(svg);
    });

    it("draws with the palette the page shows", () => {
        expect(Object.fromEntries(brandPalette.map(({ key, hex }) => [key, hex]))).toEqual(PALETTE);
    });
});
