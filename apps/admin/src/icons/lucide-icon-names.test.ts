import {
    CATEGORY_ICON_KEYWORDS,
    defaultCategoryIcon,
    GENERIC_CATEGORY_ICON,
    iconsMatchingKeyword,
    suggestCategoryIcons,
} from "@calibra/shared/category-icons";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

import { LUCIDE_ICON_NAMES, LUCIDE_VERSION } from "./lucide-icon-names";

/** Canonical names of the installed lucide-react: in `dynamicIconImports.mjs` an alias imports its canonical file. */
function installedLucide(): { version: string; names: string[] } {
    const lucideDir = dirname(createRequire(import.meta.url).resolve("lucide-react/package.json"));
    const version = (JSON.parse(readFileSync(join(lucideDir, "package.json"), "utf8")) as { version: string }).version;
    const source = readFileSync(join(lucideDir, "dist/esm/dynamicIconImports.mjs"), "utf8");
    const names: string[] = [];
    for (const match of source.matchAll(/"([a-z0-9-]+)": \(\) => import\('\.\/icons\/([a-z0-9-]+)\.mjs'\)/g)) {
        if (match[1] === match[2]) names.push(match[1] as string);
    }
    return { version, names: names.sort() };
}

describe("lucide icon names", () => {
    it("matches the installed lucide-react (run `pnpm icons:sync` if this fails)", () => {
        const installed = installedLucide();
        expect(installed.names.length).toBeGreaterThan(1000);
        expect(LUCIDE_VERSION).toBe(installed.version);
        expect([...LUCIDE_ICON_NAMES]).toEqual(installed.names);
    });

    it("every icon of the shared category vocabulary exists in lucide", () => {
        const known = new Set(LUCIDE_ICON_NAMES);
        const missing = [GENERIC_CATEGORY_ICON, ...CATEGORY_ICON_KEYWORDS.map((entry) => entry.icon)].filter(
            (icon) => !known.has(icon),
        );
        expect(missing).toEqual([]);
    });
});

describe("category icon vocabulary", () => {
    it.each([
        ["گوشی موبایل", "smartphone"],
        ["لپ تاپ", "laptop"],
        ["تبلت و کتابخوان", "tablet"],
        ["هدفون، هدست و هندزفری", "headphones"],
        ["ساعت و مچ بند هوشمند", "watch"],
        ["لوازم جانبی کالای دیجیتال", "cable"],
        ["کامپیوتر و تجهیزات جانبی", "monitor"],
        ["دوربین", "camera"],
        ["کنسول بازی", "gamepad-2"],
        ["Mobile Phones", "smartphone"],
        ["Women", "venus"],
        ["Men", "mars"],
        ["مراقبت مو", "scissors"],
        ["قلم نوری", "pen-tool"],
        ["گوشي موبايل", "smartphone"],
    ])("%s → %s", (name, icon) => {
        expect(defaultCategoryIcon(name)).toBe(icon);
    });

    it("never matches a short keyword inside another word", () => {
        expect(suggestCategoryIcons("موبایل")).not.toContain("scissors");
        expect(suggestCategoryIcons("Women")).not.toContain("mars");
    });

    it("has no default for an unrelated name", () => {
        expect(defaultCategoryIcon("ناشناخته")).toBeNull();
        expect(defaultCategoryIcon("")).toBeNull();
        expect(defaultCategoryIcon(null)).toBeNull();
    });

    it("finds icons by a Persian keyword", () => {
        expect(iconsMatchingKeyword("گوشی")).toContain("smartphone");
        expect(iconsMatchingKeyword("کنسول")).toEqual(["gamepad-2"]);
        expect(iconsMatchingKeyword("")).toEqual([]);
    });
});
