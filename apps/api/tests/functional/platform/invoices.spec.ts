import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { addDays, billingToday } from "#services/platform/billing_dates";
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
 * Invoices (M4): create draft / issue, totals + tax, numbering, the draft-only edit + delete rules,
 * void / uncollectible / reopen, derived state + tabs, the setup invoice on provisioning, the first
 * period invoice, and archive voiding open invoices.
 */
const today = () => billingToday("Asia/Tehran");
const LINES = [
    { kind: "custom", description: "Theme work", quantity: 2, unit_amount: 5_000_000 },
    { kind: "discount", description: "Loyalty", quantity: 1, unit_amount: 1_000_000 },
];

function api(client: ApiClient, pat: string, method: "get" | "post" | "patch" | "delete", path: string) {
    return client[method](`/api/v1/platform/${path}`).header("Authorization", `Bearer ${pat}`);
}

test.group("Platform invoices", (group) => {
    group.each.setup(() => resetPlatformFixtures());
    group.teardown(() => resetPlatformFixtures());

    test("invoice endpoints reject anonymous requests (401)", async ({ client }) => {
        (await client.get("/api/v1/platform/invoices")).assertStatus(401);
        (await client.get("/api/v1/platform/invoices/1")).assertStatus(401);
        (await client.post("/api/v1/platform/invoices").json({})).assertStatus(401);
        (await client.get("/api/v1/platform/tenants/1/invoices")).assertStatus(401);
    });

    test("draft → issue assigns sequential numbers and computes totals server-side", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
        await api(client, pat, "patch", "billing/settings").json({ tax_rate_bp: 1000 });

        const draft = await api(client, pat, "post", "invoices").json({
            tenant_id: shop.id,
            kind: "manual",
            lines: LINES,
            issue: false,
        });
        draft.assertStatus(201);
        draft.assertAgainstApiSpec();
        const d = draft.body().data;
        assert.equal(d.status, "draft");
        assert.isNull(d.number);
        assert.equal(d.subtotal, 10_000_000);
        assert.equal(d.discount_total, 1_000_000);
        assert.equal(d.tax_total, 900_000);
        assert.equal(d.total, 9_900_000);
        assert.lengthOf(d.lines, 2);
        assert.equal(d.lines[1].line_total, -1_000_000);
        assert.isTrue(d.can.issue);

        const issued = await api(client, pat, "post", `invoices/${d.id}/issue`).json({});
        issued.assertStatus(200);
        issued.assertAgainstApiSpec();
        assert.equal(issued.body().data.number, "CAL-001001");
        assert.equal(issued.body().data.status, "open");
        assert.equal(issued.body().data.due_at, addDays(today(), 7));

        const second = await api(client, pat, "post", "invoices").json({
            tenant_id: shop.id,
            kind: "manual",
            lines: LINES,
            issue: true,
        });
        assert.equal(second.body().data.number, "CAL-001002");

        const tenant = await admin().from("tenants").where("id", shop.id).first();
        assert.equal(Number(tenant.billing_balance_due), 19_800_000);
    });

    test("only drafts can be edited, deleted or issued (409 E_INVOICE_NOT_DRAFT)", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
        const draft = (
            await api(client, pat, "post", "invoices").json({ tenant_id: shop.id, kind: "manual", lines: LINES, issue: false })
        ).body().data;

        const edited = await api(client, pat, "patch", `invoices/${draft.id}`).json({
            lines: [{ kind: "custom", description: "Revised", quantity: 1, unit_amount: 3_000_000 }],
            notes: "Thanks",
        });
        edited.assertStatus(200);
        edited.assertAgainstApiSpec();
        assert.equal(edited.body().data.total, 3_000_000);
        assert.equal(edited.body().data.notes, "Thanks");

        (await api(client, pat, "post", `invoices/${draft.id}/issue`).json({ due_at: addDays(today(), 3) })).assertStatus(200);
        for (const res of [
            await api(client, pat, "patch", `invoices/${draft.id}`).json({ notes: "x" }),
            await api(client, pat, "delete", `invoices/${draft.id}`),
            await api(client, pat, "post", `invoices/${draft.id}/issue`).json({}),
        ]) {
            res.assertStatus(409);
            assert.equal(res.body().errors[0].code, "E_INVOICE_NOT_DRAFT");
        }

        const other = (
            await api(client, pat, "post", "invoices").json({ tenant_id: shop.id, kind: "manual", lines: LINES, issue: false })
        ).body().data;
        const deleted = await api(client, pat, "delete", `invoices/${other.id}`);
        deleted.assertStatus(200);
        deleted.assertAgainstApiSpec();
        (await api(client, pat, "get", `invoices/${other.id}`)).assertStatus(404);
    });

    test("validation: empty total, a second setup invoice, unknown shop", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
        const empty = await api(client, pat, "post", "invoices").json({
            tenant_id: shop.id,
            kind: "manual",
            lines: [{ kind: "discount", description: "Only a discount", quantity: 1, unit_amount: 100 }],
            issue: false,
        });
        empty.assertStatus(422);
        assert.equal(empty.body().errors[0].code, "E_EMPTY_TOTAL");

        const setupLines = [{ kind: "setup", description: "Setup", quantity: 1, unit_amount: 2_000_000 }];
        (
            await api(client, pat, "post", "invoices").json({ tenant_id: shop.id, kind: "setup", lines: setupLines, issue: true })
        ).assertStatus(201);
        const dup = await api(client, pat, "post", "invoices").json({
            tenant_id: shop.id,
            kind: "setup",
            lines: setupLines,
            issue: true,
        });
        dup.assertStatus(409);
        assert.equal(dup.body().errors[0].code, "E_SETUP_EXISTS");

        (
            await api(client, pat, "post", "invoices").json({ tenant_id: 999999, kind: "manual", lines: LINES, issue: false })
        ).assertStatus(422);
        (
            await api(client, pat, "post", "invoices").json({ tenant_id: shop.id, kind: "manual", lines: [], issue: false })
        ).assertStatus(422);
    });

    test("void, mark uncollectible and reopen follow the state machine", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
        const inv = (
            await api(client, pat, "post", "invoices").json({ tenant_id: shop.id, kind: "manual", lines: LINES, issue: true })
        ).body().data;

        const reopenOpen = await api(client, pat, "post", `invoices/${inv.id}/reopen`).json({});
        reopenOpen.assertStatus(409);
        assert.equal(reopenOpen.body().errors[0].code, "E_NOT_UNCOLLECTIBLE");

        const written = await api(client, pat, "post", `invoices/${inv.id}/mark-uncollectible`).json({
            reason: "Owner vanished",
        });
        written.assertStatus(200);
        written.assertAgainstApiSpec();
        assert.equal(written.body().data.status, "uncollectible");
        assert.isTrue(written.body().data.can.reopen);
        let tenant = await admin().from("tenants").where("id", shop.id).first();
        assert.equal(Number(tenant.billing_balance_due), 0);

        const reopened = await api(client, pat, "post", `invoices/${inv.id}/reopen`).json({});
        reopened.assertStatus(200);
        assert.equal(reopened.body().data.status, "open");

        const voided = await api(client, pat, "post", `invoices/${inv.id}/void`).json({ reason: "Issued by mistake" });
        voided.assertStatus(200);
        voided.assertAgainstApiSpec();
        assert.equal(voided.body().data.status, "void");
        assert.equal(voided.body().data.void_reason, "Issued by mistake");
        const again = await api(client, pat, "post", `invoices/${inv.id}/void`).json({ reason: "Again" });
        again.assertStatus(409);
        assert.equal(again.body().errors[0].code, "E_INVOICE_NOT_OPEN");
        tenant = await admin().from("tenants").where("id", shop.id).first();
        assert.equal(Number(tenant.billing_balance_due), 0);
    });

    test("derived state, tabs, totals and past-due subscription status", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
        const mk = (dueAt: string) =>
            api(client, pat, "post", "invoices").json({
                tenant_id: shop.id,
                kind: "manual",
                lines: LINES,
                issue: true,
                due_at: dueAt,
            });
        const grace = (await mk(addDays(today(), -3))).body().data;
        const overdue = (await mk(addDays(today(), -10))).body().data;
        const flagged = (await mk(addDays(today(), -20))).body().data;
        const fresh = (await mk(addDays(today(), 5))).body().data;
        assert.equal(grace.derived_state, "in_grace");
        assert.equal(grace.days_overdue, 3);
        assert.equal(overdue.derived_state, "overdue");
        assert.equal(flagged.derived_state, "flagged");
        assert.equal(fresh.derived_state, "open");

        const list = await api(client, pat, "get", `tenants/${shop.id}/invoices?tab=overdue`);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.lengthOf(list.body().data, 3);
        assert.equal(list.body().meta.tab_counts.flagged, 1);
        assert.equal(list.body().meta.tab_counts.open, 4);
        assert.equal(list.body().meta.totals.overdue, 3 * 9_000_000);
        assert.equal(list.body().meta.totals.open, 4 * 9_000_000);

        const flaggedTab = await api(client, pat, "get", "invoices?tab=flagged");
        assert.deepEqual(
            flaggedTab.body().data.map((i: { id: number }) => i.id),
            [flagged.id],
        );
        const byNumber = await api(client, pat, "get", `invoices?q=${fresh.number}`);
        assert.lengthOf(byNumber.body().data, 1);

        const sub = await admin().from("subscriptions").where("tenant_id", shop.id).first();
        assert.equal(sub.status, "past_due");
        const tenant = await admin().from("tenants").where("id", shop.id).first();
        assert.isNotNull(tenant.billing_overdue_since);
    });

    test("provisioning issues the setup invoice and the first period invoice", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const plan = await createPricedPlan({ setup_fee: 20_000_000 });
        const shop = await provisionShop(client, pat, uid(), { plan_key: plan.key, send_invite: false });
        assert.isObject(shop.setup_invoice);
        assert.equal(shop.setup_invoice.total, 20_000_000);
        assert.match(shop.setup_invoice.number, /^CAL-\d{6}$/);
        assert.equal(shop.billing.balance_due, 20_000_000 + 15_000_000);

        const invoices = (await api(client, pat, "get", `tenants/${shop.id}/invoices`)).body().data;
        assert.sameMembers(
            invoices.map((i: { kind: string }) => i.kind),
            ["setup", "subscription"],
        );
        const planInvoice = invoices.find((i: { kind: string }) => i.kind === "subscription");
        assert.equal(planInvoice.period_start, today());

        const noFee = await provisionShop(client, pat, uid(), {
            plan_key: plan.key,
            setup_fee: 0,
            trial_days: 7,
            send_invite: false,
        });
        assert.isNull(noFee.setup_invoice);
        const none = (await api(client, pat, "get", `tenants/${noFee.id}/invoices`)).body().data;
        assert.lengthOf(none, 0);
    });

    test("archive with void_open_invoices voids unpaid open invoices", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { plan_key: await freePlanKey(), send_invite: false });
        const inv = (
            await api(client, pat, "post", "invoices").json({ tenant_id: shop.id, kind: "manual", lines: LINES, issue: true })
        ).body().data;
        (
            await api(client, pat, "post", `tenants/${shop.id}/archive`).json({
                reason_code: "client_request",
                reason: "Closing shop",
                confirm_slug: slug,
                void_open_invoices: true,
            })
        ).assertStatus(200);
        const after = (await api(client, pat, "get", `invoices/${inv.id}`)).body().data;
        assert.equal(after.status, "void");
        const event = await admin().from("tenant_lifecycle_events").where("tenant_id", shop.id).where("kind", "archived").first();
        assert.equal(event.metadata.invoices_voided, 1);
    });
});
