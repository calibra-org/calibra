import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { TEMPLATES, templateTreeDir } from "#/lib/templates/registry";

const APP = fileURLToPath(new URL("../../app/", import.meta.url));

/**
 * Every public route path a template tree serves: the folders that hold a `page.tsx`, relative to
 * the tree's `[locale]` folder, with route groups (`(shop)`) removed because they do not appear in
 * URLs.
 */
function routePaths(treeRoot: string): Set<string> {
    const out = new Set<string>();
    const walk = (dir: string, segments: string[]) => {
        for (const name of readdirSync(dir)) {
            const full = join(dir, name);
            if (statSync(full).isDirectory()) {
                const isGroup = name.startsWith("(") && name.endsWith(")");
                walk(full, isGroup ? segments : [...segments, name]);
            } else if (name === "page.tsx") {
                out.add(`/${segments.join("/")}`);
            }
        }
    };
    walk(treeRoot, []);
    return out;
}

describe("template route parity", () => {
    const reference = routePaths(join(APP, "[locale]"));

    it("finds the default template's routes", () => {
        assert.ok(reference.has("/"));
        assert.ok(reference.has("/product/[slug]"));
        assert.ok(reference.has("/checkout/success"));
    });

    for (const template of Object.values(TEMPLATES)) {
        if (template.routePrefix === "") continue;
        it(`${template.key} serves every public path the default template serves`, () => {
            const tree = routePaths(join(APP, templateTreeDir(template), "[locale]"));
            const missing = [...reference].filter((path) => !tree.has(path)).sort();
            assert.deepEqual(missing, [], `${template.key} is missing: ${missing.join(", ")}`);
        });
    }
});
