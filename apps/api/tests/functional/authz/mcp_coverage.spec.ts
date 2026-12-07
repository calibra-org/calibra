import router from "@adonisjs/core/services/router";
import { test } from "@japa/runner";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { isMcpNever, MCP_ROUTE_POLICY, MCP_ROUTES_DASHBOARD_ONLY, MCP_ROUTES_PLANNED } from "#authz/mcp_policy";
import type { MemberGateOptions } from "#middleware/member_middleware";

/** The generated tool manifest (`pnpm --filter @raayti/mcp manifest`), from the repo root. */
const MANIFEST_PATH = resolve(import.meta.dirname, "../../../../../apps/mcp/tools.manifest.json");

const POLICY_FILE = "apps/api/app/authz/mcp_policy.ts";

interface ManifestTool {
    name: string;
    access: "read" | "write";
    apiRoutes: string[];
}

interface AdminRoute {
    name: string;
    pattern: string;
    /** A gate refuses every grant: `mcp: "refuse"` or a never-list capability (`assertMcpGate`). */
    autoRefused: boolean;
}

/** Every `/api/v1/admin` route with whether its gate chain refuses grants on its own. */
function adminRoutes(): AdminRoute[] {
    return Object.values(router.toJSON())
        .flat()
        .filter((route) => route.pattern.startsWith("/api/v1/admin/"))
        .map((route) => {
            const gates = [...route.middleware.all()]
                .map((m) => m as { name?: string; args?: unknown })
                .filter((m) => m.name === "member")
                .map((m) => m.args as MemberGateOptions);
            return {
                name: route.name ?? `<unnamed ${route.pattern}>`,
                pattern: route.pattern,
                autoRefused: gates.some((gate) => gate.mcp === "refuse" || isMcpNever(gate.can) || isMcpNever(gate.write)),
            };
        });
}

function readManifest(): ManifestTool[] {
    return JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as ManifestTool[];
}

/** A failure message: what is wrong, the routes, and the fix. */
function report(problem: string, routes: string[], fix: string): string {
    return `${problem}:\n  ${routes.join("\n  ")}\n→ ${fix}`;
}

/**
 * MCP coverage can never drift silently (`docs/mcp.md` §4.9.4, §5.11): every admin route is decided
 * exactly once (allowlisted, planned for a catalog tool, dashboard-only, or refused by its own gates),
 * and the allowlist matches the tools that exist (`apps/mcp/tools.manifest.json`).
 */
