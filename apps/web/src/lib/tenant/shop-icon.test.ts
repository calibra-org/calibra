import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { contrast, parseHex, toHex } from "./branding";
import { SHOP_ICON_LETTERS, shopIconLetter, shopIconPath } from "./shop-icon";
import { SHOP_ICON_GLYPHS } from "./shop-icon-glyphs";
import { shopIconSvg } from "./shop-icon-svg";

const file = (path: string) => path.replace("/shop-icon/", "");

describe("a shop's automatic tab icon", () => {
    it("has a shape for every letter it offers", () => {
        assert.deepEqual(Object.keys(SHOP_ICON_GLYPHS).sort(), [...SHOP_ICON_LETTERS].sort());
        for (const [letter, shape] of Object.entries(SHOP_ICON_GLYPHS)) assert.match(shape, /^M[\dA-Za-z ,.-]+$/, letter);
    });

    it("takes the first letter it can draw", () => {
        assert.equal(shopIconLetter("ولتا"), "و");
        assert.equal(shopIconLetter("volta"), "V");
        assert.equal(shopIconLetter(" «مهر»"), "م");
        assert.equal(shopIconLetter("🛍️ كتاب"), "ک");
        assert.equal(shopIconLetter("🛍️"), null);
        assert.equal(shopIconLetter(""), null);
    });

    it("writes an address its own route answers, readable on every brand colour", () => {
        for (const accent of ["#ffe600", "#000000", "#ffffff", "oklch(60% 0.18 250)", "not a colour"]) {
            for (const name of ["ولتا", "Volta", "🛍️"]) {
                const path = shopIconPath(name, accent);
                assert.match(path, /^\/shop-icon\/[0-9a-z]+-[0-9a-f]{6}-[0-9a-f]{6}\.svg$/);
                assert.ok(shopIconSvg(file(path))?.startsWith("<svg "), path);
                const [, fill, ink] = file(path).replace(".svg", "").split("-");
                assert.ok(contrast(parseHex(`#${fill}`)!, parseHex(`#${ink}`)!) >= 4.5, path);
            }
        }
    });

    it("answers nothing else", () => {
        for (const other of [
            "",
            "x.svg",
            "ffff-000000-ffffff.svg",
            "56-000000-fff.svg",
            '56-000000-ffffff".svg',
            "56-000000-ffffff.svg/x",
        ]) {
            assert.equal(shopIconSvg(other), null, other);
        }
    });

    it("round-trips a hex colour", () => {
        for (const hex of ["#7c5cff", "#000000", "#ffffff", "#0f8a5f"]) assert.equal(toHex(parseHex(hex)!), hex);
    });
});
