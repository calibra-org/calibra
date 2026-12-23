import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import Order from "#models/order";
import { budgetDay } from "#services/ai/policy_defaults";
import { createProduct } from "#tests/functional/catalog/helpers";
import { createDeal } from "#tests/helpers/deals";
import { createGrant, grantRequest, resetMcp } from "#tests/helpers/mcp";
import { createMember, staffBearer } from "#tests/helpers/members";
import { reauthFor } from "#tests/helpers/oauth";
import { nextTestNumber, truncatePhase05Tables } from "#tests/helpers/orders";
import { admin } from "#tests/helpers/team";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const PLANS = "/api/v1/admin/mcp/plans";
const DEALS = "/api/v1/admin/deals";
const ZONE_NAME = "منطقه آزمایشی ممیزی";

function errorOf(res: { body(): { errors: Array<Record<string, unknown>> } }): Record<string, unknown> {
    return res.body().errors[0]!;
}

async function product(regularPrice = 1_000_000) {
    return createProduct({ fa: { name: "گوشی آزمایشی" }, en: { name: "Spec phone" }, regularPrice });
}

/** Audit rows of `action` on one entity, oldest first. */
async function auditRows(action: string, entityId?: number): Promise<Array<Record<string, unknown>>> {
    const query = admin().from("admin_audit_log").where("tenant_id", TEST_TENANT_ID).where("action", action).orderBy("id");
    if (entityId !== undefined) query.where("entity_id", entityId);
    return query;
}

async function customer(): Promise<number> {
    const [row] = await admin()
        .table("customers")
        .insert({
            tenant_id: TEST_TENANT_ID,
            first_name: "مشتری",
            last_name: "آزمایشی",
            phone: "09120000001",
            country_default: "IR",
        })
        .returning("id");
    return Number((row as { id: number | string }).id);
}

async function makeOrder(status: OrderStatus): Promise<Order> {
    return Order.create({
        tenantId: TEST_TENANT_ID,
        orderNumber: await nextTestNumber("order"),
        status,
        customerId: null,
        currency: "IRR",
        currencyDisplay: "IRT",
        pricesIncludeTax: true,
        createdVia: "checkout",
        datePaidAt: status === OrderStatus.Processing ? DateTime.utc() : null,
        itemsTotal: 1000,
        grandTotal: 1000,
    });
}

function window(fromHours: number, toHours: number) {
    const now = DateTime.utc();
    return { starts_at: now.plus({ hours: fromHours }).toISO(), ends_at: now.plus({ hours: toHours }).toISO() };
}

/**
 * WP-7 closing items (`docs/mcp.md` §4.9.4, §4.9.6, §7.2, §7.4): the write controllers that wrote no
 * audit row now write one per changed entity (none for a write that changes nothing), a deal is held
 * to the price-drift budget for its target, and coupon, deal and variation writes over an approvable
 * budget can be planned as `over_budget` and applied once approved.
 */
