import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import User from "#models/user";
import { addDays, billingToday } from "#services/platform/billing_dates";
import { BillingRenewService } from "#services/platform/billing_renew_service";
import { liftTrialPauseAfterPayment, TrialService, trialReminderText } from "#services/platform/trial_service";
import {
    admin,
    createPricedPlan,
    freePlanKey,
    operatorToken,
    provisionShop,
    resetPlatformFixtures,
    uid,
} from "#tests/helpers/platform";
import { FakeSignupSms } from "#tests/helpers/signup";

/**
 * The self-serve trial's end (PLAN 8.6): reminders 3 days and 1 day out, the storefront pause on the
 * end date (even when the renew job would have converted the subscription), the lift on an
 * operator-recorded payment, and the pauses a payment must never lift.
 */
const OWNER_PHONE = "09121112233";

function platform(client: ApiClient, pat: string, method: "get" | "post", path: string) {
    return client[method](`/api/v1/platform/${path}`).header("Authorization", `Bearer ${pat}`);
}

/** A priced-plan shop on a 14-day trial, stamped as a self-serve signup. Returns it with its trial end. */
async function selfServeShop(client: ApiClient, pat: string, opts: { planKey?: string; selfServe?: boolean } = {}) {
    const planKey = opts.planKey ?? (await createPricedPlan()).key;
    const shop = await provisionShop(client, pat, uid(), {
        plan_key: planKey,
        trial_days: 14,
        send_invite: false,
        billing_phone: OWNER_PHONE,
    });
    if (opts.selfServe !== false) {
        await admin()
            .from("tenants")
            .where("id", shop.id)
            .update({
                attributes: admin().raw("attributes || ?::jsonb", [JSON.stringify({ signup: { source: "self_serve" } })]),
            });
    }
    const sub = await admin().from("subscriptions").where("tenant_id", shop.id).firstOrFail();
    const endsAt = addDays(billingToday("Asia/Tehran"), 14);
    return { shop, sub, endsAt };
}

async function tenantRow(id: number) {
    return admin().from("tenants").where("id", id).firstOrFail();
}

async function payInFull(client: ApiClient, pat: string, invoiceId: number, amount: number) {
    const res = await platform(client, pat, "post", `invoices/${invoiceId}/payments`).json({
        amount,
        method: "cash",
        reference: null,
        paid_on: billingToday("Asia/Tehran"),
    });
    res.assertStatus(201);
    return res;
}

