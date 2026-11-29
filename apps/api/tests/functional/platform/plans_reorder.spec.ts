import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { admin, operatorToken, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * `POST /api/v1/platform/plans/reorder` — drag-and-drop catalogue order. Ids are every active plan
 * in the new order; `sort_order` becomes contiguous, archived plans are outside the set, and an
 * unchanged order writes nothing and leaves no `plan.reorder` audit row.
 */
async function activeIds(client: ApiClient, pat: string): Promise<number[]> {
    const res = await client.get("/api/v1/platform/plans").header("Authorization", `Bearer ${pat}`);
    res.assertStatus(200);
    return (res.body().data as Array<{ id: number }>).map((p) => p.id);
}

async function createPlan(client: ApiClient, pat: string): Promise<number> {
    const res = await client
        .post("/api/v1/platform/plans")
        .header("Authorization", `Bearer ${pat}`)
        .json({ key: uid(), name: "Extra" });
    res.assertStatus(201);
    return res.body().data.id as number;
}

async function reorderAudits(): Promise<number> {
    const rows = await admin().from("platform_audit_log").where("action", "plan.reorder");
    return rows.length;
}

test.group("Platform plans reorder", (group) => {
    group.each.setup(async () => {
        await resetPlatformFixtures();
        await admin().from("platform_audit_log").where("action", "plan.reorder").delete();
    });

    test("rejects an anonymous request (401)", async ({ client }) => {
        const res = await client.post("/api/v1/platform/plans/reorder").json({ ids: [1] });
        res.assertStatus(401);
    });

    test("writes contiguous sort_order in the submitted order and audits once", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        await createPlan(client, pat);
        const next = (await activeIds(client, pat)).reverse();

        const res = await client
            .post("/api/v1/platform/plans/reorder")
            .header("Authorization", `Bearer ${pat}`)
            .json({ ids: next });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(
            (res.body().data as Array<{ id: number }>).map((p) => p.id),
            next,
        );
        const rows = await admin().from("plans").whereIn("id", next);
        for (const row of rows) assert.equal(row.sort_order, next.indexOf(Number(row.id)));
        assert.equal(await reorderAudits(), 1);
    });

    test("an unchanged order is a no-op: no write, no audit row", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const current = await activeIds(client, pat);
        const before = await admin().from("plans").whereIn("id", current).orderBy("id");

        const res = await client
            .post("/api/v1/platform/plans/reorder")
            .header("Authorization", `Bearer ${pat}`)
            .json({ ids: current });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(await reorderAudits(), 0);
        const after = await admin().from("plans").whereIn("id", current).orderBy("id");
        assert.deepEqual(
            after.map((r) => String(r.updated_at)),
            before.map((r) => String(r.updated_at)),
        );
    });

    test("rejects a partial list, an unknown id and an archived plan (422 E_PLAN_REORDER_MISMATCH)", async ({
        client,
        assert,
    }) => {
        const pat = await operatorToken(client);
        await createPlan(client, pat);
        const archivedId = await createPlan(client, pat);
        (await client.post(`/api/v1/platform/plans/${archivedId}/archive`).header("Authorization", `Bearer ${pat}`)).assertStatus(
            200,
        );
        const current = await activeIds(client, pat);

        for (const ids of [current.slice(1), [...current, 999_999], [...current, archivedId]]) {
            const res = await client
                .post("/api/v1/platform/plans/reorder")
                .header("Authorization", `Bearer ${pat}`)
                .json({ ids });
            res.assertStatus(422);
            assert.equal(res.body().errors[0].code, "E_PLAN_REORDER_MISMATCH");
        }
        assert.equal(await reorderAudits(), 0);
    });

    test("a plan created without sort_order lands at the end of the catalogue", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const id = await createPlan(client, pat);
        const ids = await activeIds(client, pat);
        assert.equal(ids[ids.length - 1], id);
    });
});
