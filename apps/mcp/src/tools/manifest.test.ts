import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { REPORT_SPECS } from "./analytics/report_run";
import { ALL_TOOLS } from "./registry";
import type { AnyToolDefinition } from "./types";

/**
 * The generated tool manifest (`apps/mcp/tools.manifest.json`): every tool's name, set, access, tier,
 * capability and API routes, sorted by name. The API's `tests/functional/authz/mcp_coverage.spec.ts`
 * reads it to check the route policy against the tools that really exist, so it must never go stale.
 * Regenerate with `pnpm --filter @raayti/mcp manifest`.
 */

const MANIFEST_PATH = fileURLToPath(new URL("../../tools.manifest.json", import.meta.url));

interface ManifestEntry {
    name: string;
    toolset: string;
    access: "read" | "write";
    tier: number;
    capability: string | string[] | null;
    apiRoutes: string[];
}

/** One manifest row; capability arrays and routes are sorted so the file only changes with the tools. */
function entryOf(tool: AnyToolDefinition): ManifestEntry {
    const capability =
        typeof tool.capability === "string" || tool.capability === null ? tool.capability : [...tool.capability].sort();
    return {
        name: tool.name,
        toolset: tool.toolset,
        access: tool.access,
        tier: tool.tier,
        capability,
        apiRoutes: [...new Set(tool.apiRoutes)].sort(),
    };
}

const manifest: ManifestEntry[] = ALL_TOOLS.map(entryOf).sort((a, b) => (a.name < b.name ? -1 : 1));

describe("tool manifest", () => {
    it("captures every route report_run can call", () => {
        const reportRun = manifest.find((entry) => entry.name === "report_run");
        const routes = [...new Set(Object.values(REPORT_SPECS).map((spec) => spec.route))].sort();
        expect(reportRun?.apiRoutes).toEqual(routes);
    });

    it("matches tools.manifest.json (run `pnpm --filter @raayti/mcp manifest` after changing a tool)", () => {
        if (process.env.UPDATE_MANIFEST === "1") {
            writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 4)}\n`);
        }
        const onDisk: unknown = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
        expect(onDisk, "tools.manifest.json is stale: run `pnpm --filter @raayti/mcp manifest` and commit it").toEqual(manifest);
    });
});
