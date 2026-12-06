import { flattenRoutes } from "@raayti/shared/routes";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { accountRoutes, routes } from "./routes";
import { shopRoutes } from "./shop-routes";

/**
 * The app directory's pages, as URL templates: route groups and the `[shop]` segment dropped (shop
 * routes are written shop-relative), `[id]` kept. The `[shop]/[...rest]` catch-all is the
 * last-shop guard for unknown paths, not a page anything links to.
 */
function pages(dir: string, segments: string[] = []): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isFile()) return entry.name === "page.tsx" ? [`/${segments.join("/")}`] : [];
        if (!entry.isDirectory() || entry.name.startsWith("[...")) return [];
        const transparent = (entry.name.startsWith("(") && entry.name.endsWith(")")) || entry.name === "[shop]";
        return pages(join(dir, entry.name), transparent ? segments : [...segments, entry.name]);
    });
}

const APP = join(process.cwd(), "src", "app", "[locale]");

describe("the route table", () => {
    const served = new Set(pages(APP));
    const declared = [...flattenRoutes(routes), ...flattenRoutes(accountRoutes)].map((route) => route.directory);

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

    it("declares each page once per table", () => {
        for (const table of [routes, accountRoutes]) {
            const directories = flattenRoutes(table).map((route) => route.directory);
            expect(directories.length).toBe(new Set(directories).size);
        }
    });

    it("keeps shop pages clear of the account segments", () => {
        const account = new Set(flattenRoutes(accountRoutes).map((route) => route.directory.split("/")[1]));
        account.delete("");
        const clashes = flattenRoutes(routes).filter((route) => account.has(route.directory.split("/")[1] ?? ""));
        expect(clashes.map((route) => route.directory)).toEqual([]);
    });

    it("links into the storefront with the shared shop table", () => {
        expect(shopRoutes.product.generate({ slug: "گوشی" })).toBe(`/product/${encodeURIComponent("گوشی")}`);
    });
});
