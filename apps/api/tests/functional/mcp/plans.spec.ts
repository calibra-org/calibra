import { test } from "@japa/runner";

import { MCP_ROUTE_POLICY, type McpRoutePolicy } from "#authz/mcp_policy";
import { budgetDay } from "#services/ai/policy_defaults";
import { flushMcpWrites } from "#services/ai/request_log";
import { runAiSweep } from "#services/oauth/sweep";
import { createProduct } from "#tests/functional/catalog/helpers";
import { createGrant, grantRequest, requestLog, resetMcp, type TestGrant } from "#tests/helpers/mcp";
import { createMember, staffBearer } from "#tests/helpers/members";
import { reauthFor } from "#tests/helpers/oauth";
import { ensureOtherTenant, OTHER_TENANT_ID } from "#tests/helpers/other_tenant";
import { admin } from "#tests/helpers/team";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const PLANS = "/api/v1/admin/mcp/plans";
const BATCH = "/api/v1/admin/products/batch";
const ZONE_NAME = "منطقه آزمایشی پلن";

/** The plan routes reach these as plan operations; WP-7's later slices add the real entries. */
function errorOf(res: { body(): { errors: Array<Record<string, unknown>> } }): Record<string, unknown> {
    return res.body().errors[0]!;
}

async function product(regularPrice = 1_000_000, type: "simple" | "variable" = "simple") {
    return createProduct({ fa: { name: "گوشی آزمایشی" }, en: { name: "Spec phone" }, regularPrice, type });
}

async function setBudgets(budgets: Record<string, Record<string, number>>, selfApprove = false): Promise<void> {
    await admin()
        .table("ai_policies")
        .insert({ tenant_id: TEST_TENANT_ID, budgets: JSON.stringify(budgets), self_approve: selfApprove })
        .onConflict("tenant_id")
        .merge(["budgets", "self_approve"]);
}

function bulkPlan(update: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) {
    return {
        kind: "products_bulk",
        tool: "products_bulk_preview",
        operations: [{ route: "admin.products.batch", method: "POST", path: BATCH, body: { update, ...extra } }],
    };
}

async function customers(count: number): Promise<number[]> {
    const ids: number[] = [];
    for (let i = 0; i < count; i += 1) {
        const [row] = await admin()
            .table("customers")
            .insert({
                tenant_id: TEST_TENANT_ID,
                first_name: `مشتری${i}`,
                last_name: "آزمایشی",
                phone: `0912000000${i}`,
                country_default: "IR",
            })
            .returning("id");
        ids.push(Number((row as { id: number | string }).id));
    }
    return ids;
}

/** A customer export created by `grant`, approved by `approver`, and claimed: ready for pages. */
async function approvedExport(
    client: Parameters<typeof grantRequest>[0],
    grant: TestGrant,
    approverBearer: string,
    fields: string[],
): Promise<string> {
    const created = await grantRequest(client, "post", PLANS, grant).json({
        kind: "customer_export",
        tool: "customers_export_preview",
        query: {},
        fields,
    });
    created.assertStatus(201);
    const id = created.body().data.id as string;
    const reauth = await reauthFor(client, approverBearer, `ai.approve:${id}`);
    (
        await client.post(`/api/v1/admin/ai/approvals/${id}/approve`).bearerToken(approverBearer).json({ reauth_token: reauth })
    ).assertStatus(200);
    (await grantRequest(client, "post", `${PLANS}/${id}/claim`, grant)).assertStatus(200);
    return id;
}

/**
 * WP-7 slice 2 (`docs/mcp.md` §4.6, §5.5, §7.2): plans of every kind created, validated and tiered by
 * the API, claimed, applied once per operation through the policy middleware, completed, expired,
 * and customer exports paged on the server.
 */
