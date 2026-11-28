import mail from "@adonisjs/mail/services/main";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { InvoiceIssuedMail, InvoiceReminderMail } from "#mails/billing_mails";
import { toIsoDate } from "#services/platform/billing_dates";
import { BillingDunningService } from "#services/platform/billing_dunning_service";
import { BillingNotifier } from "#services/platform/billing_notifier";
import { BillingRenewService } from "#services/platform/billing_renew_service";
import {
    admin,
    createPricedPlan,
    freePlanKey,
    operatorToken,
    provisionShop,
    resetPlatformFixtures,
    uid,
} from "#tests/helpers/platform";

/**
 * Billing automation (M5): renewal period roll (month-end clamp, yearly, pending plan, cancel at
 * period end, trial conversion, free plan, suspended shops paused), dunning flag / clear, the
 * reminder cadence firing once per offset, skip reasons, the manual reminder, and the overview
 * billing block + attention lists.
 */
function api(client: ApiClient, pat: string, method: "get" | "post" | "patch", path: string) {
    return client[method](`/api/v1/platform/${path}`).header("Authorization", `Bearer ${pat}`);
}

/** A priced shop with its provisioning invoices removed and its subscription pinned to `period`. */
async function pinnedShop(
    client: ApiClient,
    pat: string,
    period: { start: string; end: string; cycle?: "monthly" | "yearly" },
    planOverrides: Parameters<typeof createPricedPlan>[0] = {},
) {
    const plan = await createPricedPlan(planOverrides);
    const shop = await provisionShop(client, pat, uid(), { plan_key: plan.key, setup_fee: 0, send_invite: false });
    await admin().from("invoices").where("tenant_id", shop.id).delete();
    await admin()
        .from("subscriptions")
        .where("tenant_id", shop.id)
        .update({
            current_period_start: period.start,
            current_period_end: period.end,
            billing_cycle: period.cycle ?? "monthly",
            status: "active",
        });
    await admin().from("tenants").where("id", shop.id).update({ billing_balance_due: 0, billing_overdue_since: null });
    return { shop, plan };
}

const silent = () => new BillingNotifier({ mailEnabled: false });

async function sub(tenantId: number) {
    return admin().from("subscriptions").where("tenant_id", tenantId).first();
}

