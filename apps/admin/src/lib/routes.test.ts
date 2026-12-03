import { flattenRoutes } from "@raayti/shared/routes";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { routes } from "./routes";
import { shopRoutes } from "./shop-routes";

/** The app directory's pages, as URL templates: route groups dropped, `[id]` kept. */
function pages(dir: string, segments: string[] = []): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isFile()) return entry.name === "page.tsx" ? [`/${segments.join("/")}`] : [];
        if (!entry.isDirectory()) return [];
        const group = entry.name.startsWith("(") && entry.name.endsWith(")");
        return pages(join(dir, entry.name), group ? segments : [...segments, entry.name]);
    });
}

const APP = join(process.cwd(), "src", "app", "[locale]");

describe("the route table", () => {
    const served = new Set(pages(APP));
    const declared = flattenRoutes(routes).map((route) => route.directory);

    it("finds the app's pages", () => {
        expect(served.has("/orders/[id]")).toBe(true);
    });

    it("declares only pages the app serves", () => {
        expect(declared.filter((path) => !served.has(path))).toEqual([]);
    });

    it("declares every page the app serves", () => {
        const known = new Set(declared);
        expect([...served].filter((path) => !known.has(path)).sort()).toEqual([]);
    });

    it("declares each page once", () => {
        expect(declared.length).toBe(new Set(declared).size);
    });

    it("links into the storefront with the shared shop table", () => {
        expect(shopRoutes.product.generate({ slug: "گوشی" })).toBe(`/product/${encodeURIComponent("گوشی")}`);
    });
});
