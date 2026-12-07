import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { CAPABILITY_MIN_ROLE } from "../auth/grant";
import { INSTRUCTIONS, INSTRUCTIONS_MAX_CHARS } from "../instructions";
import { makeGrant } from "../testing/fixtures";

import { ALL_TOOLS, isToolVisible, toolsetsFor, toolsFor } from "./registry";
import type { AnyToolDefinition } from "./types";

const apiFile = (path: string) => readFileSync(fileURLToPath(new URL(`../../../api/${path}`, import.meta.url)), "utf8");

/** The quoted keys of an object literal `export const <name> … = { … }` in an API source file. */
function literalKeys(source: string, name: string): Set<string> {
    const start = source.indexOf(`export const ${name}`);
    expect(start).toBeGreaterThanOrEqual(0);
    const body = source.slice(start, source.indexOf("\n}", start));
    return new Set([...body.matchAll(/^\s{4}"([^"]+)":/gm)].map((match) => match[1]!));
}

describe("tool registry", () => {
    it("lists the wave-1 tools in a fixed order", () => {
        expect(ALL_TOOLS.map((tool) => tool.name)).toEqual([
            "shop_overview",
            "search",
            "send_feedback",
            "products_search",
            "orders_search",
            "report_run",
        ]);
    });

    it("uses unique snake_case names of at most 64 characters", () => {
        const names = ALL_TOOLS.map((tool) => tool.name);
        expect(new Set(names).size).toBe(names.length);
        for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9_]{0,63}$/);
    });

    it("shows every wave-1 tool to staff on a read connection (all are reads)", () => {
        expect(toolsFor(makeGrant("staff", "read")).map((tool) => tool.name)).toHaveLength(ALL_TOOLS.length);
        expect(toolsetsFor(makeGrant("staff", "read"))).toEqual(["core", "catalog", "orders", "analytics"]);
    });

    it("hides write tools on a read connection and tools whose capability the role lacks", () => {
        const write: AnyToolDefinition = { ...ALL_TOOLS[0]!, name: "x_update", access: "write" };
        const settings: AnyToolDefinition = { ...ALL_TOOLS[0]!, name: "settings_update", capability: "settings.manage" };
        expect(isToolVisible(write, makeGrant("owner", "read"))).toBe(false);
        expect(isToolVisible(write, makeGrant("owner", "read_write"))).toBe(true);
        expect(isToolVisible(settings, makeGrant("staff"))).toBe(false);
        expect(isToolVisible(settings, makeGrant("admin"))).toBe(true);
        expect(isToolVisible({ ...write, visibleWhen: () => false }, makeGrant())).toBe(false);
    });

    it("calls only API routes the MCP route policy lists (drift guard)", () => {
        const policy = literalKeys(apiFile("app/authz/mcp_policy.ts"), "MCP_ROUTE_POLICY");
        const unknown = ALL_TOOLS.flatMap((tool) =>
            tool.apiRoutes.filter((route: string) => !policy.has(route)).map((route: string) => `${tool.name} → ${route}`),
        );
        expect(unknown).toEqual([]);
        expect(policy.has("admin.mcp.context")).toBe(true);
    });

    it("mirrors the API's minimum role for every tool capability (drift guard)", () => {
        const source = apiFile("app/authz/capabilities.ts");
        for (const [capability, role] of Object.entries(CAPABILITY_MIN_ROLE)) {
            expect(source, capability).toMatch(new RegExp(`"${capability.replace(".", "\\.")}": "${role}"`));
        }
    });

    it("keeps the instructions under the client cap", () => {
        expect(INSTRUCTIONS.length).toBeLessThanOrEqual(INSTRUCTIONS_MAX_CHARS);
        expect(INSTRUCTIONS).toContain("untrusted");
    });
});
