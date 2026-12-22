import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import en from "../../../messages/en.json";
import fa from "../../../messages/fa.json";

const APP = path.join(process.cwd(), "src/app");
/** Pages that answer with a redirect (or, in development only, a showcase): no tab ever shows them. */
const UNTITLED = [] as string[];

function pages(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) return pages(full);
        return name === "page.tsx" ? [full] : [];
    });
}

describe("browser tab titles", () => {
    it("every page names itself", () => {
        const silent = pages(APP).filter((file) => {
            const text = readFileSync(file, "utf8");
            if (/export (const|async function) (generateMetadata|metadata)\b/.test(text)) return false;
            return (
                !UNTITLED.some((part) => file.includes(part)) && !(/\bredirect\(/.test(text) && !/return\s*\(?\s*</.test(text))
            );
        });
        expect(
            silent.map((file) => path.relative(APP, file)),
            'add `export const generateMetadata = tabMetadata("…")`',
        ).toEqual([]);
    });

    it("has every name in both languages, short enough for a tab", () => {
        expect(Object.keys(en.Tab.page).sort()).toEqual(Object.keys(fa.Tab.page).sort());
        expect(Object.keys(en.Tab.live).sort()).toEqual(Object.keys(fa.Tab.live).sort());
        for (const [key, title] of Object.entries(fa.Tab.page)) {
            expect(title.length, key).toBeLessThanOrEqual(36);
            expect(title, key).not.toMatch(/[#0-9|]/);
        }
    });

    it("has no two pages with one name", () => {
        const names = Object.values(fa.Tab.page);
        expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
    });
});
