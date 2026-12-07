import router from "@adonisjs/core/services/router";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { MCP_ROUTE_POLICY, MCP_SETTINGS_GROUPS, type McpRoutePolicy } from "#authz/mcp_policy";
import { OrderStatus } from "#enums/order_status";
import Order from "#models/order";
import { operationRequestHash } from "#services/ai/plan_hash";
import { budgetDay } from "#services/ai/policy_defaults";
import { createGrant, grantRequest, requestLog, resetMcp } from "#tests/helpers/mcp";
import { createMember, staffBearer } from "#tests/helpers/members";
import { nextTestNumber } from "#tests/helpers/orders";
import { admin } from "#tests/helpers/team";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const CATEGORIES = "/api/v1/admin/categories";
const CATEGORY_BODY = { translations: [{ locale: "fa", name: "دستهٔ هوش مصنوعی" }] };

/**
 * Overrides route-policy entries for one test, restoring the real ones (or their absence) afterwards.
 * The table is frozen by type only; specs bend it to exercise one enforcement step on a real route.
 */
function allow(entries: Record<string, McpRoutePolicy>, cleanup: (fn: () => void) => void): void {
    const table = MCP_ROUTE_POLICY as Record<string, McpRoutePolicy>;
    const previous = new Map(Object.keys(entries).map((name) => [name, table[name]] as const));
    for (const [name, policy] of Object.entries(entries)) table[name] = policy;
    cleanup(() => {
        for (const [name, policy] of previous) {
            if (policy === undefined) delete table[name];
            else table[name] = policy;
        }
    });
}

async function resetCatalog(): Promise<void> {
    await admin().from("product_categories").where("tenant_id", TEST_TENANT_ID).delete();
}

async function usage(userId: number): Promise<number> {
    const row = await admin()
        .from("ai_budget_usage")
        .where({ tenant_id: TEST_TENANT_ID, user_id: userId, day: budgetDay(), metric: "customer_rows_per_day", entity_key: "" })
        .first();
    return Number(row?.amount ?? 0);
}

/** One processing order today with a buyer's email on it. */
async function buyerOrder(): Promise<void> {
    await Order.create({
        tenantId: TEST_TENANT_ID,
        orderNumber: await nextTestNumber("order"),
        status: OrderStatus.Processing,
        customerId: null,
        currency: "IRR",
        currencyDisplay: "IRT",
        pricesIncludeTax: true,
        createdVia: "checkout",
        billingEmail: "buyer@example.com",
        itemsTotal: 1000,
        grandTotal: 1000,
    });
}

async function guestCustomers(count: number): Promise<number[]> {
    const rows = await admin()
        .table("customers")
        .insert(
            Array.from({ length: count }, (_, i) => ({
                tenant_id: TEST_TENANT_ID,
                first_name: `مشتری ${i + 1}`,
                last_name: "آزمایشی",
                phone: `0912000000${i}`,
                country_default: "IR",
                status: "active",
            })),
        )
        .returning("id");
    return rows.map((row: { id: number | string }) => Number(row.id));
}

/**
 * `enforceMcpPolicy` (`docs/mcp.md` §4.9.4) on real routes: the allowlist, the never-list on stacked
 * gates, param allowlists, read-only connections, plan operations consumed once, PII clamping,
 * counting and masking, idempotent replays, the request log and the audit stamp.
 */
