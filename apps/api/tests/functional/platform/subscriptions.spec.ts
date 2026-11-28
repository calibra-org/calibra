import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { addCycle, addDays, billingToday, toIsoDate } from "#services/platform/billing_dates";
import { backfillSubscriptions } from "#services/platform/subscription_backfill";
import { admin, createPricedPlan, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * Subscriptions (M3): creation on provisioning, plan / cycle changes now vs next period with the
 * `tenants.plan_id` invariant, cancel / reactivate / extend-trial rules, archive cancelling, the
 * billing-hub list, and the idempotent backfill.
 */
const today = () => billingToday("Asia/Tehran");

function sub(client: ApiClient, pat: string, tenantId: number, path = "", method: "get" | "patch" | "post" = "get") {
    const url = `/api/v1/platform/tenants/${tenantId}/subscription${path}`;
    return client[method](url).header("Authorization", `Bearer ${pat}`);
}

test.group("Platform subscriptions", (group) => {
    group.each.setup(() => resetPlatformFixtures());
    group.teardown(() => resetPlatformFixtures());

    test("subscription endpoints reject anonymous requests (401)", async ({ client }) => {
        (await client.get("/api/v1/platform/subscriptions")).assertStatus(401);
        (await client.get("/api/v1/platform/tenants/1/subscription")).assertStatus(401);
        (await client.patch("/api/v1/platform/tenants/1/subscription").json({})).assertStatus(401);
        (await client.post("/api/v1/platform/tenants/1/subscription/cancel").json({})).assertStatus(401);
    });

    test("provisioning creates a monthly active subscription billed to the owner", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const plan = await createPricedPlan();
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { plan_key: plan.key, send_invite: false });

        const res = await sub(client, pat, shop.id);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.status, "active");
        assert.equal(data.billing_cycle, "monthly");
        assert.equal(data.plan.id, plan.id);
        assert.equal(data.effective_price, 15_000_000);
        assert.equal(data.mrr_contribution, 15_000_000);
        assert.equal(data.billing_email, `${slug}@owner.test`);
        assert.isTrue(data.auto_invoice);
        assert.equal(data.current_period_start, today());
        assert.equal(data.current_period_end, addCycle(today(), "monthly"));
        assert.deepEqual(
            data.events.map((e: { kind: string }) => e.kind),
            ["created"],
        );
    });

    test("a trial provisions as trialing with the trial as the first period", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const plan = await createPricedPlan({ trial_days: 14 });
        const shop = await provisionShop(client, pat, uid(), {
            plan_key: plan.key,
            billing_cycle: "yearly",
            send_invite: false,
        });
        const data = (await sub(client, pat, shop.id)).body().data;
        assert.equal(data.status, "trialing");
        assert.equal(data.billing_cycle, "yearly");
        assert.equal(data.trial_ends_at, addDays(today(), 14));
        assert.equal(data.current_period_end, addDays(today(), 14));
        assert.equal(data.mrr_contribution, 0);
    });

    test("next_period schedules the change; now swaps plan + tenant plan together", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const cheap = await createPricedPlan({ monthly_price: 10_000_000 });
        const pricey = await createPricedPlan({ monthly_price: 30_000_000 });
        const shop = await provisionShop(client, pat, uid(), { plan_key: cheap.key, send_invite: false });

        const scheduled = await sub(client, pat, shop.id, "", "patch").json({ plan_id: pricey.id, billing_cycle: "yearly" });
        scheduled.assertStatus(200);
        scheduled.assertAgainstApiSpec();
        assert.equal(scheduled.body().data.plan.id, cheap.id);
        assert.equal(scheduled.body().data.pending_plan.id, pricey.id);
        assert.equal(scheduled.body().data.pending_billing_cycle, "yearly");
        assert.isNull(scheduled.body().hint);

        const now = await sub(client, pat, shop.id, "", "patch").json({ plan_id: pricey.id, effective: "now" });
        now.assertStatus(200);
        assert.equal(now.body().data.plan.id, pricey.id);
        assert.isNull(now.body().data.pending_plan);
        assert.equal(now.body().hint, "consider_manual_invoice");
        const tenant = await admin().from("tenants").where("id", shop.id).first();
        assert.equal(Number(tenant.plan_id), pricey.id);

        const kinds = now.body().data.events.map((e: { kind: string }) => e.kind);
        assert.includeMembers(kinds, ["plan_changed", "plan_change_scheduled", "created"]);
    });

    test("an unchanged PATCH writes no event and no audit row", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        (await sub(client, pat, shop.id, "", "patch").json({ auto_invoice: false })).assertStatus(200);
        const before = await admin().from("platform_audit_log").where("action", "subscription.update").count("* as n").first();
        const again = await sub(client, pat, shop.id, "", "patch").json({ auto_invoice: false });
        again.assertStatus(200);
        assert.isFalse(again.body().data.auto_invoice);
        const after = await admin().from("platform_audit_log").where("action", "subscription.update").count("* as n").first();
        assert.equal(Number(after?.n), Number(before?.n));
    });

    test("archived plans are rejected (422 E_PLAN_ARCHIVED)", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const plan = await createPricedPlan();
        await admin().from("plans").where("id", plan.id).update({ archived_at: new Date() });
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        const res = await sub(client, pat, shop.id, "", "patch").json({ plan_id: plan.id, effective: "now" });
        res.assertStatus(422);
        assert.equal(res.body().errors[0].code, "E_PLAN_ARCHIVED");
    });

    test("PATCH /tenants plan_key delegates to the subscription", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const plan = await createPricedPlan();
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        const res = await client
            .patch(`/api/v1/platform/tenants/${shop.id}`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ plan_key: plan.key });
        res.assertStatus(200);
        const row = await admin().from("subscriptions").where("tenant_id", shop.id).first();
        assert.equal(Number(row.plan_id), plan.id);
        const event = await admin().from("subscription_events").where("tenant_id", shop.id).where("kind", "plan_changed").first();
        assert.exists(event);
    });

    test("cancel at period end, cancel now, reactivate and their conflicts", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });

        const notCanceled = await sub(client, pat, shop.id, "/reactivate", "post").json({});
        notCanceled.assertStatus(409);
        assert.equal(notCanceled.body().errors[0].code, "E_NOT_CANCELED");

        const atEnd = await sub(client, pat, shop.id, "/cancel", "post").json({ at_period_end: true, reason: "Closing soon" });
        atEnd.assertStatus(200);
        atEnd.assertAgainstApiSpec();
        assert.isTrue(atEnd.body().data.cancel_at_period_end);
        assert.equal(atEnd.body().data.status, "active");
        assert.isNull(atEnd.body().data.next_invoice_on);

        const withdrawn = await sub(client, pat, shop.id, "/reactivate", "post").json({});
        withdrawn.assertStatus(200);
        assert.isFalse(withdrawn.body().data.cancel_at_period_end);

        const nowRes = await sub(client, pat, shop.id, "/cancel", "post").json({ at_period_end: false, reason: "Closed" });
        nowRes.assertStatus(200);
        assert.equal(nowRes.body().data.status, "canceled");
        assert.isString(nowRes.body().data.canceled_at);

        const twice = await sub(client, pat, shop.id, "/cancel", "post").json({ at_period_end: false, reason: "Closed" });
        twice.assertStatus(409);
        assert.equal(twice.body().errors[0].code, "E_ALREADY_CANCELED");

        const back = await sub(client, pat, shop.id, "/reactivate", "post").json({ billing_cycle: "yearly" });
        back.assertStatus(200);
        back.assertAgainstApiSpec();
        assert.equal(back.body().data.status, "active");
        assert.equal(back.body().data.billing_cycle, "yearly");
        assert.equal(back.body().data.current_period_start, today());
        assert.equal(back.body().data.current_period_end, addCycle(today(), "yearly"));
        assert.isNull(back.body().data.canceled_at);

        (await sub(client, pat, shop.id, "/cancel", "post").json({ at_period_end: false, reason: "x" })).assertStatus(422);
    });

    test("extend-trial: only while trialing, within (today, today + 90]", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const active = await provisionShop(client, pat, uid(), { send_invite: false });
        const notTrialing = await sub(client, pat, active.id, "/extend-trial", "post").json({ until: addDays(today(), 10) });
        notTrialing.assertStatus(409);
        assert.equal(notTrialing.body().errors[0].code, "E_NOT_TRIALING");

        const trial = await provisionShop(client, pat, uid(), { trial_days: 7, send_invite: false });
        const todayRes = await sub(client, pat, trial.id, "/extend-trial", "post").json({ until: today() });
        todayRes.assertStatus(422);
        assert.equal(todayRes.body().errors[0].code, "E_TRIAL_RANGE");
        (await sub(client, pat, trial.id, "/extend-trial", "post").json({ until: addDays(today(), 91) })).assertStatus(422);
        (await sub(client, pat, trial.id, "/extend-trial", "post").json({ until: "soon" })).assertStatus(422);

        const ok = await sub(client, pat, trial.id, "/extend-trial", "post").json({ until: addDays(today(), 90) });
        ok.assertStatus(200);
        ok.assertAgainstApiSpec();
        assert.equal(ok.body().data.trial_ends_at, addDays(today(), 90));
        assert.equal(ok.body().data.current_period_end, addDays(today(), 90));
        assert.equal(ok.body().data.events[0].kind, "trial_extended");
    });

    test("archiving a shop cancels its subscription and turns auto-invoicing off", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        (
            await client
                .post(`/api/v1/platform/tenants/${shop.id}/archive`)
                .header("Authorization", `Bearer ${pat}`)
                .json({ reason_code: "client_request", reason: "Closing", confirm_slug: slug })
        ).assertStatus(200);
        const data = (await sub(client, pat, shop.id)).body().data;
        assert.equal(data.status, "canceled");
        assert.isFalse(data.auto_invoice);
        assert.equal(data.events[0].kind, "canceled");
        assert.equal(data.events[0].note, "Closing");
    });

    test("list: tabs, search and the auto-invoice-off count", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const trial = await provisionShop(client, pat, slug, { trial_days: 3, send_invite: false });
        const other = await provisionShop(client, pat, uid(), { send_invite: false });
        await sub(client, pat, other.id, "", "patch").json({ auto_invoice: false });
        const auth = { Authorization: `Bearer ${pat}` };

        const all = await client.get("/api/v1/platform/subscriptions?q=cp-").headers(auth);
        all.assertStatus(200);
        all.assertAgainstApiSpec();
        assert.equal(all.body().meta.tab_counts.all, 2);
        assert.equal(all.body().meta.tab_counts.trialing, 1);
        assert.equal(all.body().meta.tab_counts.trial_ending, 1);
        assert.equal(all.body().meta.auto_invoice_off, 1);

        const ending = await client.get("/api/v1/platform/subscriptions?q=cp-&tab=trial_ending").headers(auth);
        assert.deepEqual(
            ending.body().data.map((row: { tenant: { id: number } }) => row.tenant.id),
            [trial.id],
        );
        const bySlug = await client.get(`/api/v1/platform/subscriptions?q=${slug}`).headers(auth);
        assert.lengthOf(bySlug.body().data, 1);
        assert.equal(bySlug.body().data[0].tenant.slug, slug);

        const filtered = await client.get("/api/v1/platform/subscriptions?q=cp-&filter[]=auto_invoice:eq:false").headers(auth);
        assert.lengthOf(filtered.body().data, 1);
        (await client.get("/api/v1/platform/subscriptions?tab=bogus").headers(auth)).assertStatus(422);
    });

    test("backfill is idempotent and creates reviewed-later rows", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        await admin().from("subscriptions").where("tenant_id", shop.id).delete();
        await admin().from("tenants").where("id", shop.id).update({ created_at: "2025-01-31T10:00:00Z" });

        const first = await backfillSubscriptions(admin());
        assert.isAtLeast(first, 1);
        const second = await backfillSubscriptions(admin());
        assert.equal(second, 0);

        const rows = await admin().from("subscriptions").where("tenant_id", shop.id);
        assert.lengthOf(rows, 1);
        const row = rows[0];
        assert.isFalse(row.auto_invoice);
        assert.equal(row.status, "active");
        assert.equal(row.billing_email, `${slug}@owner.test`);
        const start = toIsoDate(row.current_period_start)!;
        assert.equal(start.slice(8), "28");
        assert.isTrue(start <= today());
        assert.equal(toIsoDate(row.current_period_end), addCycle(start, "monthly"));
        const event = await admin().from("subscription_events").where("subscription_id", row.id).first();
        assert.equal(event.note, "backfill");
    });
});
