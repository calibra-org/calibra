import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createClientGraph, isCovered } from "#/lib/i18n/client-graph";
import { BAZAAR_CLIENT_MESSAGES, type BazaarClientSegment } from "#/lib/i18n/client-namespaces";

const SRC = fileURLToPath(new URL("../../", import.meta.url));
const TREE = path.join(SRC, "app/bazaar/[tenant]/[locale]");

function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        return statSync(full).isDirectory() ? files(full) : full.endsWith(".tsx") ? [full] : [];
    });
}

/** The segments a layout ships (`<ClientMessages segment="…">`, or the root's `BAZAAR_CLIENT_MESSAGES.root`). */
function layoutSegments(layout: string): BazaarClientSegment[] {
    const text = readFileSync(layout, "utf8");
    const names = [
        ...[...text.matchAll(/segment="(\w+)"/g)].map((m) => m[1]!),
        ...[...text.matchAll(/BAZAAR_CLIENT_MESSAGES\.(\w+)/g)].map((m) => m[1]!),
    ];
    return names.filter((name): name is BazaarClientSegment => name in BAZAAR_CLIENT_MESSAGES);
}

/** Every namespace the browser holds for a file: its own folder's layout and every layout above it. */
function provided(file: string): string[] {
    const out: string[] = [];
    let dir = path.dirname(file);
    while (dir.startsWith(TREE)) {
        const layout = path.join(dir, "layout.tsx");
        if (existsSync(layout)) for (const segment of layoutSegments(layout)) out.push(...BAZAAR_CLIENT_MESSAGES[segment]);
        if (dir === TREE) break;
        dir = path.dirname(dir);
    }
    return out;
}

describe("bazaar client messages", () => {
    const graph = createClientGraph(SRC);

    it("every route file's client components find their namespaces in the messages shipped to them", () => {
        const missing: string[] = [];
        for (const file of files(TREE)) {
            const { namespaces, unscoped } = graph.clientNamespaces([file]);
            assert.deepEqual(
                unscoped,
                [],
                `useTranslations() without a namespace needs the whole catalog: ${unscoped.join(", ")}`,
            );
            const have = provided(file);
            for (const namespace of namespaces) {
                if (!isCovered(namespace, have)) missing.push(`${path.relative(TREE, file)}: ${namespace}`);
            }
        }
        assert.deepEqual(missing, [], "add these namespaces to the segment's set in lib/i18n/client-namespaces.ts");
    });

    it("the root layout ships the root set, the route groups theirs", () => {
        assert.deepEqual(layoutSegments(path.join(TREE, "layout.tsx")), ["root", "editorFrame"]);
        assert.deepEqual(layoutSegments(path.join(TREE, "(shop)/layout.tsx")), ["shop"]);
        assert.deepEqual(layoutSegments(path.join(TREE, "(focus)/layout.tsx")), ["focus"]);
    });

    it("finds client namespaces through server components, hooks and lazy imports", () => {
        const { namespaces } = graph.clientNamespaces([path.join(TREE, "(shop)/layout.tsx")]);
        for (const namespace of ["bazaar.shell", "delivery", "accountNav"]) assert.ok(namespaces.has(namespace), namespace);
    });

    it("never ships the whole catalog to the browser", () => {
        const everything: readonly string[] = Object.values(BAZAAR_CLIENT_MESSAGES).flat();
        assert.ok(!everything.includes("bazaar"), "ship bazaar areas, not all of `bazaar`");
        const shell: readonly string[] = [...BAZAAR_CLIENT_MESSAGES.root, ...BAZAAR_CLIENT_MESSAGES.shop];
        for (const heavy of ["checkout", "returns", "addresses", "bazaar.catalog"]) {
            assert.ok(!shell.includes(heavy), `${heavy} is page copy, not shell copy`);
        }
    });
});
