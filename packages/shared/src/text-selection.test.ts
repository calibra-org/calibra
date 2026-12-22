import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/** Every stylesheet that pulls in Tailwind is a front end of its own. */
const ENTRIES = [
    "apps/admin/src/styles/globals.css",
    "apps/platform/src/styles/globals.css",
    "apps/web/src/styles/globals.css",
    "apps/web/src/templates/bazaar/styles.css",
    "apps/marketing/src/styles/globals.css",
];

describe("the text selection policy", () => {
    it.each(ENTRIES)("%s imports it", (entry) => {
        expect(read(`../../../${entry}`)).toMatch(/@import "[./]+\/packages\/shared\/src\/styles\/text-selection\.css";/);
    });

    it("stays in the base layer, so `select-text` and `select-none` win", () => {
        const css = read("./styles/text-selection.css").replace(/\/\*[\s\S]*?\*\//g, "");
        expect(css.trim().startsWith("@layer base {")).toBe(true);
        expect(css.match(/@layer/g)).toHaveLength(1);
    });
});
