import { test } from "@japa/runner";

import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * Plan catalogue (M1): pricing fields, archive / unarchive / delete, the DB-tier confirmation, the
 * default-plan invariants, archived plans rejected by provisioning, and one audit row per mutation.
 */
async function createPlan(client: import("@japa/api-client").ApiClient, pat: string, extra: Record<string, unknown> = {}) {
    const res = await client
        .post("/api/v1/platform/plans")
        .header("Authorization", `Bearer ${pat}`)
        .json({ key: uid(), name: "Growth", monthly_price: 35_000_000, yearly_price: 350_000_000, ...extra });
    res.assertStatus(201);
    return res.body().data as Record<string, any>;
}

async function auditActions(entityId: number): Promise<string[]> {
    const rows = await admin().from("platform_audit_log").where("entity_id", entityId).orderBy("id", "asc");
    return rows.map((r) => r.action as string);
}

test.group("Platform plans", (group) => {
    group.each.setup(() => resetPlatformFixtures());

    test("index rejects an anonymous request (401)", async ({ client }) => {
        const res = await client.get("/api/v1/platform/plans");
        res.assertStatus(401);
    });

    test("index lists plans in sort order with prices and shop counts", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client.get("/api/v1/platform/plans").header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const plans = res.body().data as Array<Record<string, any>>;
        const orders = plans.map((p) => p.sort_order as number);
        assert.deepEqual(
            [...orders].sort((a, b) => a - b),
            orders,
        );
        const starter = plans.find((p) => p.key === "starter");
        assert.isAtLeast(starter!.tenant_count, 1);
        assert.properties(starter, ["monthly_price", "yearly_price", "yearly_discount_pct", "setup_fee", "trial_days"]);
    });

    test("create computes the implied yearly discount and audits", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const plan = await createPlan(client, pat, { setup_fee: 5_000_000, trial_days: 14, description: "For growing shops" });
        assert.equal(plan.yearly_discount_pct, 17);
        assert.equal(plan.trial_days, 14);
        assert.equal(plan.tenant_count, 0);
        assert.deepEqual(await auditActions(plan.id), ["plan.create"]);
    });

    test("create rejects malformed custom limit keys (422)", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client
            .post("/api/v1/platform/plans")
            .header("Authorization", `Bearer ${pat}`)
            .json({ key: uid(), name: "X", limits: { "Bad Key": 3 } });
        res.assertStatus(422);
        assert.equal(res.body().errors[0].code, "E_INVALID_LIMIT_KEY");
    });

    test("create preserves custom limit keys", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const plan = await createPlan(client, pat, { limits: { max_products: 10, max_coupons: 4 } });
        assert.deepEqual(plan.limits, { max_products: 10, max_coupons: 4 });
    });

    test("create rejects a duplicate key (409 E_PLAN_TAKEN)", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client
            .post("/api/v1/platform/plans")
            .header("Authorization", `Bearer ${pat}`)
            .json({ key: "starter", name: "Dup" });
        res.assertStatus(409);
        assert.equal(res.body().errors[0].code, "E_PLAN_TAKEN");
    });

    test("db tier change on a plan with shops needs confirmation", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const plan = await createPlan(client, pat);
        await provisionShop(client, pat, uid(), { plan_key: plan.key, send_invite: false });

        const blocked = await client
            .patch(`/api/v1/platform/plans/${plan.id}`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ db_tier: "dedicated" });
        blocked.assertStatus(409);
        assert.equal(blocked.body().errors[0].code, "E_DB_TIER_CONFIRM_REQUIRED");
        assert.equal(blocked.body().errors[0].tenant_count, 1);

        const ok = await client
            .patch(`/api/v1/platform/plans/${plan.id}`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ db_tier: "dedicated", confirm_db_tier_change: true });
        ok.assertStatus(200);
        ok.assertAgainstApiSpec();
        assert.equal(ok.body().data.db_tier, "dedicated");

        const tiers = await admin().from("tenants").where("plan_id", plan.id).select("db_tier");
        assert.isTrue(
            tiers.every((t) => t.db_tier === "shared"),
            "existing shops keep their tier",
        );
    });

    test("db tier change on an unused plan needs no confirmation", async ({ client }) => {
        const pat = await operatorToken(client);
        const plan = await createPlan(client, pat);
        const res = await client
            .patch(`/api/v1/platform/plans/${plan.id}`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ db_tier: "dedicated" });
        res.assertStatus(200);
    });

    test("update 404s for an unknown plan", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client
            .patch("/api/v1/platform/plans/99999999")
            .header("Authorization", `Bearer ${pat}`)
            .json({ name: "X" });
        res.assertStatus(404);
        assert.equal(res.body().errors[0].code, "E_PLAN_NOT_FOUND");
    });

    test("setting a default clears the previous one", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const plan = await createPlan(client, pat);
        const before = await admin().from("plans").where("is_default", true).first();
        const res = await client
            .patch(`/api/v1/platform/plans/${plan.id}`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ is_default: true });
        res.assertStatus(200);
        const defaults = await admin().from("plans").where("is_default", true);
        assert.lengthOf(defaults, 1);
        assert.equal(Number(defaults[0].id), plan.id);
        await admin().from("plans").where("id", before.id).update({ is_default: true });
        await admin().from("plans").where("id", plan.id).update({ is_default: false });
    });

    test("archive hides the plan, blocks default, and unarchive restores it", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const plan = await createPlan(client, pat);

        const archived = await client.post(`/api/v1/platform/plans/${plan.id}/archive`).header("Authorization", `Bearer ${pat}`);
        archived.assertStatus(200);
        archived.assertAgainstApiSpec();
        assert.isString(archived.body().data.archived_at);

        const list = await client.get("/api/v1/platform/plans").header("Authorization", `Bearer ${pat}`);
        assert.notInclude(
            list.body().data.map((p: { id: number }) => p.id),
            plan.id,
        );
        const all = await client.get("/api/v1/platform/plans?include_archived=1").header("Authorization", `Bearer ${pat}`);
        all.assertAgainstApiSpec();
        assert.include(
            all.body().data.map((p: { id: number }) => p.id),
            plan.id,
        );

        const asDefault = await client
            .patch(`/api/v1/platform/plans/${plan.id}`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ is_default: true });
        asDefault.assertStatus(422);
        assert.equal(asDefault.body().errors[0].code, "E_PLAN_ARCHIVED");

        const provision = await client
            .post("/api/v1/platform/tenants")
            .header("Authorization", `Bearer ${pat}`)
            .json({ slug: uid(), name: "X", plan_key: plan.key, currency_code: "IRR", owner_email: "x@y.test" });
        provision.assertStatus(422);
        assert.equal(provision.body().errors[0].code, "E_PLAN_ARCHIVED");

        const restored = await client
            .post(`/api/v1/platform/plans/${plan.id}/unarchive`)
            .header("Authorization", `Bearer ${pat}`);
        restored.assertStatus(200);
        restored.assertAgainstApiSpec();
        assert.isNull(restored.body().data.archived_at);
        assert.deepEqual(await auditActions(plan.id), ["plan.create", "plan.archive", "plan.unarchive"]);
    });

    test("the default plan can't be archived or deleted (409 E_PLAN_IS_DEFAULT)", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const def = await admin().from("plans").where("is_default", true).first();
        const archive = await client.post(`/api/v1/platform/plans/${def.id}/archive`).header("Authorization", `Bearer ${pat}`);
        archive.assertStatus(409);
        assert.equal(archive.body().errors[0].code, "E_PLAN_IS_DEFAULT");
        const del = await client.delete(`/api/v1/platform/plans/${def.id}`).header("Authorization", `Bearer ${pat}`);
        del.assertStatus(409);
        assert.equal(del.body().errors[0].code, "E_PLAN_IS_DEFAULT");
    });

    test("delete refuses a plan in use (409 E_PLAN_IN_USE) and removes an unused one", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const used = await createPlan(client, pat);
        await provisionShop(client, pat, uid(), { plan_key: used.key, send_invite: false });
        const blocked = await client.delete(`/api/v1/platform/plans/${used.id}`).header("Authorization", `Bearer ${pat}`);
        blocked.assertStatus(409);
        assert.equal(blocked.body().errors[0].code, "E_PLAN_IN_USE");
        assert.equal(blocked.body().errors[0].tenant_count, 1);

        const unused = await createPlan(client, pat);
        const ok = await client.delete(`/api/v1/platform/plans/${unused.id}`).header("Authorization", `Bearer ${pat}`);
        ok.assertStatus(200);
        ok.assertAgainstApiSpec();
        assert.isTrue(ok.body().data.deleted);
        assert.deepEqual(await auditActions(unused.id), ["plan.create", "plan.delete"]);
    });
});
