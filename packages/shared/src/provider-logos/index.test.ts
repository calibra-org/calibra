import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { logoUrl, providerBrand, providerName } from "./index";

const LOGOS = join(__dirname, "logos");

describe("provider logos registry", () => {
    it.each([
        ["aparat", "آپارات", "Aparat"],
        ["youtube", "یوتیوب", "YouTube"],
    ])("draws the %s video mark as a mono glyph", (code, fa, en) => {
        const brand = providerBrand(code.toUpperCase());
        expect(brand?.style).toBe("mono");
        expect(brand?.logo).toBeDefined();
        expect(logoUrl(brand!.logo!)).not.toBe("");
        expect(providerName(code, "fa")).toBe(fa);
        expect(providerName(code, "en")).toBe(en);
    });

    it("lists every bundled logo file in SOURCES.md", () => {
        const sources = readFileSync(join(LOGOS, "SOURCES.md"), "utf8");
        const files = readdirSync(LOGOS).filter((file) => /\.logo\.(svg|png)$/.test(file));
        expect(files.length).toBeGreaterThan(0);
        for (const file of files) expect(sources, file).toContain(`| \`${file}\` |`);
    });

    it("imports every logo file it ships", () => {
        const source = readFileSync(join(__dirname, "index.ts"), "utf8");
        const files = readdirSync(LOGOS).filter((file) => /\.logo\.(svg|png)$/.test(file));
        for (const file of files) expect(source, file).toContain(`from "./logos/${file}";`);
    });
});
