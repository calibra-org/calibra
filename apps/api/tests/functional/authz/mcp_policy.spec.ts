import router from "@adonisjs/core/services/router";
import { test } from "@japa/runner";

import { CAPABILITY_MIN_ROLE } from "#authz/capabilities";
import { MCP_NEVER, MCP_ROUTE_POLICY, MCP_SETTINGS_GROUPS } from "#authz/mcp_policy";
import type { MemberGateOptions } from "#middleware/member_middleware";
import { SETTINGS_GROUP_KEYS } from "#services/settings_groups";
import env from "#start/env";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, staffBearer } from "#tests/helpers/members";

interface NamedRoute {
    name: string | undefined;
    pattern: string;
    gates: MemberGateOptions[];
    middleware: string[];
}

/** Every registered route with its name, member gates and named middleware. */
function walk(): NamedRoute[] {
    return Object.values(router.toJSON())
        .flat()
        .map((route) => {
            const named = [...route.middleware.all()]
                .map((m) => m as { name?: string; args?: unknown })
                .filter((m) => typeof m.name === "string" && m.name !== "");
            return {
                name: route.name,
                pattern: route.pattern,
                gates: named.filter((m) => m.name === "member").map((m) => m.args as MemberGateOptions),
                middleware: named.map((m) => m.name!),
            };
        });
}

/**
 * The MCP route allowlist and gates (`docs/mcp.md` §4.9): every allowlisted name is a real route that
 * no gate refuses to a grant; the never-list stays out; the AI management surface refuses grants; the
 * grant-only routes, the introspection route and the OAuth stubs answer as the contract says.
 */
test.group("authz / mcp policy", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
    });

    test("every allowlisted route exists, and no gate on it refuses a grant or needs a never-list capability", ({ assert }) => {
        const byName = new Map(walk().map((route) => [route.name, route]));
        const missing: string[] = [];
        const refused: string[] = [];
        for (const name of Object.keys(MCP_ROUTE_POLICY)) {
            const route = byName.get(name);
            if (!route) {
                missing.push(name);
                continue;
            }
            for (const gate of route.gates) {
                const caps = [gate.can, gate.write].filter((c): c is NonNullable<typeof c> => typeof c === "string");
                if (gate.mcp === "refuse" || caps.some((cap) => MCP_NEVER.includes(cap))) refused.push(name);
            }
        }
        assert.deepEqual(missing, [], "allowlisted names without a route");
        assert.deepEqual(refused, [], "allowlisted routes a grant can never pass");
    });

    test("the never-list names known capabilities, including every ai.* one", ({ assert }) => {
        for (const cap of MCP_NEVER) assert.isTrue(Object.hasOwn(CAPABILITY_MIN_ROLE, cap), cap);
        for (const cap of Object.keys(CAPABILITY_MIN_ROLE).filter((c) => c.startsWith("ai."))) {
            assert.include(MCP_NEVER, cap);
        }
    });

    test("every settings group is either allowed or refused over AI, never both", ({ assert }) => {
        const allowed: readonly string[] = MCP_SETTINGS_GROUPS.allowed;
        const refused: readonly string[] = MCP_SETTINGS_GROUPS.refused;
        assert.sameMembers([...allowed, ...refused], [...SETTINGS_GROUP_KEYS]);
        assert.deepEqual(
            allowed.filter((key) => refused.includes(key)),
            [],
        );
    });

    test("the AI management routes refuse grants, and the grant-only routes are walled off", ({ assert }) => {
        const routes = walk();
        const management = routes.filter((route) => route.pattern.startsWith("/api/v1/admin/ai/"));
        assert.isAbove(management.length, 5);
        for (const route of management) {
            assert.isTrue(
                route.gates.some((gate) => gate.mcp === "refuse"),
                `${route.pattern} must carry mcp: "refuse"`,
            );
        }
        const grantOnly = routes.filter((route) => route.gates.some((gate) => gate.mcp === "only"));
        assert.sameMembers(
            grantOnly.map((route) => route.name),
            [
                "admin.mcp.context",
                "admin.mcp.feedback.store",
                "admin.mcp.plans.store",
                "admin.mcp.plans.show",
                "admin.mcp.plans.claim",
                "admin.mcp.plans.complete",
                "admin.mcp.plans.export_next",
                "admin.mcp.jobs.product_exports.show",
                "admin.mcp.drafts.design.show",
                "admin.mcp.drafts.design.update",
                "admin.mcp.drafts.pages.show",
                "admin.mcp.drafts.pages.update",
                "admin.mcp.drafts.posts.show",
                "admin.mcp.drafts.posts.update",
            ],
        );
        const introspect = routes.find((route) => route.name === "internal.mcp.introspect");
        assert.includeMembers(introspect?.middleware ?? [], ["mcpService"]);
    });

    test("a grant-only route answers 404 to a dashboard session", async ({ client, assert }) => {
        const owner = await staffBearer(await createMember({ email: "owner@mcp.test", role: "owner" }));
        const res = await client.get("/api/v1/admin/mcp/context").bearerToken(owner);
        res.assertStatus(404);
        assert.equal(res.body().errors[0].code, "E_ROUTE_NOT_FOUND");
    });

    test("introspection hides behind the service secret; the OAuth endpoints are tenant-less", async ({ client, assert }) => {
        const bare = await client.post("/internal/mcp/introspect").json({ token: "mat_x", request_id: "r" });
        bare.assertStatus(404);
        assert.equal(bare.body().errors[0].code, "E_ROUTE_NOT_FOUND");
        const wrong = await client
            .post("/internal/mcp/introspect")
            .header("X-Raayti-Mcp-Service", "not-the-secret")
            .json({ token: "mat_x", request_id: "r" });
        wrong.assertStatus(404);
        const signed = await client
            .post("/internal/mcp/introspect")
            .header("X-Raayti-Mcp-Service", env.get("MCP_SERVICE_SECRET") ?? "")
            .json({ token: "mat_x", request_id: "8f0e7c3a-2b1d-4c5e-9f6a-1b2c3d4e5f60" });
        signed.assertStatus(200);
        assert.deepEqual(signed.body(), { active: false });

        const token = await client
            .post("/api/v1/oauth/token")
            .header("X-Raayti-Tenant", "no-such-shop")
            .form({ grant_type: "authorization_code" });
        token.assertStatus(400);
        assert.equal(token.body().error, "invalid_request", "tenant-less: an unknown shop header changes nothing");
    });
});