test.group("Platform billing automation", (group) => {
    group.each.setup(() => resetPlatformFixtures());
    group.teardown(() => resetPlatformFixtures());
    group.each.teardown(() => mail.restore());

    test("renewal rolls Jan 31 → Feb 28 and issues the next invoice once, inside the lead window", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const { shop } = await pinnedShop(client, pat, { start: "2026-12-31", end: "2027-01-31" });
        const renew = new BillingRenewService({ notifier: silent() });

        const first = await renew.run("2027-01-31");
        assert.isAtLeast(first.renewed, 1);
        let row = await sub(shop.id);
        assert.equal(toIsoDate(row.current_period_start), "2027-01-31");
        assert.equal(toIsoDate(row.current_period_end), "2027-02-28");
        assert.lengthOf(await admin().from("invoices").where("tenant_id", shop.id), 0);

        await renew.run("2027-02-21");
        const invoices = await admin().from("invoices").where("tenant_id", shop.id);
        assert.lengthOf(invoices, 1);
        assert.equal(invoices[0].status, "open");
        assert.equal(toIsoDate(invoices[0].period_start), "2027-02-28");
        assert.equal(toIsoDate(invoices[0].period_end), "2027-03-28");
        assert.equal(toIsoDate(invoices[0].due_at), "2027-02-28");
        assert.equal(Number(invoices[0].total), 15_000_000);

        await renew.run("2027-02-21");
        await renew.run("2027-02-25");
        assert.lengthOf(await admin().from("invoices").where("tenant_id", shop.id), 1);
        row = await sub(shop.id);
        assert.equal(toIsoDate(row.current_period_end), "2027-02-28");
        const renewed = await admin().from("subscription_events").where("tenant_id", shop.id).where("kind", "period_renewed");
        assert.lengthOf(renewed, 1);
    });

    test("yearly renewal bills the yearly price for a one-year period", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const { shop } = await pinnedShop(client, pat, { start: "2027-03-01", end: "2028-03-01", cycle: "yearly" });
        await new BillingRenewService({ notifier: silent() }).run("2028-02-23");
        const invoice = await admin().from("invoices").where("tenant_id", shop.id).first();
        assert.equal(Number(invoice.total), 150_000_000);
        assert.equal(toIsoDate(invoice.period_end), "2029-03-01");
    });

    test("a scheduled plan change applies at the roll and keeps tenants.plan_id in sync", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const { shop } = await pinnedShop(client, pat, { start: "2027-01-10", end: "2027-02-10" });
        const bigger = await createPricedPlan({ monthly_price: 40_000_000 });
        await admin().from("subscriptions").where("tenant_id", shop.id).update({ pending_plan_id: bigger.id });

        await new BillingRenewService({ notifier: silent() }).run("2027-02-10");
        const row = await sub(shop.id);
        assert.equal(Number(row.plan_id), bigger.id);
        assert.isNull(row.pending_plan_id);
        const tenant = await admin().from("tenants").where("id", shop.id).first();
        assert.equal(Number(tenant.plan_id), bigger.id);
        const event = await admin().from("subscription_events").where("tenant_id", shop.id).where("kind", "plan_changed").first();
        assert.equal(event.note, "scheduled");
    });

    test("cancel at period end cancels at the roll; suspended shops and free plans are skipped", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const renew = new BillingRenewService({ notifier: silent() });

        const canceling = (await pinnedShop(client, pat, { start: "2027-01-01", end: "2027-02-01" })).shop;
        await admin().from("subscriptions").where("tenant_id", canceling.id).update({ cancel_at_period_end: true });
        const suspended = (await pinnedShop(client, pat, { start: "2027-01-01", end: "2027-02-01" })).shop;
        (
            await api(client, pat, "post", `tenants/${suspended.id}/suspend`).json({
                reason_code: "non_payment",
                reason: "Unpaid",
            })
        ).assertStatus(200);
        const free = (
            await pinnedShop(client, pat, { start: "2027-01-01", end: "2027-02-01" }, { monthly_price: 0, yearly_price: 0 })
        ).shop;

        await renew.run("2027-02-01");
        assert.equal((await sub(canceling.id)).status, "canceled");
        assert.equal(toIsoDate((await sub(suspended.id)).current_period_end), "2027-02-01");
        assert.equal(toIsoDate((await sub(free.id)).current_period_end), "2027-03-01");
        assert.lengthOf(await admin().from("invoices").whereIn("tenant_id", [canceling.id, suspended.id, free.id]), 0);
    });

    test("restoring a shop whose period ran out while suspended restarts billing from the restore date", async ({
        client,
        assert,
    }) => {
        const pat = await operatorToken(client);
        const { shop } = await pinnedShop(client, pat, { start: "2025-01-01", end: "2025-02-01" });
        (
            await api(client, pat, "post", `tenants/${shop.id}/suspend`).json({ reason_code: "non_payment", reason: "Unpaid" })
        ).assertStatus(200);
        (await api(client, pat, "post", `tenants/${shop.id}/restore`).json({ reason: "Paid up" })).assertStatus(200);
        const row = await sub(shop.id);
        const today = toIsoDate(row.current_period_start)!;
        assert.isTrue(today > "2025-02-01");
        const invoices = await admin().from("invoices").where("tenant_id", shop.id);
        assert.lengthOf(invoices, 1);
        assert.equal(toIsoDate(invoices[0].period_start), today);
        const event = await admin()
            .from("subscription_events")
            .where("tenant_id", shop.id)
            .where("note", "resumed_after_suspension")
            .first();
        assert.exists(event);
    });

    test("a trial converts to active once its first invoice is paid", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const { shop } = await pinnedShop(client, pat, { start: "2027-05-01", end: "2027-05-15" });
        await admin()
            .from("subscriptions")
            .where("tenant_id", shop.id)
            .update({ status: "trialing", trial_ends_at: "2027-05-15" });
        const renew = new BillingRenewService({ notifier: silent() });

        await renew.run("2027-05-08");
        const invoice = await admin().from("invoices").where("tenant_id", shop.id).first();
        assert.equal(toIsoDate(invoice.period_start), "2027-05-15");
        await admin().from("invoices").where("id", invoice.id).update({ status: "paid", amount_paid: invoice.total });

        await renew.run("2027-05-15");
        const row = await sub(shop.id);
        assert.equal(row.status, "active");
        const converted = await admin().from("subscription_events").where("tenant_id", shop.id).where("kind", "trial_converted");
        assert.lengthOf(converted, 1);
    });

    test("dunning flags a shop past the threshold, never suspends, and a payment clears the flag", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
        const inv = (
            await api(client, pat, "post", "invoices").json({
                tenant_id: shop.id,
                kind: "manual",
                lines: [{ kind: "custom", description: "Service", quantity: 1, unit_amount: 5_000_000 }],
                issue: true,
                due_at: "2027-01-01",
            })
        ).body().data;
        const dunning = new BillingDunningService({ notifier: silent() });

        const early = await dunning.run("2027-01-14");
        assert.equal(early.flagged, 0);
        const result = await dunning.run("2027-01-15");
        assert.equal(result.flagged, 1);
        let tenant = await admin().from("tenants").where("id", shop.id).first();
        assert.isNotNull(tenant.billing_flagged_at);
        assert.equal(tenant.status, "active");
        const flagEvent = await admin()
            .from("tenant_lifecycle_events")
            .where("tenant_id", shop.id)
            .where("kind", "flagged_for_suspension")
            .first();
        assert.equal(flagEvent.metadata.days_overdue, 14);
        assert.isNull(flagEvent.actor_platform_user_id);
        const again = await dunning.run("2027-01-16");
        assert.equal(again.flagged, 0);

        (
            await api(client, pat, "post", `invoices/${inv.id}/payments`).json({
                amount: 5_000_000,
                method: "cash",
                paid_on: toIsoDate(new Date()),
            })
        ).assertStatus(201);
        tenant = await admin().from("tenants").where("id", shop.id).first();
        assert.isNull(tenant.billing_flagged_at);
        const cleared = await admin().from("tenant_lifecycle_events").where("tenant_id", shop.id).where("kind", "flag_cleared");
        assert.lengthOf(cleared, 1);
    });

    test("reminder offsets fire once each across repeated runs and are recorded", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
        const inv = (
            await api(client, pat, "post", "invoices").json({
                tenant_id: shop.id,
                kind: "manual",
                lines: [{ kind: "custom", description: "Service", quantity: 1, unit_amount: 5_000_000 }],
                issue: true,
                due_at: "2027-03-10",
            })
        ).body().data;
        const { mails } = mail.fake();
        const dunning = new BillingDunningService({ notifier: new BillingNotifier({ mailEnabled: true }) });

        const before = await dunning.run("2027-03-07");
        assert.equal(before.reminders.queued, 1);
        const repeat = await dunning.run("2027-03-07");
        assert.equal(repeat.reminders.queued, 0);
        await dunning.run("2027-03-08");
        await dunning.run("2027-03-10");
        await dunning.run("2027-03-17");
        mails.assertQueuedCount(InvoiceReminderMail, 3);

        const reminders = await admin().from("invoice_reminders").where("invoice_id", inv.id).orderBy("offset_days", "asc");
        assert.deepEqual(
            reminders.map((r) => r.offset_days),
            [-3, 0, 7],
        );
        assert.isTrue(reminders.every((r) => r.status === "queued"));
    });

    test("skip reasons: mail disabled, reminders disabled, no recipient", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const mk = async () => {
            const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
            const inv = (
                await api(client, pat, "post", "invoices").json({
                    tenant_id: shop.id,
                    kind: "manual",
                    lines: [{ kind: "custom", description: "Service", quantity: 1, unit_amount: 1_000 }],
                    issue: true,
                    due_at: "2027-04-01",
                })
            ).body().data;
            return { shop, inv };
        };
        const a = await mk();
        await new BillingNotifier({ mailEnabled: false }).autoRemind(a.inv.id, 0);
        const b = await mk();
        await api(client, pat, "patch", "billing/settings").json({ reminders_enabled: false });
        await new BillingNotifier({ mailEnabled: true }).autoRemind(b.inv.id, 0);
        await api(client, pat, "patch", "billing/settings").json({ reminders_enabled: true });
        const c = await mk();
        await admin().from("subscriptions").where("tenant_id", c.shop.id).update({ billing_email: null });
        mail.fake();
        await new BillingNotifier({ mailEnabled: true }).autoRemind(c.inv.id, 0);

        const reason = async (id: number) =>
            (await admin().from("invoice_reminders").where("invoice_id", id).first()).skip_reason;
        assert.equal(await reason(a.inv.id), "mail_disabled");
        assert.equal(await reason(b.inv.id), "reminders_disabled");
        assert.equal(await reason(c.inv.id), "no_recipient");
    });

    test("manual reminder: logged, rate-limited per hour, and needs a recipient", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        (await client.post("/api/v1/platform/invoices/1/send-reminder")).assertStatus(401);
        const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
        const inv = (
            await api(client, pat, "post", "invoices").json({
                tenant_id: shop.id,
                kind: "manual",
                lines: [{ kind: "custom", description: "Service", quantity: 1, unit_amount: 1_000 }],
                issue: true,
            })
        ).body().data;
        const first = await api(client, pat, "post", `invoices/${inv.id}/send-reminder`).json({});
        first.assertStatus(200);
        first.assertAgainstApiSpec();
        assert.equal(first.body().data.reminders[0].skip_reason, "mail_disabled");
        const second = await api(client, pat, "post", `invoices/${inv.id}/send-reminder`).json({});
        second.assertStatus(409);
        assert.equal(second.body().errors[0].code, "E_REMINDER_RATE_LIMITED");

        await admin().from("subscriptions").where("tenant_id", shop.id).update({ billing_email: null });
        await admin().from("invoice_reminders").where("invoice_id", inv.id).delete();
        const none = await api(client, pat, "post", `invoices/${inv.id}/send-reminder`).json({});
        none.assertStatus(422);
        assert.equal(none.body().errors[0].code, "E_NO_RECIPIENT");
    });

    test("renewal mails the issued invoice when mail is on", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const { shop } = await pinnedShop(client, pat, { start: "2027-06-01", end: "2027-07-01" });
        const { mails } = mail.fake();
        const summary = await new BillingRenewService({ notifier: new BillingNotifier({ mailEnabled: true }) }).run("2027-06-25");
        assert.equal(summary.issued, 1);
        mails.assertQueued(InvoiceIssuedMail);
        assert.lengthOf(await admin().from("invoices").where("tenant_id", shop.id), 1);
    });

    test("overview carries the billing block and attention lists the flagged and overdue shops", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        (await client.get("/api/v1/platform/overview/attention")).assertStatus(401);
        const plan = await createPricedPlan({ monthly_price: 12_000_000 });
        const shop = await provisionShop(client, pat, uid(), { plan_key: plan.key, setup_fee: 0, send_invite: false });
        await admin().from("invoices").where("tenant_id", shop.id).update({ due_at: "2020-01-01" });
        await new BillingDunningService({ notifier: silent() }).run();

        const overview = await api(client, pat, "get", "overview");
        overview.assertStatus(200);
        overview.assertAgainstApiSpec();
        const billing = overview.body().data.billing;
        assert.isAtLeast(billing.mrr, 12_000_000);
        assert.equal(billing.arr, billing.mrr * 12);
        assert.isAtLeast(billing.overdue_count, 1);
        assert.isAtLeast(billing.flagged_count, 1);

        const attention = await api(client, pat, "get", "overview/attention");
        attention.assertStatus(200);
        attention.assertAgainstApiSpec();
        const flagged = attention.body().data.flagged.find((s: { tenant: { id: number } }) => s.tenant.id === shop.id);
        assert.exists(flagged);
        assert.equal(flagged.amount_due, 12_000_000);
        assert.isArray(attention.body().data.certs);
    });
});