test.group("mcp / plans", (group) => {
    group.each.setup(async () => {
        await resetMcp();
        await admin().from("inventory_movements").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("products").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("customers").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("shipping_zones").where("tenant_id", TEST_TENANT_ID).where("name", ZONE_NAME).delete();
        await admin().from("admin_notifications").where("tenant_id", TEST_TENANT_ID).delete();
    });

    test("products_bulk: rendered from the database, claimed, applied once through the middleware, completed", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@plans.test", role: "owner" });
        const grant = await createGrant(owner);
        const phone = await product(1_000_000);
        const body = {
            update: [
                { id: Number(phone.id), regular_price: 1_100_000 },
                { id: 999_999, status: "draft" },
            ],
        };

        const created = await grantRequest(client, "post", PLANS, grant).json({
            ...bulkPlan(body.update),
            tier: 3,
            ai_note: "ده درصد گران‌تر",
        });
        created.assertStatus(201);
        created.assertAgainstApiSpec();
        const plan = created.body().data;
        assert.match(plan.id, /^mpl_[A-Za-z0-9_-]{22}$/);
        assert.equal(plan.tier, 2, "the tier the app sends is ignored");
        assert.equal(plan.status, "previewed");
        assert.isNull(plan.approval_url);
        assert.deepEqual(plan.operations, [{ idx: 0, route: "admin.products.batch", item_count: 2 }]);
        assert.equal(plan.rendered.count, 1);
        assert.equal(plan.rendered.rial_delta, 100_000);
        assert.deepInclude(plan.rendered.items[0], { entity_kind: "product", entity_id: Number(phone.id), name: "گوشی آزمایشی" });
        assert.deepInclude(plan.rendered.items[0].before, { regular_price: 1_000_000, effective_price: 1_000_000 });
        assert.deepInclude(plan.rendered.items[0].after, { regular_price: 1_100_000, effective_price: 1_100_000 });
        assert.deepEqual(plan.rendered.skipped, [{ entity_kind: "product", entity_id: 999_999, reason: "not_found" }]);

        const dashboard = await client.get(`${PLANS}/${plan.id}`).bearerToken(await staffBearer(owner));
        dashboard.assertStatus(404);

        const early = await grantRequest(client, "post", BATCH, grant, { plan: { publicId: plan.id, op: 0 } }).json(body);
        early.assertStatus(409);
        assert.equal(errorOf(early).code, "E_MCP_PLAN_STATE", "a previewed plan is claimed before it applies");

        const claimed = await grantRequest(client, "post", `${PLANS}/${plan.id}/claim`, grant);
        claimed.assertStatus(200);
        claimed.assertAgainstApiSpec();
        assert.equal(claimed.body().data.status, "applying");
        assert.deepEqual(
            claimed.body().data.operations,
            [
                {
                    idx: 0,
                    route: "admin.products.batch",
                    item_count: 2,
                    method: "POST",
                    path: BATCH,
                    body,
                    consumed: false,
                },
            ],
            "the grant's claim carries each stored request, so a stateless apply replays it as hashed",
        );
        const twice = await grantRequest(client, "post", `${PLANS}/${plan.id}/claim`, grant);
        twice.assertStatus(409);
        assert.equal(errorOf(twice).code, "E_MCP_PLAN_STATE");

        const changed = await grantRequest(client, "post", BATCH, grant, { plan: { publicId: plan.id, op: 0 } }).json({
            update: [{ id: Number(phone.id), regular_price: 9_000_000 }],
        });
        changed.assertStatus(409);
        assert.equal(errorOf(changed).code, "E_MCP_PLAN_MISMATCH");

        const applied = await grantRequest(client, "post", BATCH, grant, { plan: { publicId: plan.id, op: 0 } }).json(body);
        applied.assertStatus(200);
        const stored = await admin().from("products").where("id", Number(phone.id)).first();
        assert.equal(Number(stored.regular_price), 1_100_000);

        const again = await grantRequest(client, "post", BATCH, grant, { plan: { publicId: plan.id, op: 0 } }).json(body);
        again.assertStatus(409);
        assert.equal(errorOf(again).code, "E_MCP_PLAN_OP_USED");

        const shown = await grantRequest(client, "get", `${PLANS}/${plan.id}`, grant);
        shown.assertStatus(200);
        shown.assertAgainstApiSpec();
        assert.isTrue(shown.body().data.operations[0].consumed);

        const completed = await grantRequest(client, "post", `${PLANS}/${plan.id}/complete`, grant);
        completed.assertStatus(200);
        completed.assertAgainstApiSpec();
        assert.equal(completed.body().data.status, "applied");
        assert.deepEqual(completed.body().data.result, {
            applied: 2,
            skipped: [{ id: 999_999, reason: "not_found" }],
            failed: [],
        });
        assert.isNotNull(completed.body().data.applied_at);
        const audit = await admin().from("admin_audit_log").where("action", "ai.plan_applied").first();
        assert.equal(audit.via, "mcp");

        const log = await requestLog(grant.id);
        const appliedRow = log.find((row) => row.route_name === "admin.products.batch" && row.status === 200);
        assert.equal(appliedRow?.plan_op, 0);
    });

    test("refusals: fields outside the change set, foreign routes, read-only, path mismatch and the open-plan cap", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@plans.test", role: "owner" });
        const grant = await createGrant(owner);
        const phone = await product();
        const id = Number(phone.id);

        const sku = await grantRequest(client, "post", PLANS, grant).json(bulkPlan([{ id, sku: "NEW" }]));
        sku.assertStatus(422);
        assert.deepInclude(errorOf(sku), { code: "E_MCP_FIELD_FORBIDDEN", field: "operations.0.body.update.0.sku" });

        const create = await grantRequest(client, "post", PLANS, grant).json(
            bulkPlan([{ id, status: "draft" }], { create: [{ translations: [{ locale: "fa", name: "x" }] }] }),
        );
        create.assertStatus(422);
        assert.equal(errorOf(create).field, "operations.0.body.create");

        const force = await grantRequest(client, "post", PLANS, grant).json(bulkPlan([], { delete: [{ id, force: true }] }));
        force.assertStatus(422);
        assert.equal(errorOf(force).field, "operations.0.body.delete.0.force");

        const tooMany = await grantRequest(client, "post", PLANS, grant).json(
            bulkPlan(Array.from({ length: 101 }, (_, i) => ({ id: i + 1, status: "draft" }))),
        );
        tooMany.assertStatus(422);
        assert.deepInclude(errorOf(tooMany), { field: "operations.0.body", reason: "too_many" });

        const foreign = await grantRequest(client, "post", PLANS, grant).json({
            kind: "products_bulk",
            tool: "products_bulk_preview",
            operations: [{ route: "admin.customers.store", method: "POST", path: "/api/v1/admin/customers", body: {} }],
        });
        foreign.assertStatus(403);
        assert.equal(errorOf(foreign).code, "E_MCP_ROUTE_FORBIDDEN");

        const mismatch = await grantRequest(client, "post", PLANS, grant).json({
            ...bulkPlan([{ id, status: "draft" }]),
            operations: [
                { route: "admin.products.batch", method: "POST", path: "/api/v1/admin/products/restore", body: { update: [] } },
            ],
        });
        mismatch.assertStatus(422);
        assert.deepInclude(errorOf(mismatch), { field: "operations.0.path", reason: "route_mismatch" });

        const reader = await createGrant(owner, { access: "read" });
        const readOnly = await grantRequest(client, "post", PLANS, reader).json(bulkPlan([{ id, status: "draft" }]));
        readOnly.assertStatus(403);
        assert.equal(errorOf(readOnly).code, "E_MCP_READ_ONLY");

        const table = MCP_ROUTE_POLICY as Record<string, McpRoutePolicy>;
        const batchPolicy = table["admin.products.batch"]!;
        delete table["admin.products.batch"];
        try {
            const offPolicy = await grantRequest(client, "post", PLANS, grant).json(bulkPlan([{ id, status: "draft" }]));
            offPolicy.assertStatus(403);
            assert.equal(errorOf(offPolicy).code, "E_MCP_ROUTE_FORBIDDEN", "a route off the policy cannot be planned");
        } finally {
            table["admin.products.batch"] = batchPolicy;
        }

        await admin()
            .table("mcp_plans")
            .insert(
                Array.from({ length: 20 }, (_, i) => ({
                    public_id: `mpl_cap${String(i).padStart(19, "0")}`,
                    tenant_id: TEST_TENANT_ID,
                    grant_id: grant.id,
                    account_id: grant.accountId,
                    user_id: grant.userId,
                    tool: "products_bulk_preview",
                    kind: "products_bulk",
                    tier: 2,
                    status: "previewed",
                    rendered: JSON.stringify({}),
                    expires_at: new Date(Date.now() + 600_000),
                })),
            );
        const capped = await grantRequest(client, "post", PLANS, grant).json(bulkPlan([{ id, status: "draft" }]));
        capped.assertStatus(409);
        assert.equal(errorOf(capped).code, "E_MCP_PLAN_LIMIT");
        await admin()
            .from("mcp_plans")
            .where("public_id", `mpl_cap${"0".padStart(19, "0")}`)
            .update({ expires_at: new Date(Date.now() - 1000) });
        (await grantRequest(client, "post", PLANS, grant).json(bulkPlan([{ id, status: "draft" }]))).assertStatus(201);
    });

    test("budgets choose the tier: over an approvable budget is tier 3, over a hard ceiling is refused", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@plans.test", role: "owner" });
        const adminMember = await createMember({ email: "admin@plans.test", role: "admin" });
        const staff = await createMember({ email: "staff@plans.test", role: "staff" });
        const grant = await createGrant(owner);
        const a = await product();
        const b = await product();
        await setBudgets({ owner: { bulk_items_max: 1 } });

        const over = await grantRequest(client, "post", PLANS, grant).json(
            bulkPlan([
                { id: Number(a.id), status: "draft" },
                { id: Number(b.id), status: "draft" },
            ]),
        );
        over.assertStatus(201);
        const plan = over.body().data;
        assert.equal(plan.tier, 3);
        assert.equal(plan.status, "awaiting_approval");
        assert.equal(plan.approval_reason, "over_budget");
        assert.match(plan.approval_url, new RegExp(`/ai/approvals/${plan.id}$`));
        assert.deepInclude(plan.rendered.budgets[0], { metric: "bulk_items_max", approvable: true, over: true });

        const bells = await admin().from("admin_notifications").where("type", "ai.approval_requested");
        assert.sameMembers(
            bells.map((row) => Number(row.user_id)),
            [Number(owner.id), Number(adminMember.id)],
            "owners and admins who may approve, never staff",
        );
        assert.notInclude(
            bells.map((row) => Number(row.user_id)),
            Number(staff.id),
        );
        assert.equal(bells[0].params.plan, plan.id);
        const audit = await admin().from("admin_audit_log").where("action", "ai.approval_requested").first();
        assert.equal(audit.payload.plan, plan.id);

        await admin()
            .table("ai_budget_usage")
            .insert({
                tenant_id: TEST_TENANT_ID,
                user_id: Number(owner.id),
                day: budgetDay(),
                metric: "bulk_items_per_day",
                entity_key: "",
                amount: 9_999,
            });
        const hard = await grantRequest(client, "post", PLANS, grant).json(
            bulkPlan([
                { id: Number(a.id), status: "draft" },
                { id: Number(b.id), status: "draft" },
            ]),
        );
        hard.assertStatus(409);
        assert.deepInclude(errorOf(hard), { code: "E_AI_BUDGET_EXCEEDED", metric: "bulk_items_per_day", approvable: false });
    });

    test("over_budget plans exist only while the single write is over an approvable budget", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@plans.test", role: "owner" });
        const grant = await createGrant(owner);
        const phone = await product(1_000_000);
        const operation = (price: number) => ({
            kind: "over_budget",
            tool: "product_update",
            operations: [
                {
                    route: "admin.products.patch",
                    method: "PATCH",
                    path: `/api/v1/admin/products/${phone.id}`,
                    body: { regular_price: price },
                },
            ],
        });

        const fits = await grantRequest(client, "post", PLANS, grant).json(operation(1_100_000));
        fits.assertStatus(409);
        assert.equal(errorOf(fits).code, "E_MCP_PLAN_NOT_NEEDED");

        const over = await grantRequest(client, "post", PLANS, grant).json(operation(2_000_000));
        over.assertStatus(201);
        assert.equal(over.body().data.tier, 3);
        assert.equal(over.body().data.approval_reason, "over_budget");
        assert.deepInclude(over.body().data.rendered.budgets[0], { metric: "price_drift_max_pct", approvable: true });

        const nameChange = await grantRequest(client, "post", PLANS, grant).json({
            ...operation(2_000_000),
            operations: [{ ...operation(0).operations[0], body: { translations: [{ locale: "fa", name: "x" }] } }],
        });
        nameChange.assertStatus(422);
        assert.equal(errorOf(nameChange).field, "operations.0.body.translations");
    });

    test("destructive and variations_bulk plans render their target from the database", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@plans.test", role: "owner" });
        const grant = await createGrant(owner);
        const [zone] = await admin()
            .table("shipping_zones")
            .insert({ tenant_id: TEST_TENANT_ID, name: ZONE_NAME })
            .returning("id");
        const zoneId = Number((zone as { id: number | string }).id);

        const destructive = await grantRequest(client, "post", PLANS, grant).json({
            kind: "destructive",
            tool: "destructive_preview",
            operations: [
                { route: "admin.shippingZones.destroy", method: "DELETE", path: `/api/v1/admin/shipping-zones/${zoneId}` },
            ],
        });
        destructive.assertStatus(201);
        destructive.assertAgainstApiSpec();
        const rendered = destructive.body().data.rendered;
        assert.deepInclude(rendered.items[0], { entity_kind: "shipping_zone", entity_id: zoneId, name: ZONE_NAME });
        assert.deepEqual(rendered.affected, { methods: 0 });

        const withBody = await grantRequest(client, "post", PLANS, grant).json({
            kind: "destructive",
            tool: "destructive_preview",
            operations: [
                {
                    route: "admin.shippingZones.destroy",
                    method: "DELETE",
                    path: `/api/v1/admin/shipping-zones/${zoneId}`,
                    body: { force: true },
                },
            ],
        });
        withBody.assertStatus(422);
        assert.equal(errorOf(withBody).reason, "no_body");

        await admin()
            .table("ai_policies")
            .insert({ tenant_id: TEST_TENANT_ID, staff_mode: "read_write" })
            .onConflict("tenant_id")
            .merge(["staff_mode"]);
        const staff = await createMember({ email: "staff@plans.test", role: "staff" });
        const staffGrant = await createGrant(staff);
        const role = await grantRequest(client, "post", PLANS, staffGrant).json({
            kind: "destructive",
            tool: "destructive_preview",
            operations: [
                { route: "admin.shippingZones.destroy", method: "DELETE", path: `/api/v1/admin/shipping-zones/${zoneId}` },
            ],
        });
        role.assertStatus(403);
        assert.equal(errorOf(role).code, "E_MCP_ROUTE_FORBIDDEN", "staff cannot plan a settings.manage route");

        const variable = await product(500_000, "variable");
        const [variation] = await admin()
            .table("product_variations")
            .insert({
                tenant_id: TEST_TENANT_ID,
                product_id: Number(variable.id),
                regular_price: 500_000,
                status: "active",
                attributes: JSON.stringify({}),
            })
            .returning("id");
        const variationId = Number((variation as { id: number | string }).id);
        const variations = await grantRequest(client, "post", PLANS, grant).json({
            kind: "variations_bulk",
            tool: "variations_upsert",
            operations: [
                {
                    route: "admin.variations.batch",
                    method: "POST",
                    path: `/api/v1/admin/products/${variable.id}/variations/batch`,
                    body: { update: [{ id: variationId, regular_price: 450_000 }] },
                },
            ],
        });
        variations.assertStatus(201);
        const item = variations.body().data.rendered.items[0];
        assert.deepInclude(item, { entity_kind: "variation", entity_id: variationId });
        assert.deepInclude(item.after, { regular_price: 450_000, effective_price: 450_000 });
        assert.equal(variations.body().data.rendered.rial_delta, -50_000);

        const deletes = await grantRequest(client, "post", PLANS, grant).json({
            kind: "variations_bulk",
            tool: "variations_upsert",
            operations: [
                {
                    route: "admin.variations.batch",
                    method: "POST",
                    path: `/api/v1/admin/products/${variable.id}/variations/batch`,
                    body: { delete: [variationId] },
                },
            ],
        });
        deletes.assertStatus(422);
        assert.equal(errorOf(deletes).field, "operations.0.body.delete");
    });

    test("an operation path may not carry a query string: ?force=1 would turn a rendered trash into a delete", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@plans.test", role: "owner" });
        const grant = await createGrant(owner);
        const phone = await product();
        await setBudgets({ owner: { trash_per_day: 0 } });
        const trash = (path: string) => ({
            kind: "over_budget",
            tool: "product_trash",
            operations: [{ route: "admin.products.destroy", method: "DELETE", path }],
        });

        for (const suffix of ["?force=1", "?x=1", "#force"]) {
            const res = await grantRequest(client, "post", PLANS, grant).json(
                trash(`/api/v1/admin/products/${phone.id}${suffix}`),
            );
            res.assertStatus(422);
            assert.deepInclude(errorOf(res), {
                code: "E_MCP_FIELD_FORBIDDEN",
                field: "operations.0.path",
                reason: "query_string",
            });
        }
        const plain = await grantRequest(client, "post", PLANS, grant).json(trash(`/api/v1/admin/products/${phone.id}`));
        plain.assertStatus(201);
        assert.equal(plain.body().data.approval_reason, "over_budget");
    });

    test("an approved over-budget plan lifts only the budgets it was approved for", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@plans.test", role: "owner" });
        const ownerBearer = await staffBearer(owner);
        const grant = await createGrant(owner);
        const a = await product(1_000_000);
        const b = await product(1_000_000);
        await setBudgets({ owner: { bulk_items_max: 1 } });
        const body = {
            update: [
                { id: Number(a.id), regular_price: 1_100_000 },
                { id: Number(b.id), regular_price: 1_100_000 },
            ],
        };
        const created = await grantRequest(client, "post", PLANS, grant).json(bulkPlan(body.update));
        created.assertStatus(201);
        const plan = created.body().data;
        assert.equal(plan.tier, 3);
        assert.deepEqual(
            plan.rendered.budgets.map((v: { metric: string }) => v.metric),
            ["bulk_items_max"],
            "the +10% prices fit the drift budget; only the plan size needs approval",
        );
        const reauth = await reauthFor(client, ownerBearer, `ai.approve:${plan.id}`);
        (
            await client
                .post(`/api/v1/admin/ai/approvals/${plan.id}/approve`)
                .bearerToken(ownerBearer)
                .json({ reauth_token: reauth })
        ).assertStatus(200);
        (await grantRequest(client, "post", `${PLANS}/${plan.id}/claim`, grant)).assertStatus(200);

        /** After approval the day's first AI-seen price of `a` is half: +10% on the old price is now +120%. */
        await admin()
            .table("ai_price_baselines")
            .insert({
                tenant_id: TEST_TENANT_ID,
                day: budgetDay(),
                entity_kind: "product",
                entity_id: Number(a.id),
                baseline_rial: 500_000,
            });
        const applied = await grantRequest(client, "post", BATCH, grant, { plan: { publicId: plan.id, op: 0 } }).json(body);
        applied.assertStatus(409);
        assert.deepInclude(errorOf(applied), { code: "E_AI_BUDGET_EXCEEDED", metric: "price_drift_max_pct", approvable: true });
        const stored = await admin().from("products").where("id", Number(a.id)).first();
        assert.equal(Number(stored.regular_price), 1_000_000, "a drift nobody approved never goes live");
    });

    test("complete waits for an operation in flight; an operation after complete is refused", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@plans.test", role: "owner" });
        const grant = await createGrant(owner);
        const phone = await product(1_000_000);
        const body = { update: [{ id: Number(phone.id), regular_price: 1_050_000 }] };
        const created = await grantRequest(client, "post", PLANS, grant).json(bulkPlan(body.update));
        const id = created.body().data.id as string;
        (await grantRequest(client, "post", `${PLANS}/${id}/claim`, grant)).assertStatus(200);

        /** Stands in for `complete`: holds the plan row `FOR UPDATE`, then settles it and commits. */
        const completing = await admin().transaction();
        let settled = false;
        let pending: Promise<Awaited<ReturnType<typeof grantRequest>>>;
        try {
            await completing.from("mcp_plans").where("public_id", id).forUpdate().first();
            pending = Promise.resolve(
                grantRequest(client, "post", BATCH, grant, { plan: { publicId: id, op: 0 } }).json(body),
            ).finally(() => {
                settled = true;
            });
            await new Promise((resolve) => setTimeout(resolve, 750));
            assert.isFalse(settled, "the operation waits for the plan row");
            await completing.from("mcp_plans").where("public_id", id).update({ status: "failed" });
            await completing.commit();
        } catch (error) {
            await completing.rollback();
            throw error;
        }
        const late = await pending;
        late.assertStatus(409);
        assert.equal(errorOf(late).code, "E_MCP_PLAN_STATE");
        const stored = await admin().from("products").where("id", Number(phone.id)).first();
        assert.equal(Number(stored.regular_price), 1_000_000, "nothing applies behind a settled plan");
        const operation = await admin()
            .from("mcp_plan_operations")
            .where("idx", 0)
            .whereIn("plan_id", admin().from("mcp_plans").where("public_id", id).select("id"))
            .first();
        assert.isNull(operation.consumed_at);
    });

    test("deadlines: expired plans read as expired, refuse a claim, and the sweep settles them", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@plans.test", role: "owner" });
        const grant = await createGrant(owner);
        const phone = await product();
        const created = await grantRequest(client, "post", PLANS, grant).json(
            bulkPlan([{ id: Number(phone.id), status: "draft" }]),
        );
        const id = created.body().data.id as string;

        const notApplying = await grantRequest(client, "post", `${PLANS}/${id}/complete`, grant);
        notApplying.assertStatus(409);
        assert.equal(errorOf(notApplying).code, "E_MCP_PLAN_STATE");

        await admin()
            .from("mcp_plans")
            .where("public_id", id)
            .update({ expires_at: new Date(Date.now() - 1000) });
        const late = await grantRequest(client, "post", `${PLANS}/${id}/claim`, grant);
        late.assertStatus(410);
        assert.equal(errorOf(late).code, "E_MCP_PLAN_EXPIRED");
        const read = await grantRequest(client, "get", `${PLANS}/${id}`, grant);
        read.assertStatus(200);
        read.assertAgainstApiSpec();
        assert.equal(read.body().data.status, "expired");

        const second = await grantRequest(client, "post", PLANS, grant).json(
            bulkPlan([{ id: Number(phone.id), status: "draft" }]),
        );
        const secondId = second.body().data.id as string;
        (await grantRequest(client, "post", `${PLANS}/${secondId}/claim`, grant)).assertStatus(200);
        await admin()
            .from("mcp_plans")
            .where("public_id", secondId)
            .update({ applying_expires_at: new Date(Date.now() - 1000) });
        const swept = await runAiSweep();
        assert.isAtLeast(swept.plansFailed, 1);
        assert.equal((await admin().from("mcp_plans").where("public_id", secondId).first()).status, "failed");

        const third = await grantRequest(client, "post", PLANS, grant).json(
            bulkPlan([{ id: Number(phone.id), status: "draft" }]),
        );
        const thirdId = third.body().data.id as string;
        (await grantRequest(client, "post", `${PLANS}/${thirdId}/claim`, grant)).assertStatus(200);
        const nothing = await grantRequest(client, "post", `${PLANS}/${thirdId}/complete`, grant);
        nothing.assertStatus(200);
        assert.equal(nothing.body().data.status, "failed", "an operation never applied did not apply");
        assert.deepEqual(nothing.body().data.result.failed, [{ idx: 0, error: "not_applied" }]);
    });

    test("customer export: tier 3, approved fields only, paged on the server and stopped at the cap", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@plans.test", role: "owner" });
        const ownerBearer = await staffBearer(owner);
        const grant = await createGrant(owner);
        const ids = await customers(5);

        const segment = await grantRequest(client, "post", PLANS, grant).json({
            kind: "customer_export",
            tool: "customers_export_preview",
            query: { segment_id: 3 },
            fields: ["name"],
        });
        segment.assertStatus(422);
        assert.deepInclude(errorOf(segment), { field: "query.segment_id", reason: "unsupported" });

        await setBudgets({ owner: { customer_export_max_rows: 4 } });
        const tooMany = await grantRequest(client, "post", PLANS, grant).json({
            kind: "customer_export",
            tool: "customers_export_preview",
            query: {},
            fields: ["name"],
        });
        tooMany.assertStatus(409);
        assert.deepInclude(errorOf(tooMany), {
            code: "E_AI_BUDGET_EXCEEDED",
            metric: "customer_export_max_rows",
            approvable: false,
        });
        await setBudgets({});

        const created = await grantRequest(client, "post", PLANS, grant).json({
            kind: "customer_export",
            tool: "customers_export_preview",
            query: { q: "مشتري" },
            fields: ["phone", "name", "phone"],
        });
        created.assertStatus(422);
        const plan = await grantRequest(client, "post", PLANS, grant).json({
            kind: "customer_export",
            tool: "customers_export_preview",
            query: { q: "مشتري", has_orders: false },
            fields: ["phone", "name"],
        });
        plan.assertStatus(201);
        plan.assertAgainstApiSpec();
        const data = plan.body().data;
        assert.equal(data.tier, 3);
        assert.equal(data.approval_reason, "customer_export");
        assert.deepEqual(data.export, { fields: ["name", "phone"], count: 5, served: 0 });
        assert.deepEqual(data.rendered.export.query, { has_orders: false, q: "مشتری" }, "the filter is stored folded");
        const early = await grantRequest(client, "post", `${PLANS}/${data.id}/claim`, grant);
        early.assertStatus(409);
        assert.equal(errorOf(early).code, "E_MCP_PLAN_STATE");

        const reauth = await reauthFor(client, ownerBearer, `ai.approve:${data.id}`);
        (
            await client
                .post(`/api/v1/admin/ai/approvals/${data.id}/approve`)
                .bearerToken(ownerBearer)
                .json({ reauth_token: reauth })
        ).assertStatus(200);
        (await grantRequest(client, "post", `${PLANS}/${data.id}/claim`, grant)).assertStatus(200);
        await setBudgets({ owner: { customer_export_max_rows: 3 } });

        const page = await grantRequest(client, "post", `${PLANS}/${data.id}/export/next`, grant);
        page.assertStatus(200);
        page.assertAgainstApiSpec();
        const out = page.body().data;
        assert.lengthOf(out.rows, 3, "the member's export cap stops the export");
        assert.deepEqual(Object.keys(out.rows[0]).sort(), ["id", "name", "phone"]);
        assert.deepEqual(
            out.rows.map((row: { id: number }) => row.id),
            ids.slice(0, 3),
        );
        assert.deepInclude(out, { served: 3, remaining: 0, done: true });

        const after = await grantRequest(client, "post", `${PLANS}/${data.id}/export/next`, grant);
        after.assertStatus(409);
        assert.deepInclude(errorOf(after), { code: "E_MCP_PLAN_STATE", done: true });

        await flushMcpWrites();
        const logged = await admin()
            .from("mcp_request_log")
            .where("route_name", "admin.mcp.plans.export_next")
            .where("status", 200);
        assert.lengthOf(logged, 1);
        assert.equal(logged[0].pii_rows, 3);
        assert.deepEqual(logged[0].pii_entity_ids.map(Number), ids.slice(0, 3));
        const daily = await admin()
            .from("ai_budget_usage")
            .where({ tenant_id: TEST_TENANT_ID, metric: "customer_rows_per_day" })
            .first();
        assert.isTrue(!daily || Number(daily.amount) === 0, "export pages are not charged to the daily row budget");

        const completed = await grantRequest(client, "post", `${PLANS}/${data.id}/complete`, grant);
        assert.equal(completed.body().data.status, "applied");
    });

    test("export pages keep the keyset across calls and only for the plan's own grant", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@plans.test", role: "owner" });
        const grant = await createGrant(owner);
        const other = await createGrant(owner);
        const ids = await customers(3);
        const id = await approvedExport(client, grant, await staffBearer(owner), ["email", "tags", "orders_count"]);

        const foreign = await grantRequest(client, "post", `${PLANS}/${id}/export/next`, other);
        foreign.assertStatus(404);

        const page = await grantRequest(client, "post", `${PLANS}/${id}/export/next`, grant);
        assert.deepEqual(page.body().data.rows[0], { id: ids[0], email: null, orders_count: 0, tags: [] });
        assert.deepInclude(page.body().data, { served: 3, done: true });
    });

    test("RLS: another shop's plan does not exist for this shop", async ({ client, assert }) => {
        await ensureOtherTenant();
        const owner = await createMember({ email: "owner@plans.test", role: "owner" });
        const grant = await createGrant(owner);
        const stranger = await createMember({ email: "other@plans.test", role: "owner", tenantId: OTHER_TENANT_ID });
        const otherGrant = await createGrant(stranger, { tenantId: OTHER_TENANT_ID });
        const publicId = "mpl_OTHERxxxxxxxxxxxxxxxxx";
        await admin()
            .table("mcp_plans")
            .insert({
                public_id: publicId,
                tenant_id: OTHER_TENANT_ID,
                grant_id: otherGrant.id,
                account_id: otherGrant.accountId,
                user_id: otherGrant.userId,
                tool: "customers_export_preview",
                kind: "customer_export",
                tier: 3,
                approval_reason: "customer_export",
                status: "awaiting_approval",
                rendered: JSON.stringify({}),
                expires_at: new Date(Date.now() + 600_000),
            });
        (await grantRequest(client, "get", `${PLANS}/${publicId}`, grant)).assertStatus(404);
        const dashboard = await client.get(`/api/v1/admin/ai/approvals/${publicId}`).bearerToken(await staffBearer(owner));
        dashboard.assertStatus(404);
        const list = await client.get("/api/v1/admin/ai/approvals").bearerToken(await staffBearer(owner));
        assert.lengthOf(list.body().data, 0);
        await admin().from("mcp_plans").where("public_id", publicId).delete();
        await admin().from("users").where("id", Number(stranger.id)).delete();
    });
});