test.group("authz / mcp coverage", () => {
    test("every admin route is classified exactly once", ({ assert }) => {
        const routes = adminRoutes();
        assert.isAbove(routes.length, 100);

        const unnamed = routes.filter((route) => route.name.startsWith("<unnamed")).map((route) => route.pattern);
        assert.deepEqual(unnamed, [], report("Admin routes without a name", unnamed, "give each route an `.as(…)` name"));

        const inPolicy = (name: string) => Object.hasOwn(MCP_ROUTE_POLICY, name);
        const planned = (name: string) => Object.hasOwn(MCP_ROUTES_PLANNED, name);
        const dashboardOnly = (name: string) => Object.hasOwn(MCP_ROUTES_DASHBOARD_ONLY, name);

        const unclassified = routes
            .filter((route) => !route.autoRefused && !inPolicy(route.name) && !planned(route.name) && !dashboardOnly(route.name))
            .map((route) => `${route.name} (${route.pattern})`);
        assert.deepEqual(
            unclassified,
            [],
            report(
                "Admin routes nobody decided for MCP",
                unclassified,
                `in ${POLICY_FILE}, add each to MCP_ROUTE_POLICY (an existing tool calls it), MCP_ROUTES_PLANNED (a §5 catalog tool will call it) or MCP_ROUTES_DASHBOARD_ONLY (never over AI, with a reason)`,
            ),
        );

        const both = Object.keys(MCP_ROUTES_DASHBOARD_ONLY).filter((name) => inPolicy(name) || planned(name));
        assert.deepEqual(
            both,
            [],
            report(
                "Routes both dashboard-only and allowlisted or planned",
                both,
                "remove each from MCP_ROUTES_DASHBOARD_ONLY, or from MCP_ROUTE_POLICY / MCP_ROUTES_PLANNED",
            ),
        );

        const refusedButListed = routes
            .filter((route) => route.autoRefused && (inPolicy(route.name) || planned(route.name) || dashboardOnly(route.name)))
            .map((route) => route.name);
        assert.deepEqual(
            refusedButListed,
            [],
            report(
                'Routes whose gates already refuse grants (never-list capability or mcp: "refuse") but are listed',
                refusedButListed,
                "remove each from MCP_ROUTE_POLICY, MCP_ROUTES_PLANNED and MCP_ROUTES_DASHBOARD_ONLY: the gate decides",
            ),
        );
    });

    test("no map names a route that does not exist", ({ assert }) => {
        const names = new Set(adminRoutes().map((route) => route.name));
        const maps = {
            MCP_ROUTE_POLICY,
            MCP_ROUTES_PLANNED,
            MCP_ROUTES_DASHBOARD_ONLY,
        };
        for (const [map, entries] of Object.entries(maps)) {
            const stale = Object.keys(entries).filter((name) => !names.has(name));
            assert.deepEqual(
                stale,
                [],
                report(`${map} keys that are not admin routes`, stale, `remove or rename them in ${map} (${POLICY_FILE})`),
            );
        }
    });

    test("the allowlist matches the tools in apps/mcp/tools.manifest.json", ({ assert }) => {
        const tools = readManifest();
        assert.isAbove(tools.length, 0);
        const toolNames = new Set(tools.map((tool) => tool.name));

        const unlisted = tools.flatMap((tool) =>
            tool.apiRoutes.filter((route) => !Object.hasOwn(MCP_ROUTE_POLICY, route)).map((route) => `${tool.name} → ${route}`),
        );
        assert.deepEqual(
            unlisted,
            [],
            report(
                "Tools call routes the policy does not allowlist",
                unlisted,
                `add each route to MCP_ROUTE_POLICY (${POLICY_FILE}) with its access and pii, and drop it from MCP_ROUTES_PLANNED`,
            ),
        );

        const usedBy = new Map<string, ManifestTool[]>();
        for (const tool of tools) {
            for (const route of tool.apiRoutes) usedBy.set(route, [...(usedBy.get(route) ?? []), tool]);
        }
        const planned = (name: string) => Object.hasOwn(MCP_ROUTES_PLANNED, name);

        const unused = Object.keys(MCP_ROUTE_POLICY).filter((name) => !usedBy.has(name) && !planned(name));
        assert.deepEqual(
            unused,
            [],
            report(
                "Allowlisted routes no tool calls",
                unused,
                "add the route to the calling tool's apiRoutes and run `pnpm --filter @raayti/mcp manifest`, list it in MCP_ROUTES_PLANNED with the §5 tool that will call it, or remove it from MCP_ROUTE_POLICY",
            ),
        );

        const writeWithoutWriter = Object.entries(MCP_ROUTE_POLICY)
            .filter(([name, entry]) => entry.access === "write" && !planned(name))
            .filter(([name]) => !(usedBy.get(name) ?? []).some((tool) => tool.access === "write"))
            .map(([name]) => name);
        assert.deepEqual(
            writeWithoutWriter,
            [],
            report(
                "Write routes in the policy that only read tools call",
                writeWithoutWriter,
                'call the route from a tool with access "write" (read connections must never reach it), or set the policy entry\'s access to "read" if it changes no shop data',
            ),
        );

        const shipped = [...new Set(Object.values(MCP_ROUTES_PLANNED))].filter((tool) => toolNames.has(tool));
        assert.deepEqual(
            shipped,
            [],
            report(
                "MCP_ROUTES_PLANNED still lists tools that now exist",
                shipped,
                "remove their routes from MCP_ROUTES_PLANNED: each must now be in the tool's apiRoutes and MCP_ROUTE_POLICY, or move to MCP_ROUTES_DASHBOARD_ONLY",
            ),
        );
    });
});