test.group("mcp / audit rows and deal budgets", (group) => {
    group.each.setup(async () => {
        await resetMcp();
        await truncatePhase05Tables();
        await admin().from("admin_audit_log").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("deals").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("product_reviews").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("inventory_movements").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("products").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("product_tags").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("coupons").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("customer_tags").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("customers").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("shipping_zones").where("tenant_id", TEST_TENANT_ID).where("name", ZONE_NAME).delete();
    });

    test("taxonomy, customer, review, zone and order writes record one audit row per changed entity", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@audit.test", role: "owner" });
        const bearer = await staffBearer(owner);
        const grant = await createGrant(owner);

        const tag = await grantRequest(client, "post", "/api/v1/admin/tags", grant).json({
            translations: [{ locale: "fa", name: "پرفروش" }],
        });
        tag.assertStatus(201);
        const tagId = Number(tag.body().data.id);
        const [tagAudit] = await auditRows("tags.create", tagId);
        assert.equal(tagAudit?.via, "mcp", "a grant's write is attributed to the grant");
        assert.equal(tagAudit?.entity_kind, "product_tag");
        (
            await client
                .patch(`/api/v1/admin/tags/${tagId}`)
                .bearerToken(bearer)
                .json({ translations: [{ locale: "fa", name: "پرفروش‌ها" }] })
        ).assertStatus(200);
        (await client.delete(`/api/v1/admin/tags/${tagId}`).bearerToken(bearer)).assertStatus(204);
        assert.lengthOf(await auditRows("tags.update", tagId), 1);
        assert.lengthOf(await auditRows("tags.delete", tagId), 1);

        const shopper = await customer();
        const attach = () => client.post(`/api/v1/admin/customers/${shopper}/tags`).bearerToken(bearer).json({ tag: "vip" });
        (await attach()).assertStatus(200);
        const again = await attach();
        again.assertStatus(200);
        assert.lengthOf(await auditRows("customer.tags.attach", shopper), 1, "re-attaching a tag the customer has is a no-op");
        const customerTagId = Number(again.body().data.id);
        (await client.delete(`/api/v1/admin/customers/${shopper}/tags/${customerTagId}`).bearerToken(bearer)).assertStatus(204);
        (await client.delete(`/api/v1/admin/customers/${shopper}/tags/${customerTagId}`).bearerToken(bearer)).assertStatus(204);
        assert.lengthOf(await auditRows("customer.tags.detach", shopper), 1, "detaching an absent tag writes no row");
        const note = await client
            .post(`/api/v1/admin/customers/${shopper}/notes`)
            .bearerToken(bearer)
            .json({ body: "مشتری قدیمی" });
        note.assertStatus(201);
        const [noteAudit] = await auditRows("customer.note.create", shopper);
        assert.deepEqual(noteAudit?.payload, { note_id: Number(note.body().data.id) }, "the note body stays out of the log");

        const item = await product();
        const [review] = await admin()
            .table("product_reviews")
            .insert({
                tenant_id: TEST_TENANT_ID,
                product_id: Number(item.id),
                reviewer_name: "R",
                reviewer_email: "r@example.com",
                body: "خوب بود",
                rating: 5,
                status: "pending",
            })
            .returning("id");
        const reviewId = Number((review as { id: number | string }).id);
        for (let i = 0; i < 2; i += 1) {
            (
                await client.patch(`/api/v1/admin/reviews/${reviewId}`).bearerToken(bearer).json({ status: "approved" })
            ).assertStatus(200);
        }
        const moderated = await auditRows("review.status.update", reviewId);
        assert.lengthOf(moderated, 1, "approving an approved review changes nothing");
        assert.deepEqual(moderated[0]?.payload, { from: "pending", to: "approved" });

        const zone = await client.post("/api/v1/admin/shipping-zones").bearerToken(bearer).json({ name: ZONE_NAME });
        zone.assertStatus(201);
        const zoneId = Number(zone.body().data.id);
        (await client.patch(`/api/v1/admin/shipping-zones/${zoneId}`).bearerToken(bearer).json({ name: ZONE_NAME })).assertStatus(
            200,
        );
        assert.lengthOf(await auditRows("shipping_zones.create", zoneId), 1);
        assert.lengthOf(await auditRows("shipping_zones.update", zoneId), 0, "a same-value PATCH is a no-op");
        (await client.delete(`/api/v1/admin/shipping-zones/${zoneId}`).bearerToken(bearer)).assertStatus(204);
        assert.lengthOf(await auditRows("shipping_zones.delete", zoneId), 1);

        const order = await makeOrder(OrderStatus.Processing);
        const shipped = await grantRequest(client, "post", `/api/v1/admin/orders/${order.id}/mark-shipped`, grant).json({
            tracking_number: "TRK-1234",
            notify_customer: false,
        });
        shipped.assertStatus(200);
        const [shipAudit] = await auditRows("order.shipped", Number(order.id));
        assert.equal(shipAudit?.via, "mcp");
        assert.deepInclude(shipAudit?.payload as Record<string, unknown>, {
            tracking_number: "TRK-1234",
            tracking_update: false,
        });

        const pending = await makeOrder(OrderStatus.Pending);
        (
            await client.post(`/api/v1/admin/orders/${pending.id}/status`).bearerToken(bearer).json({ to_status: "on_hold" })
        ).assertStatus(200);
        const [statusAudit] = await auditRows("order.status.update", Number(pending.id));
        assert.deepInclude(statusAudit?.payload as Record<string, unknown>, { from: "pending", to: "on_hold" });
    });

    test("grant field refusals answer the documented 422 shape", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@audit.test", role: "owner" });
        const grant = await createGrant(owner);
        const phone = await product();

        const force = await grantRequest(client, "delete", `/api/v1/admin/products/${phone.id}`, grant).qs({ force: "1" });
        force.assertStatus(422);
        force.assertAgainstApiSpec();
        assert.deepInclude(errorOf(force), { code: "E_MCP_FIELD_FORBIDDEN", field: "force", reason: "permanent_delete" });
        const stored = await admin().from("products").where("id", Number(phone.id)).first();
        assert.isNull(stored.deleted_at, "nothing was deleted");

        const leak = await grantRequest(client, "post", "/api/v1/admin/tags", grant).json({
            translations: [{ locale: "fa", name: "تماس ۰۹۱۲۱۲۳۴۵۶۷" }],
        });
        leak.assertStatus(422);
        leak.assertAgainstApiSpec();
        assert.deepInclude(errorOf(leak), { code: "E_MCP_FIELD_FORBIDDEN", reason: "phone" });
    });

    test("a variation batch audits each variation it creates or updates", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@audit.test", role: "owner" });
        const grant = await createGrant(owner);
        const parent = await createProduct({
            fa: { name: "گوشی متغیر" },
            en: { name: "Variable phone" },
            regularPrice: 1_000_000,
            type: "variable",
        });
        const [row] = await admin()
            .table("product_variations")
            .insert({
                tenant_id: TEST_TENANT_ID,
                product_id: Number(parent.id),
                regular_price: 1_000_000,
                status: "active",
                attributes: JSON.stringify({}),
            })
            .returning("id");
        const variationId = Number((row as { id: number | string }).id);
        const res = await grantRequest(client, "post", `/api/v1/admin/products/${parent.id}/variations/batch`, grant).json({
            create: [{ regular_price: 900_000, status: "active" }],
            update: [{ id: variationId, regular_price: 1_100_000 }],
        });
        res.assertStatus(200);
        const created = res.body().data.created as number[];
        const [update] = await auditRows("variation.update", variationId);
        const { mcp, ...payload } = update!.payload as Record<string, unknown>;
        assert.deepEqual(payload, { product_id: Number(parent.id), batch: true });
        assert.isObject(mcp, "the row is attributed to the grant");
        assert.lengthOf(await auditRows("variation.create", created[0]), 1);
    });

    test("a grant's deal is held to the price-drift budget of its target; the dashboard is not", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@audit.test", role: "owner" });
        const grant = await createGrant(owner);
        const phone = await product(1_000_000);

        const deep = await grantRequest(client, "post", DEALS, grant).json({
            product_id: Number(phone.id),
            deal_price: 600_000,
            ...window(-1, 24),
        });
        deep.assertStatus(409);
        assert.deepInclude(errorOf(deep), {
            code: "E_AI_BUDGET_EXCEEDED",
            metric: "price_drift_max_pct",
            limit: 30,
            attempted: 40,
            approvable: true,
        });
        assert.lengthOf(await admin().from("deals").where("tenant_id", TEST_TENANT_ID), 0, "the refused deal rolled back");

        const fits = await grantRequest(client, "post", DEALS, grant).json({
            product_id: Number(phone.id),
            deal_price: 800_000,
            ...window(-1, 24),
        });
        fits.assertStatus(201);
        const baseline = await admin()
            .from("ai_price_baselines")
            .where({ tenant_id: TEST_TENANT_ID, day: budgetDay(), entity_kind: "product", entity_id: Number(phone.id) })
            .first();
        assert.equal(Number(baseline.baseline_rial), 1_000_000);

        const dealId = Number(fits.body().data.id);
        const deeper = await grantRequest(client, "patch", `${DEALS}/${dealId}`, grant).json({ deal_price: 650_000 });
        deeper.assertStatus(409);
        assert.deepInclude(errorOf(deeper), { metric: "price_drift_max_pct", used: 20, attempted: 35 });
        (await grantRequest(client, "patch", `${DEALS}/${dealId}`, grant).json({ quantity_cap: 5 })).assertStatus(200);

        const other = await product(1_000_000);
        const scheduled = await grantRequest(client, "post", DEALS, grant).json({
            product_id: Number(other.id),
            deal_price: 500_000,
            ...window(24 * 7, 24 * 8),
        });
        scheduled.assertStatus(409);
        assert.equal(errorOf(scheduled).metric, "price_drift_max_pct", "a scheduled deal is checked when it is written");

        (
            await client
                .post(DEALS)
                .bearerToken(await staffBearer(owner))
                .json({ product_id: Number(other.id), deal_price: 100_000, ...window(-1, 24) })
        ).assertStatus(201);
    });

    test("switching a live deal off is a price change back to the regular price", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@audit.test", role: "owner" });
        const grant = await createGrant(owner);
        const phone = await product(1_000_000);
        const deal = await createDeal(phone, { dealPrice: 500_000 });
        const off = await grantRequest(client, "patch", `${DEALS}/${deal.id}`, grant).json({ is_active: false });
        off.assertStatus(409);
        assert.deepInclude(errorOf(off), { metric: "price_drift_max_pct", attempted: 100 });
    });

    test("coupon, deal and variation writes over an approvable budget plan as over_budget and apply once approved", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@audit.test", role: "owner" });
        const ownerBearer = await staffBearer(owner);
        const grant = await createGrant(owner);
        const phone = await product(1_000_000);
        const plan = (route: string, method: string, path: string, body: Record<string, unknown>) => ({
            kind: "over_budget",
            tool: "spec_tool",
            operations: [{ route, method, path, body }],
        });

        const coupon = { code: "HALF60", discount_type: "percent", amount_percent: 60 };
        const couponPlan = await grantRequest(client, "post", PLANS, grant).json(
            plan("admin.coupons.store", "POST", "/api/v1/admin/coupons", coupon),
        );
        couponPlan.assertStatus(201);
        assert.equal(couponPlan.body().data.tier, 3);
        assert.equal(couponPlan.body().data.approval_reason, "over_budget");
        assert.deepInclude(couponPlan.body().data.rendered.budgets[0], { metric: "coupon_max_percent", attempted: 60 });
        assert.deepInclude(couponPlan.body().data.rendered.items[0], { entity_kind: "coupon", name: "HALF60" });

        const fits = await grantRequest(client, "post", PLANS, grant).json(
            plan("admin.coupons.store", "POST", "/api/v1/admin/coupons", { ...coupon, amount_percent: 10 }),
        );
        fits.assertStatus(409);
        assert.equal(errorOf(fits).code, "E_MCP_PLAN_NOT_NEEDED");

        const emails = await grantRequest(client, "post", PLANS, grant).json(
            plan("admin.coupons.store", "POST", "/api/v1/admin/coupons", { ...coupon, email_restrictions: ["a@example.com"] }),
        );
        emails.assertStatus(422);
        assert.equal(errorOf(emails).field, "operations.0.body.email_restrictions");

        const dealBody = { product_id: Number(phone.id), deal_price: 600_000, ...window(-1, 24) };
        const dealPlan = await grantRequest(client, "post", PLANS, grant).json(
            plan("admin.deals.store", "POST", DEALS, dealBody),
        );
        dealPlan.assertStatus(201);
        const rendered = dealPlan.body().data.rendered;
        assert.deepEqual(
            rendered.budgets.map((v: { metric: string }) => v.metric),
            ["price_drift_max_pct"],
            "40% off fits the coupon budget; only the price drift needs approval",
        );
        assert.deepInclude(rendered.items[0], { entity_kind: "deal" });
        assert.deepEqual(rendered.items[0].after, { deal_price: 600_000, is_active: true, effective_price: 600_000 });
        assert.equal(rendered.rial_delta, -400_000);

        const id = dealPlan.body().data.id as string;
        const reauth = await reauthFor(client, ownerBearer, `ai.approve:${id}`);
        (
            await client.post(`/api/v1/admin/ai/approvals/${id}/approve`).bearerToken(ownerBearer).json({ reauth_token: reauth })
        ).assertStatus(200);
        (await grantRequest(client, "post", `${PLANS}/${id}/claim`, grant)).assertStatus(200);
        const applied = await grantRequest(client, "post", DEALS, grant, { plan: { publicId: id, op: 0 } }).json(dealBody);
        applied.assertStatus(201);
        const [dealAudit] = await auditRows("deals.create");
        assert.equal((dealAudit!.payload as { mcp: { plan_id: string } }).mcp.plan_id, id);

        const parent = await createProduct({
            fa: { name: "گوشی متغیر" },
            en: { name: "Variable phone" },
            regularPrice: 1_000_000,
            type: "variable",
        });
        const [row] = await admin()
            .table("product_variations")
            .insert({
                tenant_id: TEST_TENANT_ID,
                product_id: Number(parent.id),
                regular_price: 1_000_000,
                status: "active",
                attributes: JSON.stringify({}),
            })
            .returning("id");
        const variationId = Number((row as { id: number | string }).id);
        const variationPlan = await grantRequest(client, "post", PLANS, grant).json(
            plan("admin.variations.batch", "POST", `/api/v1/admin/products/${parent.id}/variations/batch`, {
                update: [{ id: variationId, regular_price: 2_000_000 }],
            }),
        );
        variationPlan.assertStatus(201);
        assert.equal(variationPlan.body().data.approval_reason, "over_budget");
        assert.equal(variationPlan.body().data.rendered.budgets[0].metric, "price_drift_max_pct");
    });
});
