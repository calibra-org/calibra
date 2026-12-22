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
    it("lists the tools in a fixed order", () => {
        expect(ALL_TOOLS.map((tool) => tool.name)).toEqual([
            "shop_overview",
            "search",
            "jobs_get",
            "send_feedback",
            "plan_apply",
            "products_search",
            "product_get",
            "product_create",
            "product_update",
            "products_bulk_preview",
            "product_trash",
            "variations_upsert",
            "inventory_adjust",
            "taxonomy_list",
            "taxonomy_upsert",
            "products_export_start",
            "reviews_list",
            "review_moderate",
            "orders_search",
            "order_get",
            "order_update_status",
            "order_update_address",
            "order_add_note",
            "returns_search",
            "return_update",
            "customers_search",
            "customer_get",
            "customer_create",
            "customer_update",
            "customers_export_preview",
            "customers_export_fetch",
            "coupons_search",
            "coupon_upsert",
            "merchandising_list",
            "merchandising_upsert",
            "reorder",
            "pages_list",
            "page_create",
            "posts_list",
            "post_create",
            "post_taxonomy_list",
            "draft_get",
            "draft_update",
            "media_list",
            "media_import_url",
            "settings_get",
            "settings_update",
            "shipping_tax_update",
            "destructive_preview",
            "report_run",
            "sales_invoices_list",
            "sales_invoice_get",
            "sales_invoice_create_draft",
            "sales_invoice_update_draft",
        ]);
    });

    it("uses unique snake_case names of at most 64 characters", () => {
        const names = ALL_TOOLS.map((tool) => tool.name);
        expect(new Set(names).size).toBe(names.length);
        for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9_]{0,63}$/);
    });

    it("shows staff on a read connection every read tool and no write tool", () => {
        const visible = toolsFor(makeGrant("staff", "read"));
        expect(visible.map((tool) => tool.name)).toEqual(
            ALL_TOOLS.filter((tool) => tool.access === "read").map((tool) => tool.name),
        );
        expect(visible.map((tool) => tool.name)).toContain("products_export_start");
        expect(visible.map((tool) => tool.name)).not.toContain("product_update");
        expect(toolsetsFor(makeGrant("staff", "read"))).toEqual([
            "core",
            "catalog",
            "orders",
            "customers",
            "marketing",
            "content",
            "settings",
            "analytics",
            "sales_invoices",
        ]);
    });

    it("sets every write tool's annotations to a write and every read tool's to a read", () => {
        for (const tool of ALL_TOOLS) {
            if (tool.access === "write" && tool.tier < 2) expect(tool.annotations.readOnlyHint, tool.name).toBe(false);
            if (tool.tier === 0 && tool.access === "read" && tool.name !== "send_feedback") {
                expect(tool.annotations.readOnlyHint, tool.name).toBe(true);
            }
            expect(tool.annotations.openWorldHint, tool.name).toBe(tool.name === "media_import_url");
        }
    });

    it("counts the v1 catalog (54 tools) and shows media_import_url only when the owner allows imports", () => {
        expect(ALL_TOOLS).toHaveLength(54);
        const owner = makeGrant("owner");
        expect(toolsFor(owner).map((tool) => tool.name)).not.toContain("media_import_url");
        const importing = { ...owner, policy: { ...owner.policy, mediaImport: true } };
        expect(toolsFor(importing).map((tool) => tool.name)).toContain("media_import_url");
        expect(toolsFor(makeGrant("staff", "read")).length).toBeLessThanOrEqual(27);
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

    it("takes a request_id on every write tool that is not idempotent, so a retry replays instead of writing twice", () => {
        const missing = ALL_TOOLS.filter(
            (tool) => tool.access === "write" && tool.annotations.idempotentHint === false && !("request_id" in tool.input.shape),
        ).map((tool) => tool.name);
        expect(missing).toEqual([]);
    });

    it("keeps the instructions under the client cap", () => {
        expect(INSTRUCTIONS.length).toBeLessThanOrEqual(INSTRUCTIONS_MAX_CHARS);
        expect(INSTRUCTIONS).toContain("untrusted");
    });
});