test.group("Platform trial expiry", (group) => {
    group.each.setup(() => resetPlatformFixtures());
    group.teardown(() => resetPlatformFixtures());

    test("reminders go out 3 days and 1 day before the end, once each", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const { shop, endsAt } = await selfServeShop(client, pat);
        const sms = new FakeSignupSms();
        const service = new TrialService({ sms });

        const first = await service.run(addDays(endsAt, -3));
        assert.equal(first.reminded, 1);
        assert.lengthOf(sms.sent, 1);
        assert.equal(sms.sent[0].to, OWNER_PHONE);
        assert.equal(sms.sent[0].text, trialReminderText(shop.name, 3));
        assert.include(sms.sent[0].text, "۳ روز دیگر", "the day count reads in Persian digits");

        await service.run(addDays(endsAt, -3));
        await service.run(addDays(endsAt, -2));
        assert.lengthOf(sms.sent, 1, "a re-run and an off day send nothing");

        await service.run(addDays(endsAt, -1));
        assert.lengthOf(sms.sent, 2);
        assert.include(sms.sent[1].text, "فردا");
        assert.isFalse((await tenantRow(shop.id)).maintenance_mode, "reminders never pause");
    });

    test("expiry pauses the storefront even when the renew job would have converted the trial", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const { shop, sub, endsAt } = await selfServeShop(client, pat);
        const key = `sub:${sub.id}:${endsAt}`;
        assert.isNull(await admin().from("invoices").where("idempotency_key", key).first(), "no post-trial invoice yet");

        const summary = await new TrialService({ sms: new FakeSignupSms() }).run(endsAt);
        assert.equal(summary.paused, 1);

        const tenant = await tenantRow(shop.id);
        assert.isTrue(tenant.maintenance_mode);
        assert.equal(tenant.attributes.pause.reason, "trial_expired");
        const invoice = await admin().from("invoices").where("idempotency_key", key).firstOrFail();
        assert.equal(invoice.status, "open");

        const event = await admin()
            .from("tenant_lifecycle_events")
            .where("tenant_id", shop.id)
            .orderBy("id", "desc")
            .firstOrFail();
        assert.equal(event.kind, "maintenance_on");
        assert.isNull(event.actor_platform_user_id);
        assert.equal(event.metadata.reason, "trial_expired");
        const audit = await admin()
            .from("platform_audit_log")
            .where("tenant_id", shop.id)
            .where("action", "tenant.maintenance_on")
            .firstOrFail();
        assert.isNull(audit.actor_platform_user_id);

        await new BillingRenewService().run(endsAt);
        const after = await admin().from("subscriptions").where("id", sub.id).firstOrFail();
        assert.equal(after.status, "trialing", "the unpaid post-trial invoice keeps the renew job from converting");
        assert.isTrue((await tenantRow(shop.id)).maintenance_mode);

        const store = await client.get("/api/v1/storefront/tenant").header("X-Raayti-Tenant", shop.slug);
        store.assertStatus(503);
        assert.equal(store.body().errors[0].reason, "maintenance");
        assert.equal(store.body().errors[0].name, shop.name);
        assert.property(store.body().errors[0], "logo_url");

        /** Staff sign in through their account (P2-auth); until then the owner membership's token is minted directly. */
        const owner = (await User.query({ client: admin() })
            .where("tenant_id", shop.id)
            .where("role", "owner")
            .firstOrFail()) as User;
        const bearer = (await User.accessTokens.create(owner)).value!.release();
        const me = await client
            .get("/api/v1/auth/me")
            .header("X-Raayti-Tenant", shop.slug)
            .header("Authorization", `Bearer ${bearer}`);
        me.assertStatus(200);

        const mine = await client
            .get("/api/v1/admin/subscription")
            .header("X-Raayti-Tenant", shop.slug)
            .header("Authorization", `Bearer ${bearer}`);
        mine.assertStatus(200);
        mine.assertAgainstApiSpec();
        assert.equal(mine.body().data.paused_reason, "trial_expired");
        assert.equal(mine.body().data.trial_ends_at, endsAt);
        assert.lengthOf(mine.body().data.open_invoices, 1);
        assert.equal(mine.body().data.open_invoices[0].id, Number(invoice.id));

        const again = await new TrialService({ sms: new FakeSignupSms() }).run(addDays(endsAt, 1));
        assert.equal(again.paused, 0, "an already paused shop is not paused twice");
    });

    test("an operator-recorded payment lifts the trial pause", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const { shop, sub, endsAt } = await selfServeShop(client, pat);
        await new TrialService({ sms: new FakeSignupSms() }).run(endsAt);
        const invoice = await admin().from("invoices").where("idempotency_key", `sub:${sub.id}:${endsAt}`).firstOrFail();

        await payInFull(client, pat, Number(invoice.id), Number(invoice.amount_due));

        const tenant = await tenantRow(shop.id);
        assert.isFalse(tenant.maintenance_mode);
        assert.notProperty(tenant.attributes, "pause");
        const event = await admin()
            .from("tenant_lifecycle_events")
            .where("tenant_id", shop.id)
            .orderBy("id", "desc")
            .firstOrFail();
        assert.equal(event.kind, "maintenance_off");
        assert.isNull(event.actor_platform_user_id);
        (await client.get("/api/v1/storefront/tenant").header("X-Raayti-Tenant", shop.slug)).assertStatus(200);

        const later = await new TrialService({ sms: new FakeSignupSms() }).run(addDays(endsAt, 2));
        assert.equal(later.paused, 0, "a paid trial is never paused again");
    });

    test("paying an unrelated invoice leaves an unpaid trial closed", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const { shop, sub, endsAt } = await selfServeShop(client, pat);
        await new TrialService({ sms: new FakeSignupSms() }).run(endsAt);
        const trialInvoice = await admin().from("invoices").where("idempotency_key", `sub:${sub.id}:${endsAt}`).firstOrFail();

        const created = await platform(client, pat, "post", "invoices").json({
            tenant_id: shop.id,
            kind: "manual",
            lines: [{ kind: "custom", description: "Service", quantity: 1, unit_amount: 1_000_000 }],
            issue: true,
        });
        created.assertStatus(201);
        const other = created.body().data as { id: number; amount_due: number };
        await payInFull(client, pat, other.id, other.amount_due);

        const paused = await tenantRow(shop.id);
        assert.isTrue(paused.maintenance_mode, "the post-trial invoice is still open");
        assert.equal(paused.attributes.pause.reason, "trial_expired");

        await payInFull(client, pat, Number(trialInvoice.id), Number(trialInvoice.amount_due));
        assert.isFalse((await tenantRow(shop.id)).maintenance_mode, "paying the post-trial invoice lifts the pause");
    });

    test("a payment never lifts a review-mode pause or an operator's maintenance", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const review = await selfServeShop(client, pat);
        await admin()
            .from("tenants")
            .where("id", review.shop.id)
            .update({
                maintenance_mode: true,
                attributes: admin().raw("attributes || ?::jsonb", [
                    JSON.stringify({ pause: { reason: "signup_review", at: new Date().toISOString() } }),
                ]),
            });

        const operator = await selfServeShop(client, pat);
        (await platform(client, pat, "post", `tenants/${operator.shop.id}/maintenance`).json({ enabled: true })).assertStatus(
            200,
        );

        const summary = await new TrialService({ sms: new FakeSignupSms() }).run(review.endsAt);
        assert.equal(summary.paused, 0, "a shop already in maintenance is left alone");
        assert.equal((await tenantRow(review.shop.id)).attributes.pause.reason, "signup_review");
        assert.notProperty((await tenantRow(operator.shop.id)).attributes, "pause");

        for (const { shop } of [review, operator]) {
            const created = await platform(client, pat, "post", "invoices").json({
                tenant_id: shop.id,
                kind: "manual",
                lines: [{ kind: "custom", description: "Service", quantity: 1, unit_amount: 1_000_000 }],
                issue: true,
            });
            created.assertStatus(201);
            const inv = created.body().data as { id: number; amount_due: number };
            await payInFull(client, pat, inv.id, inv.amount_due);
            assert.isTrue((await tenantRow(shop.id)).maintenance_mode, "still closed after the payment");
        }
        assert.isFalse(await liftTrialPauseAfterPayment(review.shop.id));
    });

    test("console shops and free plans are never paused", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const consoleShop = await selfServeShop(client, pat, { selfServe: false });
        const free = await selfServeShop(client, pat, { planKey: await freePlanKey() });

        const summary = await new TrialService({ sms: new FakeSignupSms() }).run(consoleShop.endsAt);
        assert.equal(summary.paused, 0);
        assert.isFalse((await tenantRow(consoleShop.shop.id)).maintenance_mode);
        assert.isFalse((await tenantRow(free.shop.id)).maintenance_mode);
    });

    test("an operator turning maintenance off by hand clears the pause and is not overruled the next night", async ({
        client,
        assert,
    }) => {
        const pat = await operatorToken(client);
        const { shop, endsAt } = await selfServeShop(client, pat);
        await new TrialService({ sms: new FakeSignupSms() }).run(endsAt);
        (await platform(client, pat, "post", `tenants/${shop.id}/maintenance`).json({ enabled: false })).assertStatus(200);
        assert.notProperty((await tenantRow(shop.id)).attributes, "pause");

        await new TrialService({ sms: new FakeSignupSms() }).run(addDays(endsAt, 1));
        assert.isFalse((await tenantRow(shop.id)).maintenance_mode);
    });
});
