import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ALL_TOOLS } from "./tools/registry";

/**
 * The Claude Code plugin (`apps/mcp/plugin`, `docs/mcp.md` §9.3 WP-10): its manifest parses, the MCP
 * config reads the token only from `RAAYTI_MCP_TOKEN`, and the skill names only tools that exist.
 */

const read = (path: string): string => readFileSync(new URL(`../plugin/${path}`, import.meta.url), "utf8");

describe("the Claude Code plugin", () => {
    it("has a plugin manifest with a kebab-case name and a version", () => {
        const manifest = JSON.parse(read(".claude-plugin/plugin.json")) as { name: string; version: string };
        expect(manifest.name).toMatch(/^[a-z0-9-]+$/);
        expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    });

    it("reads the token from RAAYTI_MCP_TOKEN only, never inline", () => {
        const raw = read(".mcp.json");
        const config = JSON.parse(raw) as {
            mcpServers: Record<string, { type: string; url: string; headers: Record<string, string> }>;
        };
        const servers = Object.values(config.mcpServers);
        expect(servers).toHaveLength(1);
        const [server] = servers;
        expect(server!.type).toBe("http");
        expect(server!.url).toMatch(/^\$\{RAAYTI_MCP_URL:-https:\/\/mcp\.[a-z.]+\/mcp\}$/);
        expect(server!.headers).toEqual({ Authorization: "Bearer ${RAAYTI_MCP_TOKEN}" });
        expect(raw).not.toMatch(/raayti_mpt_|mat_[A-Za-z0-9]/);
    });

    it("has a skill with a name and a description, naming only registered tools", () => {
        const skill = read("skills/raayti-shop-ops/SKILL.md");
        const front = /^---\n([\s\S]*?)\n---\n/.exec(skill)?.[1] ?? "";
        expect(front).toMatch(/^name: raayti-shop-ops$/m);
        expect(front).toMatch(/^description: .{40,1024}$/m);
        const tools = new Set(ALL_TOOLS.map((tool) => tool.name));
        const named = [...skill.matchAll(/`([a-z]+(?:_[a-z0-9]+)+)`/g)].map((match) => match[1]!);
        const fields = new Set([
            "request_id",
            "plan_id",
            "requires_approval",
            "approval_url",
            "admin_url",
            "adjust_by",
            "tax_rates",
        ]);
        const periods = new Set([
            "last_7_days",
            "last_30_days",
            "this_week",
            "this_month",
            "last_month",
            "this_year",
            "last_year",
        ]);
        const unknown = named.filter((name) => !tools.has(name) && !fields.has(name) && !periods.has(name));
        expect(unknown).toEqual([]);
        expect(named.filter((name) => tools.has(name)).length).toBeGreaterThan(30);
    });
});
