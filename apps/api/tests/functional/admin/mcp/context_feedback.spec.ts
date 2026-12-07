import { test } from "@japa/runner";

import { MCP_NEVER } from "#authz/mcp_policy";
import { budgetDay } from "#services/ai/policy_defaults";
import { createGrant, grantRequest, requestLog, resetMcp } from "#tests/helpers/mcp";
import { createMember, staffBearer } from "#tests/helpers/members";
import { admin } from "#tests/helpers/team";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const CONTEXT = "/api/v1/admin/mcp/context";
const FEEDBACK = "/api/v1/admin/mcp/feedback";

/**
 * `GET /admin/mcp/context` and `POST /admin/mcp/feedback` (`docs/mcp.md` §4.7): grant-only (a
 * dashboard session gets a 404, no bearer a 401), the overview `shop_overview` builds on, and the
 * feedback inbox a read connection may write to.
 */
test.group("admin / mcp context and feedback", (group) => {
    group.each.setup(async () => {
        await resetMcp();
    });

    test("both routes are 401 without a bearer and 404 to a dashboard session", async ({ client }) => {
        (await client.get(CONTEXT)).assertStatus(401);
        (await client.post(FEEDBACK).json({ sentiment: "positive", text: "خوب" })).assertStatus(401);
        const owner = await staffBearer(await createMember({ email: "owner@ctx.test", role: "owner" }));
        (await client.get(CONTEXT).bearerToken(owner)).assertStatus(404);
        (await client.post(FEEDBACK).bearerToken(owner).json({ sentiment: "positive", text: "خوب" })).assertStatus(404);
    });

    test("the context answers the shop, the member, the connection, budgets, currency and clock", async ({ client, assert }) => {
        const admin_ = await createMember({ email: "admin@ctx.test", role: "admin", displayName: "مدیر" });
        const grant = await createGrant(admin_, { access: "read" });
        await admin()
            .table("ai_budget_usage")
            .insert([
                {
                    tenant_id: TEST_TENANT_ID,
                    user_id: grant.userId,
                    day: budgetDay(),
                    metric: "customer_rows_per_day",
                    amount: 12,
                },
                {
                    tenant_id: TEST_TENANT_ID,
                    user_id: grant.userId,
                    day: budgetDay(),
                    metric: "products_touched_per_day",
                    entity_key: "product:1",
                    amount: 1,
                },
                {
                    tenant_id: TEST_TENANT_ID,
                    user_id: grant.userId,
                    day: budgetDay(),
                    metric: "products_touched_per_day",
                    entity_key: "product:2",
                    amount: 3,
                },
            ]);
        const res = await grantRequest(client, "get", CONTEXT, grant, { tool: "shop_overview" });
        res.assertStatus(200);
        const data = res.body().data;
        assert.equal(data.shop.slug, TEST_TENANT_SLUG);
        assert.match(data.shop.storefront_url, /^https?:\/\//);
        assert.deepInclude(data.member, { id: Number(admin_.id), name: "مدیر", role: "admin" });
        assert.include(data.member.capabilities, "catalog.manage");
        for (const never of MCP_NEVER) assert.notInclude(data.member.capabilities, never);
        assert.deepEqual(data.connection, { id: grant.id, access: "read", client_name: "Claude" });
        assert.deepEqual(data.policy, { enabled: true, staff_mode: "read" });
        assert.deepEqual(data.budgets_today.customer_rows_per_day, { used: 12, limit: 500 });
        assert.deepEqual(data.budgets_today.products_touched_per_day, { used: 2, limit: 100 });
        assert.deepEqual(data.budgets_today.writes_per_day, { used: 0, limit: 2000 });
        assert.isString(data.currency.code);
        assert.isNumber(data.currency.base_ratio);
        assert.equal(data.datetime.timezone, "Asia/Tehran");
        assert.isString(data.datetime.now);
    });

    test("a read connection stores feedback with the grant, the member and the tool", async ({ client, assert }) => {
        const staff = await createMember({ email: "staff@ctx.test", role: "staff" });
        const grant = await createGrant(staff, { access: "read" });
        const res = await grantRequest(client, "post", FEEDBACK, grant, { tool: "send_feedback" }).json({
            tool: "products_search",
            sentiment: "negative",
            text: "جستجو محصول «کفش» را پیدا نکرد",
        });
        res.assertStatus(201);
        assert.deepEqual(res.body(), { data: { received: true } });
        const row = await admin().from("mcp_feedback").where("grant_id", grant.id).first();
        assert.equal(Number(row.user_id), Number(staff.id));
        assert.equal(row.tool, "products_search");
        assert.equal(row.sentiment, "negative");
        const [log] = await requestLog(grant.id);
        assert.equal(log.route_name, "admin.mcp.feedback.store");
        assert.equal(log.status, 201);
    });

    test("feedback needs a sentiment and 1–2000 characters of text", async ({ client }) => {
        const owner = await createMember({ email: "owner@ctx.test", role: "owner" });
        const grant = await createGrant(owner);
        (await grantRequest(client, "post", FEEDBACK, grant).json({ sentiment: "angry", text: "x" })).assertStatus(422);
        (await grantRequest(client, "post", FEEDBACK, grant).json({ sentiment: "neutral", text: "" })).assertStatus(422);
        (await grantRequest(client, "post", FEEDBACK, grant).json({ sentiment: "neutral", text: "x".repeat(2001) })).assertStatus(
            422,
        );
    });
});
