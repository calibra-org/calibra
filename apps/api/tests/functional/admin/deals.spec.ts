import { test } from "@japa/runner";
import { DateTime } from "luxon";

import AdminAuditLog from "#models/admin_audit_log";
import Deal from "#models/deal";
import User from "#models/user";
import { createTaxableProduct } from "#tests/helpers/cart";
import { createDeal } from "#tests/helpers/deals";
import { truncateAndCleanup } from "#tests/helpers/truncate";

import { createAdmin } from "../catalog/helpers.js";

const iso = (dt: DateTime) => dt.toUTC().toISO()!;
const window = () => ({ starts_at: iso(DateTime.utc().minus({ hours: 1 })), ends_at: iso(DateTime.utc().plus({ days: 1 })) });

async function auditCount(action: string): Promise<number> {
    return (await AdminAuditLog.query().where("action", action)).length;
}

test.group("Admin deals", (group) => {
    let admin: User;
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        admin = await createAdmin();
        return cleanup;
    });

    test("requires an authenticated admin", async ({ client }) => {
        (await client.get("/api/v1/admin/deals")).assertStatus(401);
        const shopper = await User.create({
            email: "shopper@deals.test",
            passwordHash: "Passw0rd1!",
            role: "customer",
            locale: "fa",
        });
        (await client.get("/api/v1/admin/deals").loginAs(shopper)).assertStatus(403);
    });

    test("creates a deal, lists it with its status and counts, and audits it", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000, salePrice: 900_000 });
        const created = await client
            .post("/api/v1/admin/deals")
            .loginAs(admin)
            .json({ product_id: Number(product.id), deal_price: 700_000, quantity_cap: 10, per_order_limit: 2, ...window() });
        created.assertStatus(201);
        created.assertAgainstApiSpec();
        const body = created.body().data;
        assert.equal(body.status, "live");
        assert.equal(body.regular_price, 1_000_000);
        assert.equal(body.normal_price, 900_000);
        assert.equal(body.discount_percent, 30);
        assert.equal(body.remaining, 10);
        assert.equal(await auditCount("deals.create"), 1);

        await createDeal(product, { startsAt: DateTime.utc().plus({ days: 2 }), endsAt: DateTime.utc().plus({ days: 3 }) });
        const list = await client.get("/api/v1/admin/deals").loginAs(admin);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.equal(list.body().meta.counts.all, 2);
        assert.equal(list.body().meta.counts.live, 1);
        assert.equal(list.body().meta.counts.scheduled, 1);

        const scheduled = await client.get("/api/v1/admin/deals").qs({ status: "scheduled" }).loginAs(admin);
        assert.lengthOf(scheduled.body().data, 1);
        assert.equal(scheduled.body().data[0].status, "scheduled");
    });

    test("refuses a deal price at or above the regular price, an inverted window and an overlapping deal", async ({
        client,
        assert,
    }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const above = await client
            .post("/api/v1/admin/deals")
            .loginAs(admin)
            .json({ product_id: Number(product.id), deal_price: 1_000_000, ...window() });
        above.assertStatus(422);
        assert.equal(above.body().errors[0].rule, "deal.price_not_below_regular");

        const inverted = await client
            .post("/api/v1/admin/deals")
            .loginAs(admin)
            .json({
                product_id: Number(product.id),
                deal_price: 500_000,
                starts_at: window().ends_at,
                ends_at: window().starts_at,
            });
        inverted.assertStatus(422);
        assert.equal(inverted.body().errors[0].rule, "deal.invalid_window");

        await createDeal(product);
        const overlap = await client
            .post("/api/v1/admin/deals")
            .loginAs(admin)
            .json({ product_id: Number(product.id), deal_price: 500_000, ...window() });
        overlap.assertStatus(422);
        assert.equal(overlap.body().errors[0].rule, "deal.overlap");
    });

    test("PATCH: same values are a no-op; the cap can never drop below what is sold", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const deal = await createDeal(product, { dealPrice: 600_000, quantityCap: 10, quantitySold: 4 });

        const same = await client
            .patch(`/api/v1/admin/deals/${deal.id}`)
            .loginAs(admin)
            .json({ deal_price: 600_000, is_active: true });
        same.assertStatus(200);
        same.assertAgainstApiSpec();
        assert.equal(await auditCount("deals.update"), 0);

        const off = await client.patch(`/api/v1/admin/deals/${deal.id}`).loginAs(admin).json({ is_active: false });
        off.assertStatus(200);
        assert.equal(off.body().data.status, "inactive");
        assert.equal(await auditCount("deals.update"), 1);

        const tooLow = await client.patch(`/api/v1/admin/deals/${deal.id}`).loginAs(admin).json({ quantity_cap: 3 });
        tooLow.assertStatus(422);
        assert.equal(tooLow.body().errors[0].rule, "deal.cap_below_sold");
    });

    test("reorders by drag and drop and deletes", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const other = await createTaxableProduct({ regularPrice: 2_000_000 });
        const a = await createDeal(product, { position: 0 });
        const b = await createDeal(other, { position: 1 });

        const reordered = await client
            .post("/api/v1/admin/deals/reorder")
            .loginAs(admin)
            .json({ ids: [Number(b.id), Number(a.id)] });
        reordered.assertStatus(200);
        reordered.assertAgainstApiSpec();
        assert.deepEqual(
            reordered.body().data.map((row: { id: number }) => row.id),
            [Number(b.id), Number(a.id)],
        );
        assert.equal(await auditCount("deals.reorder"), 1);

        const mismatch = await client
            .post("/api/v1/admin/deals/reorder")
            .loginAs(admin)
            .json({ ids: [Number(a.id)] });
        mismatch.assertStatus(422);

        (await client.delete(`/api/v1/admin/deals/${a.id}`).loginAs(admin)).assertStatus(204);
        assert.isNull(await Deal.find(a.id));
        (await client.get(`/api/v1/admin/deals/${a.id}`).loginAs(admin)).assertStatus(404);
    });

    test("bulk add: previews with dry_run, creates percent-off deals, skips products that cannot take one", async ({
        client,
        assert,
    }) => {
        const a = await createTaxableProduct({ regularPrice: 12_345_000 });
        const b = await createTaxableProduct({ regularPrice: 2_000_000 });
        await createDeal(b);

        const body = {
            product_ids: [Number(a.id), Number(b.id)],
            pricing: { mode: "percent_off", value: 20 },
            quantity_cap: 5,
            ...window(),
        };
        const preview = await client
            .post("/api/v1/admin/deals/bulk")
            .loginAs(admin)
            .json({ ...body, dry_run: true });
        preview.assertStatus(200);
        preview.assertAgainstApiSpec();
        assert.deepInclude(preview.body().data[0], { status: "preview", deal_price: 9_870_000, discount_percent: 20 });
        assert.deepInclude(preview.body().data[1], { status: "skipped", reason: "deal.overlap" });
        assert.equal((await Deal.query().where("product_id", Number(a.id))).length, 0);

        const created = await client.post("/api/v1/admin/deals/bulk").loginAs(admin).json(body);
        created.assertStatus(200);
        assert.equal(created.body().data[0].status, "created");
        const deal = await Deal.query().where("product_id", Number(a.id)).firstOrFail();
        assert.equal(Number(deal.dealPrice), 9_870_000);
        assert.equal(deal.quantityCap, 5);
        assert.equal(await auditCount("deals.bulk_create"), 1);
    });

    test("the merchandising settings group toggles the deals fallback (same value is a no-op)", async ({ client, assert }) => {
        const read = await client.get("/api/v1/admin/settings/merchandising").loginAs(admin);
        read.assertStatus(200);
        read.assertAgainstApiSpec();
        assert.isTrue(read.body().data.values.deals_fallback);

        const off = await client
            .patch("/api/v1/admin/settings/merchandising")
            .loginAs(admin)
            .json({ values: { deals_fallback: false } });
        off.assertStatus(200);
        assert.isFalse(off.body().data.values.deals_fallback);
        await client
            .patch("/api/v1/admin/settings/merchandising")
            .loginAs(admin)
            .json({ values: { deals_fallback: false } });
        assert.equal(await auditCount("settings.merchandising.patch"), 1);
    });
});
