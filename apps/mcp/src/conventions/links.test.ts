import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { ADMIN_PATHS, adminPath, adminUrl, PENDING_ADMIN_PATHS } from "./links";

/** Every `defineRoute` / `defineListRoute` path literal of the admin's route table, with params as `:name`. */
function adminRoutePaths(): Set<string> {
    const file = fileURLToPath(new URL("../../../admin/src/lib/routes.ts", import.meta.url));
    const source = readFileSync(file, "utf8");
    const paths = new Set<string>();
    for (const match of source.matchAll(/define(?:List)?Route(?:<[^>]*>)?\(\s*["'`]([^"'`]+)["'`]/g)) {
        paths.add(match[1]!.replace(/\[(\w+)\]|\$\{?(\w+)\}?|\{(\w+)\}/g, (_whole, a, b, c) => `:${a ?? b ?? c}`));
    }
    return paths;
}

describe("dashboard links", () => {
    it("fills and encodes params", () => {
        expect(adminPath("order", { id: 42 })).toBe("/orders/42");
        expect(adminPath("settingsGroup", { group: "a b" })).toBe("/settings/a%20b");
    });

    it("joins origin, slug and path", () => {
        expect(adminUrl("https://dashboard.raayti.com", "volta", "/orders/42")).toBe(
            "https://dashboard.raayti.com/volta/orders/42",
        );
        expect(adminUrl("https://dashboard.raayti.com", "volta", "/")).toBe("https://dashboard.raayti.com/volta");
    });

    it("names only pages the admin route table defines (drift guard)", () => {
        const known = adminRoutePaths();
        expect(known.size).toBeGreaterThan(10);
        const normalise = (path: string) => path.replace(/:\w+/g, ":param");
        const knownShapes = new Set([...known].map(normalise));
        const missing = Object.entries(ADMIN_PATHS)
            .filter(([, path]) => !knownShapes.has(normalise(path)))
            .map(([page, path]) => `${page} ${path}`);
        expect(missing).toEqual([]);
        expect(Object.keys(PENDING_ADMIN_PATHS)).toEqual(["ai", "aiApprovals", "aiApproval", "posts", "post"]);
    });
});