test.group("mcp / policy enforcement", (group) => {
    group.each.setup(async () => {
        await resetMcp();
        await resetCatalog();
    });

    test("a route that is not allowlisted, or carries mcp: refuse, is a logged 403", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner);
        const unlisted = await grantRequest(client, "get", "/api/v1/admin/customer-segments", grant);
        unlisted.assertStatus(403);
        assert.equal(unlisted.body().errors[0].code, "E_MCP_ROUTE_FORBIDDEN");
        const team = await grantRequest(client, "get", "/api/v1/admin/team/members", grant);
        team.assertStatus(403);
        assert.equal(team.body().errors[0].code, "E_MCP_ROUTE_FORBIDDEN");

        const log = await requestLog(grant.id);
        assert.deepEqual(
            log.map((row) => [row.route_name, row.status, row.error_code]),
            [
                ["admin.customer-segments.index", 403, "E_MCP_ROUTE_FORBIDDEN"],
                ["admin.team.members.index", 403, "E_MCP_ROUTE_FORBIDDEN"],
            ],
        );
    });

    test("a never-list capability on a stacked gate refuses even an allowlisted route", async ({ client, assert, cleanup }) => {
        allow({ "admin.customers.impersonate": { access: "write", pii: { mode: "none", reason: "spec" } } }, cleanup);
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner);
        const [customerId] = await guestCustomers(1);
        const res = await grantRequest(client, "post", `/api/v1/admin/customers/${customerId}/impersonate`, grant).json({});
        res.assertStatus(403);
        assert.equal(res.body().errors[0].code, "E_MCP_ROUTE_FORBIDDEN");
    });

    test("a settings group outside the allowlist is refused", async ({ client, assert, cleanup }) => {
        allow(
            {
                "admin.settings.groups.update": {
                    access: "write",
                    params: { group: MCP_SETTINGS_GROUPS.allowed },
                    pii: { mode: "none", reason: "spec" },
                },
            },
            cleanup,
        );
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner);
        const tax = await grantRequest(client, "patch", "/api/v1/admin/settings/tax", grant).json({});
        tax.assertStatus(403);
        assert.equal(tax.body().errors[0].code, "E_MCP_ROUTE_FORBIDDEN");
        const products = await grantRequest(client, "patch", "/api/v1/admin/settings/products", grant).json({});
        assert.notEqual(products.status(), 403);
    });

    test("a write route answers E_MCP_READ_ONLY to a read connection", async ({ client, assert, cleanup }) => {
        allow({ "admin.categories.store": { access: "write", pii: { mode: "none", reason: "spec" } } }, cleanup);
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner, { access: "read" });
        const res = await grantRequest(client, "post", CATEGORIES, grant).json(CATEGORY_BODY);
        res.assertStatus(403);
        assert.equal(res.body().errors[0].code, "E_MCP_READ_ONLY");
        assert.equal(res.body().errors[0].required_access, "read_write");
    });

    test("an idempotency key replays the stored answer and refuses a different body", async ({ client, assert, cleanup }) => {
        allow({ "admin.categories.store": { access: "write", pii: { mode: "none", reason: "spec" } } }, cleanup);
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner);
        const key = `${grant.id}:call-1:0`;
        const first = await grantRequest(client, "post", CATEGORIES, grant, { idempotencyKey: key }).json(CATEGORY_BODY);
        first.assertStatus(201);
        const again = await grantRequest(client, "post", CATEGORIES, grant, { idempotencyKey: key }).json(CATEGORY_BODY);
        again.assertStatus(201);
        assert.equal(again.header("idempotency-replay"), "true");
        assert.deepEqual(again.body(), first.body());
        const count = await admin().from("product_categories").where("tenant_id", TEST_TENANT_ID).count("* as n").first();
        assert.equal(Number(count.n), 1);

        const other = await grantRequest(client, "post", CATEGORIES, grant, { idempotencyKey: key }).json({
            translations: [{ locale: "fa", name: "دیگر" }],
        });
        other.assertStatus(409);
        assert.equal(other.body().errors[0].code, "E_IDEMPOTENCY_MISMATCH");
    });

    test("a refused write leaves no idempotency row, so the retry runs", async ({ client, assert, cleanup }) => {
        allow({ "admin.categories.store": { access: "write", pii: { mode: "none", reason: "spec" } } }, cleanup);
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner);
        const key = `${grant.id}:call-2:0`;
        (await grantRequest(client, "post", CATEGORIES, grant, { idempotencyKey: key }).json({ translations: [] })).assertStatus(
            422,
        );
        assert.isNull(await admin().from("admin_idempotency_keys").where("key", key).first());
    });

    test("audit rows written over MCP carry via=mcp, the grant, the client and the tool", async ({ client, assert, cleanup }) => {
        allow({ "admin.categories.store": { access: "write", pii: { mode: "none", reason: "spec" } } }, cleanup);
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner);
        const rid = "6f1f3c9e-6a52-4c1a-9f3e-0c2b3f5b7a11";
        (
            await grantRequest(client, "post", CATEGORIES, grant, { rid, tool: "taxonomy_upsert" }).json(CATEGORY_BODY)
        ).assertStatus(201);
        const row = await admin().from("admin_audit_log").where("action", "categories.create").first();
        assert.equal(row.via, "mcp");
        assert.equal(Number(row.oauth_grant_id), grant.id);
        assert.equal(Number(row.oauth_client_id), grant.clientId);
        assert.equal(row.mcp_tool, "taxonomy_upsert");
        assert.equal(Number(row.actor_user_id), Number(owner.id));
        assert.equal(row.payload.mcp.request_id, rid);
        assert.equal(row.payload.mcp.client_name, "Claude");
        assert.match(row.payload.mcp.args_sha256, /^[0-9a-f]{64}$/);

        (
            await client
                .post(CATEGORIES)
                .bearerToken(await staffBearer(owner))
                .json({ translations: [{ locale: "fa", name: "دستهٔ داشبورد" }] })
        ).assertStatus(201);
        const dashboard = await admin()
            .from("admin_audit_log")
            .where("action", "categories.create")
            .orderBy("id", "desc")
            .first();
        assert.isNull(dashboard.via);
        assert.notProperty(dashboard.payload, "mcp");
    });

    test("a tier-2 route needs a plan operation, which is consumed exactly once", async ({ client, assert, cleanup }) => {
        allow({ "admin.categories.store": { access: "write", tier: 2, pii: { mode: "none", reason: "spec" } } }, cleanup);
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner);
        const missing = await grantRequest(client, "post", CATEGORIES, grant).json(CATEGORY_BODY);
        missing.assertStatus(409);
        assert.equal(missing.body().errors[0].code, "E_MCP_PLAN_REQUIRED");

        const [plan] = await admin()
            .table("mcp_plans")
            .insert({
                public_id: "mpl_AAAAAAAAAAAAAAAAAAAAAA",
                tenant_id: TEST_TENANT_ID,
                grant_id: grant.id,
                account_id: grant.accountId,
                user_id: grant.userId,
                tool: "destructive_preview",
                kind: "destructive",
                tier: 2,
                status: "applying",
                rendered: JSON.stringify({}),
                expires_at: new Date(Date.now() + 900_000),
                applying_expires_at: new Date(Date.now() + 900_000),
            })
            .returning("id");
        const planId = Number((plan as { id: number | string }).id);
        await admin()
            .table("mcp_plan_operations")
            .insert([
                {
                    tenant_id: TEST_TENANT_ID,
                    plan_id: planId,
                    idx: 0,
                    route: "admin.categories.store",
                    method: "POST",
                    path: CATEGORIES,
                    body: JSON.stringify(CATEGORY_BODY),
                    req_sha256: operationRequestHash("POST", CATEGORIES, CATEGORY_BODY),
                    item_count: 1,
                },
                {
                    tenant_id: TEST_TENANT_ID,
                    plan_id: planId,
                    idx: 1,
                    route: "admin.categories.store",
                    method: "POST",
                    path: CATEGORIES,
                    body: JSON.stringify({ translations: [{ locale: "fa", name: "دیگر" }] }),
                    req_sha256: operationRequestHash("POST", CATEGORIES, { translations: [{ locale: "fa", name: "دیگر" }] }),
                    item_count: 1,
                },
            ]);
        const plan0 = { publicId: "mpl_AAAAAAAAAAAAAAAAAAAAAA", op: 0 };

        const applied = await grantRequest(client, "post", CATEGORIES, grant, { plan: plan0 }).json(CATEGORY_BODY);
        applied.assertStatus(201);
        const op = await admin().from("mcp_plan_operations").where({ plan_id: planId, idx: 0 }).first();
        assert.isNotNull(op.consumed_at);
        assert.equal(op.response_status, 201);

        const used = await grantRequest(client, "post", CATEGORIES, grant, { plan: plan0 }).json(CATEGORY_BODY);
        used.assertStatus(409);
        assert.equal(used.body().errors[0].code, "E_MCP_PLAN_OP_USED");

        const mismatch = await grantRequest(client, "post", CATEGORIES, grant, { plan: { ...plan0, op: 1 } }).json(CATEGORY_BODY);
        mismatch.assertStatus(409);
        assert.equal(mismatch.body().errors[0].code, "E_MCP_PLAN_MISMATCH");

        const withQuery = await grantRequest(client, "post", `${CATEGORIES}?force=true`, grant, {
            plan: { ...plan0, op: 1 },
        }).json({
            translations: [{ locale: "fa", name: "دیگر" }],
        });
        withQuery.assertStatus(409);
        assert.equal(withQuery.body().errors[0].code, "E_MCP_PLAN_MISMATCH", "a query the owner never saw breaks the binding");

        await admin()
            .from("mcp_plans")
            .where("id", planId)
            .update({ applying_expires_at: new Date(Date.now() - 1000) });
        const expired = await grantRequest(client, "post", CATEGORIES, grant, { plan: { ...plan0, op: 1 } }).json({
            translations: [{ locale: "fa", name: "دیگر" }],
        });
        expired.assertStatus(410);
        assert.equal(expired.body().errors[0].code, "E_MCP_PLAN_EXPIRED");

        const log = await requestLog(grant.id);
        const appliedRow = log.find((row) => row.status === 201);
        assert.equal(Number(appliedRow?.plan_id), planId);
        assert.equal(appliedRow?.plan_op, 0);
    });

    test("a retried plan operation with the same idempotency key replays its answer", async ({ client, assert, cleanup }) => {
        allow({ "admin.categories.store": { access: "write", tier: 2, pii: { mode: "none", reason: "spec" } } }, cleanup);
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner);
        const publicId = "mpl_BBBBBBBBBBBBBBBBBBBBBB";
        const [plan] = await admin()
            .table("mcp_plans")
            .insert({
                public_id: publicId,
                tenant_id: TEST_TENANT_ID,
                grant_id: grant.id,
                account_id: grant.accountId,
                user_id: grant.userId,
                tool: "destructive_preview",
                kind: "destructive",
                tier: 2,
                status: "applying",
                rendered: JSON.stringify({}),
                expires_at: new Date(Date.now() + 900_000),
                applying_expires_at: new Date(Date.now() + 900_000),
            })
            .returning("id");
        await admin()
            .table("mcp_plan_operations")
            .insert({
                tenant_id: TEST_TENANT_ID,
                plan_id: Number((plan as { id: number | string }).id),
                idx: 0,
                route: "admin.categories.store",
                method: "POST",
                path: CATEGORIES,
                body: JSON.stringify(CATEGORY_BODY),
                req_sha256: operationRequestHash("POST", CATEGORIES, CATEGORY_BODY),
                item_count: 1,
            });
        const call = { plan: { publicId, op: 0 }, idempotencyKey: `${grant.id}:retry:0` };
        const first = await grantRequest(client, "post", CATEGORIES, grant, call).json(CATEGORY_BODY);
        first.assertStatus(201);
        const retry = await grantRequest(client, "post", CATEGORIES, grant, call).json(CATEGORY_BODY);
        retry.assertStatus(201);
        assert.equal(retry.header("idempotency-replay"), "true");
        assert.deepEqual(retry.body(), first.body());
        const count = await admin().from("product_categories").where("tenant_id", TEST_TENANT_ID).count("* as n").first();
        assert.equal(Number(count.n), 1, "the retry did not create a second category");
    });

    test("customer lists are clamped to the rows left today, counted and logged with the ids", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner);
        const ids = await guestCustomers(5);
        await admin().table("ai_budget_usage").insert({
            tenant_id: TEST_TENANT_ID,
            user_id: grant.userId,
            day: budgetDay(),
            metric: "customer_rows_per_day",
            amount: 497,
        });

        const res = await grantRequest(client, "get", "/api/v1/admin/customers", grant, { tool: "customers_search" }).qs({
            limit: 50,
        });
        res.assertStatus(200);
        assert.lengthOf(res.body().data, 3);
        assert.equal(await usage(grant.userId), 500);
        const [row] = await requestLog(grant.id);
        assert.equal(row.pii_rows, 3);
        assert.sameMembers(
            (row.pii_entity_ids as string[]).map(Number),
            res.body().data.map((customer: { id: number }) => Number(customer.id)),
        );
        assert.includeMembers(ids, (row.pii_entity_ids as string[]).map(Number));

        const over = await grantRequest(client, "get", "/api/v1/admin/customers", grant).qs({ limit: 5 });
        over.assertStatus(409);
        assert.equal(over.body().errors[0].code, "E_AI_BUDGET_EXCEEDED");
        assert.equal(over.body().errors[0].metric, "customer_rows_per_day");
        assert.isFalse(over.body().errors[0].approvable);
        assert.equal(over.body().errors[0].hint, "customers_export_preview");
        assert.equal(await usage(grant.userId), 500);
    });

    test("dashboard customer lists are neither clamped nor counted", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        await guestCustomers(4);
        const res = await client.get("/api/v1/admin/customers").bearerToken(await staffBearer(owner));
        res.assertStatus(200);
        assert.lengthOf(res.body().data, 4);
        assert.equal(await usage(Number(owner.id)), 0);
    });

    test("order lists strip the customer's contact details for a grant only", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner);
        await Order.create({
            tenantId: TEST_TENANT_ID,
            orderNumber: await nextTestNumber("order"),
            status: OrderStatus.Processing,
            customerId: null,
            currency: "IRR",
            currencyDisplay: "IRT",
            pricesIncludeTax: true,
            createdVia: "checkout",
            billingEmail: "buyer@example.com",
            itemsTotal: 1000,
            grandTotal: 1000,
        });
        const viaGrant = await grantRequest(client, "get", "/api/v1/admin/orders", grant, { tool: "orders_search" });
        viaGrant.assertStatus(200);
        assert.lengthOf(viaGrant.body().data, 1);
        assert.notProperty(viaGrant.body().data[0], "billing_email");
        assert.notProperty(viaGrant.body().data[0], "billing_phone");
        assert.property(viaGrant.body().data[0], "order_number");

        const dashboard = await client.get("/api/v1/admin/orders").bearerToken(await staffBearer(owner));
        assert.equal(dashboard.body().data[0].billing_email, "buyer@example.com");
    });

    test("a grant cannot rebuild a hidden billing email from search or filters", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner);
        await buyerOrder();
        const list = (qs: Record<string, unknown>) => grantRequest(client, "get", "/api/v1/admin/orders", grant).qs(qs);

        const prefix = await list({ q: "buy" });
        prefix.assertStatus(200);
        assert.lengthOf(prefix.body().data, 0, "a substring of the hidden email matches nothing");
        const whole = await list({ q: "Buyer@Example.com" });
        whole.assertStatus(200);
        assert.lengthOf(whole.body().data, 1, "the whole address still finds the order");

        for (const qs of [{ "filter[]": "billing_email:contains:buy" }, { "filterOr[]": "billing_email:eq:buyer@example.com" }]) {
            const refused = await list(qs);
            refused.assertStatus(422);
            assert.equal(refused.body().errors[0].code, "E_MCP_FIELD_FORBIDDEN");
        }
        const counts = await grantRequest(client, "get", "/api/v1/admin/orders/counts", grant).qs({
            "filter[]": "billing_email:contains:buy",
        });
        counts.assertStatus(422);

        const dashboard = await client
            .get("/api/v1/admin/orders")
            .bearerToken(await staffBearer(owner))
            .qs({ q: "buy" });
        assert.lengthOf(dashboard.body().data, 1, "the dashboard keeps its substring search");
    });

    test("no aggregate report hands a grant an email or a mobile number", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner);
        await buyerOrder();
        const today = DateTime.now().setZone("Asia/Tehran").toISODate()!;
        const patterns = new Map(
            Object.values(router.toJSON())
                .flat()
                .map((route) => [route.name, route.pattern] as const),
        );
        const identity = /[^\s"@]+@[^\s"@]+\.[a-z]{2,}|(?:\+98|0)9\d{9}/i;

        const orders = await grantRequest(client, "get", "/api/v1/admin/reports/orders", grant).qs({
            date_from: today,
            date_to: today,
        });
        orders.assertStatus(200);
        assert.isAbove(JSON.stringify(orders.body()).length, 0);
        assert.notMatch(JSON.stringify(orders.body()), identity);

        const reports = Object.entries(MCP_ROUTE_POLICY).filter(([, policy]) => policy.limiter === "mcp_reports");
        assert.isAbove(reports.length, 5);
        for (const [name, policy] of reports) {
            const pattern = patterns.get(name);
            if (!pattern || pattern.includes(":")) continue;
            const res = await grantRequest(client, "get", pattern, grant).qs({ date_from: today, date_to: today });
            if (policy.pii.mode === "none") assert.notMatch(JSON.stringify(res.body()), identity, name);
        }
    });

    test("successful reads are logged after the response with the tool and the route", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@policy.test", role: "owner" });
        const grant = await createGrant(owner);
        (
            await grantRequest(client, "get", "/api/v1/admin/orders/counts", grant, { tool: "shop_overview" }).qs({ fresh: 1 })
        ).assertStatus(200);
        const [row] = await requestLog(grant.id);
        assert.equal(row.route_name, "admin.orders.counts");
        assert.equal(row.tool, "shop_overview");
        assert.equal(row.status, 200);
        assert.equal(row.method, "GET");
        assert.equal(row.pii_rows, 0);
        assert.equal(Number(row.user_id), Number(owner.id));
    });
});
