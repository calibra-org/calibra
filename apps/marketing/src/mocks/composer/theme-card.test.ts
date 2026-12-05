import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { storefrontHome, topProducts } from "#/mocks/demo-shop";

import { THEME_PRESETS } from "./theme-card";

/** The bazaar template's theme definition, the source of the card's six presets. */
const THEME_SOURCE = readFileSync(
    path.join(import.meta.dirname, "../../../../../packages/composer/src/templates/bazaar/theme.ts"),
    "utf8",
);

describe("chapter 1's theme card and canvas", () => {
    it("lists the template's presets, in its order", () => {
        const keys = [...THEME_SOURCE.matchAll(/key: "(\w+)",\s*label: "composer\.theme\.presets\./g)].map((match) => match[1]);
        expect(THEME_PRESETS.map((preset) => preset.key)).toEqual(keys);
    });

    it("shows the dashboard's best sellers in their order", () => {
        expect(storefrontHome.bestSellers).toEqual(topProducts.slice(0, 4).map((product) => product.key));
    });
});
