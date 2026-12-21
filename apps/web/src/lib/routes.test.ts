import { flattenRoutes } from "@raayti/shared/routes";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { encodedHref, routes } from "#/lib/routes";
import { TEMPLATES, templateTreeDir } from "#/lib/templates/registry";

const APP = fileURLToPath(new URL("../app/", import.meta.url));

/**
 * Folders the proxy serves under another public path: the post preview's public `/blog/_preview/{id}`
 * renders from `/blog/preview/[id]` (`BLOG_PREVIEW_FOLDER`; a `%5Fpreview/[id]` folder breaks the build),
 * and a sales invoice's `/i/{token}` from the fixed `/i` with the token in the query
 * (`lib/sales-invoice/request.ts`).
 */
const PROXY_ALIASES: Record<string, string> = { "/blog/preview/[id]": "/blog/_preview/[id]", "/i": "/i/[token]" };

/**
 * A tree's pages, as public URL templates: route groups dropped, catch-alls (`[...rest]`, the 404s)
 * skipped, proxy aliases mapped to their public path.
 */
function pages(dir: string, segments: string[] = []): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isFile()) {
            if (entry.name !== "page.tsx") return [];
            const path = `/${segments.join("/")}`;
            return [PROXY_ALIASES[path] ?? path];
        }
        if (!entry.isDirectory() || entry.name.startsWith("[...")) return [];
        const group = entry.name.startsWith("(") && entry.name.endsWith(")");
        return pages(join(dir, entry.name), group ? segments : [...segments, entry.name]);
    });
}

const trees = Object.values(TEMPLATES).map((template) => ({
    key: template.key,
    served: new Set(pages(join(APP, templateTreeDir(template), "[locale]"))),
}));

const { editor, ...shop } = routes;
const declared = flattenRoutes(shop).map((route) => route.directory);

describe("the storefront route table", () => {
    it("finds both template trees", () => {
        assert.ok(trees.length >= 2);
        for (const tree of trees) assert.ok(tree.served.has("/product/[slug]"), tree.key);
    });

    it("declares only pages some template serves", () => {
        const missing = declared.filter((path) => !trees.some((tree) => tree.served.has(path)));
        assert.deepEqual(missing, []);
    });

    for (const tree of trees) {
        it(`declares every page the ${tree.key} template serves`, () => {
            const known = new Set(declared);
            assert.deepEqual([...tree.served].filter((path) => !known.has(path)).sort(), []);
        });
    }

    it("declares the editor at its own folder", () => {
        assert.ok(readdirSync(APP).includes("%5F%5Feditor"));
        assert.equal(editor.generate(), "/__editor");
    });

    it("serves the blog's draft preview at its public path through the proxy's folder", () => {
        for (const tree of trees) {
            assert.ok(tree.served.has("/blog/_preview/[id]"), tree.key);
            assert.ok(tree.served.has("/blog/[id]"), tree.key);
        }
        assert.equal(routes.postPreview.generate({ id: 4 }, { t: "v1.x" }), "/blog/_preview/4?t=v1.x");
    });

    it("keeps Persian slugs readable and percent-encodes them for a Location", () => {
        const href = routes.product.generate({ slug: "گوشی سامسونگ" });
        assert.equal(href, "/product/گوشی%20سامسونگ");
        assert.equal(encodedHref(href), `/product/${encodeURIComponent("گوشی سامسونگ")}`);
        assert.throws(() => routes.product.generate({ slug: "" }));
        assert.equal(routes.product.match("/product/a%2Fb")?.slug, "a/b");
    });
});
