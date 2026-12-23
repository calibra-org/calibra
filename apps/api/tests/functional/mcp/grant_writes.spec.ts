import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { MCP_ROUTE_POLICY, type McpRoutePolicy } from "#authz/mcp_policy";
import { OrderStatus } from "#enums/order_status";
import Order from "#models/order";
import OrderAddress from "#models/order_address";
import { type BudgetSubject, dryRunBudgets } from "#services/ai/budget_service";
import { budgetDay } from "#services/ai/policy_defaults";
import { flushMcpWrites } from "#services/ai/request_log";
import { currentTrx } from "#services/tenant_context";
import { forEachTenant } from "#services/tenant_runner";
import { createProduct } from "#tests/functional/catalog/helpers";
import { createGrant, grantRequest, resetMcp } from "#tests/helpers/mcp";
import { createMember, staffBearer } from "#tests/helpers/members";
import { nextTestNumber, truncatePhase05Tables } from "#tests/helpers/orders";
import { admin } from "#tests/helpers/team";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Lets one test reach the product batch's own grant checks without a plan operation: the real entry
 * is `tier: 2`, so the policy would answer `E_MCP_PLAN_REQUIRED` first.
 */
function batchWithoutPlan(cleanup: (fn: () => void) => void): void {
    const table = MCP_ROUTE_POLICY as Record<string, McpRoutePolicy>;
    const real = table["admin.products.batch"]!;
    const { tier: _tier, ...withoutTier } = real;
    table["admin.products.batch"] = withoutTier;
    cleanup(() => {
        table["admin.products.batch"] = real;
    });
}

function errorOf(res: { body(): { errors: Array<Record<string, unknown>> } }): Record<string, unknown> {
    return res.body().errors[0]!;
}

async function product(regularPrice = 1_000_000) {
    return createProduct({ fa: { name: "گوشی آزمایشی" }, en: { name: "Spec phone" }, regularPrice });
}

async function setBudgets(budgets: Record<string, Record<string, number>>): Promise<void> {
    await admin()
        .table("ai_policies")
        .insert({ tenant_id: TEST_TENANT_ID, budgets: JSON.stringify(budgets) })
        .onConflict("tenant_id")
        .merge(["budgets"]);
}

async function usage(userId: number, metric: string, entityKey = ""): Promise<number> {
    const row = await admin()
        .from("ai_budget_usage")
        .where({ tenant_id: TEST_TENANT_ID, user_id: userId, day: budgetDay(), metric, entity_key: entityKey })
        .first();
    return Number(row?.amount ?? 0);
}

/** A paid (processing) order with a billing and a shipping address. */
async function paidOrder(): Promise<Order> {
    const order = await Order.create({
        tenantId: TEST_TENANT_ID,
        orderNumber: await nextTestNumber("order"),
        status: OrderStatus.Processing,
        customerId: null,
        currency: "IRR",
        currencyDisplay: "IRT",
        pricesIncludeTax: true,
        createdVia: "checkout",
        billingEmail: "buyer@example.com",
        datePaidAt: DateTime.utc(),
        itemsTotal: 1000,
        grandTotal: 1000,
    });
    for (const kind of ["billing", "shipping"] as const) {
        await OrderAddress.create({
            tenantId: TEST_TENANT_ID,
            orderId: order.id,
            kind,
            firstName: "خریدار",
            lastName: "آزمایشی",
            addressLine1: "خیابان یک",
            city: "تهران",
            country: "IR",
            phone: "09120000000",
            email: kind === "billing" ? "buyer@example.com" : null,
            attributes: {},
        });
    }
    return order;
}

const ADDRESS = {
    first_name: "خریدار",
    last_name: "آزمایشی",
    address_line_1: "خیابان یک",
    city: "تهران",
    country: "IR",
};

/**
 * WP-7 slice 1 (`docs/mcp.md` §4.9.5, §7.4, §7.8): DLP on shopper-visible text, field refusals,
 * the order transition rules, the AI budgets and their owner bell — all for grant requests only,
 * with the dashboard unchanged.
 */
test.group("mcp / grant writes", (group) => {
    group.each.setup(async () => {
        await resetMcp();
        await truncatePhase05Tables();
        await admin().from("product_reviews").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("inventory_movements").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("products").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("product_categories").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("coupons").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("customers").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("admin_notifications").where("tenant_id", TEST_TENANT_ID).where("type", "ai.budget_hit").delete();
    });

    test("DLP refuses contact details and outside links in changed shop text, for grants only", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@writes.test", role: "owner" });
        const grant = await createGrant(owner);
        const item = await product();
        const url = `/api/v1/admin/products/${item.id}`;
        const leaks: Array<[string, string]> = [
            ["با شماره ۰۹۱۲ ۳۴۵ ۶۷۸۹ تماس بگیرید", "phone"],
            ["ایمیل: someone@example.com", "email"],
            ["کد 0013542419 را وارد کنید", "national_id"],
            ["ارزان‌تر در digikala.com", "url"],
            ['<a href="https://evil.example.net/x">لینک</a>', "url"],
        ];
        for (const [description, reason] of leaks) {
            const res = await grantRequest(client, "patch", url, grant).json({
                translations: [{ locale: "fa", name: "گوشی آزمایشی", description }],
            });
            res.assertStatus(422);
            assert.deepInclude(errorOf(res), { code: "E_MCP_FIELD_FORBIDDEN", field: "translations.0.description", reason });
        }

        const clean = await grantRequest(client, "patch", url, grant).json({
            translations: [{ locale: "fa", name: "گوشی آزمایشی", description: "باتری ۵۰۰۰ میلی‌آمپر، گارانتی ۱۸ ماهه" }],
        });
        clean.assertStatus(200);

        const dashboard = await client
            .patch(url)
            .bearerToken(await staffBearer(owner))
            .json({ translations: [{ locale: "fa", name: "گوشی آزمایشی", description: "تماس: 09123456789" }] });
        dashboard.assertStatus(200);
        const unchanged = await grantRequest(client, "patch", url, grant).json({
            translations: [{ locale: "fa", name: "گوشی آزمایشی", description: "تماس: 09123456789" }],
        });
        unchanged.assertStatus(200);

        const category = await grantRequest(client, "post", "/api/v1/admin/categories", grant).json({
            translations: [{ locale: "fa", name: "پیام به 09121112233" }],
        });
        category.assertStatus(422);
        assert.equal(errorOf(category).field, "translations.0.name");

        const method = await grantRequest(client, "post", "/api/v1/admin/shipping-methods", grant).json({
            delivery_mode: "pickup",
            translations: [{ locale: "fa", title: "تحویل حضوری", description: "هماهنگی با info@shop.example" }],
        });
        method.assertStatus(422);
        assert.equal(errorOf(method).reason, "email");
    });

    test("an AI review reply passes DLP and is stored as a draft", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@writes.test", role: "owner" });
        const grant = await createGrant(owner);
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
                status: "approved",
            })
            .returning("id");
        const url = `/api/v1/admin/reviews/${Number((review as { id: number | string }).id)}/reply`;
        const leak = await grantRequest(client, "post", url, grant).json({
            body: "به ما در t.me پیام دهید: www.example-shop.net",
        });
        leak.assertStatus(422);
        assert.equal(errorOf(leak).reason, "url");

        (await grantRequest(client, "post", url, grant).json({ body: "از نظر شما سپاسگزاریم" })).assertStatus(200);
        const row = await admin()
            .from("product_reviews")
            .where("id", (review as { id: number | string }).id)
            .first();
        assert.isTrue(row.reply_draft);
    });

    test("order transitions: grants may not refund or cancel a paid order; the dashboard rules hold", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@writes.test", role: "owner" });
        const grant = await createGrant(owner);
        const order = await paidOrder();
        const url = `/api/v1/admin/orders/${order.id}/status`;
        for (const status of [OrderStatus.Refunded, OrderStatus.Cancelled]) {
            const res = await grantRequest(client, "post", url, grant).json({ to_status: status });
            res.assertStatus(422);
            assert.deepInclude(errorOf(res), { code: "E_MCP_FIELD_FORBIDDEN", field: "to_status", reason: "phase_2" });
        }
        const dashboard = await client
            .post(url)
            .bearerToken(await staffBearer(owner))
            .json({ to_status: OrderStatus.Cancelled });
        dashboard.assertStatus(422);
        assert.equal(errorOf(dashboard).code, "E_ORDER_REFUND_FIRST");
    });

    test("shipments, notes and order addresses refuse the fields that reach or hand over a customer", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@writes.test", role: "owner" });
        const grant = await createGrant(owner);
        const order = await paidOrder();
        const base = `/api/v1/admin/orders/${order.id}`;

        const link = await grantRequest(client, "post", `${base}/mark-shipped`, grant).json({
            tracking_number: "AB-1234",
            tracking_url: "https://track.example.com/AB-1234",
        });
        link.assertStatus(422);
        assert.equal(errorOf(link).field, "tracking_url");
        const odd = await grantRequest(client, "post", `${base}/mark-shipped`, grant).json({ tracking_number: "call 0912" });
        odd.assertStatus(422);
        assert.deepInclude(errorOf(odd), { field: "tracking_number", reason: "pattern" });

        const note = await grantRequest(client, "post", `${base}/notes`, grant).json({ body: "سلام", visibility: "customer" });
        note.assertStatus(422);
        assert.equal(errorOf(note).field, "visibility");
        (
            await grantRequest(client, "post", `${base}/notes`, grant).json({ body: "یادداشت داخلی", visibility: "internal" })
        ).assertStatus(201);

        const phone = await grantRequest(client, "patch", `${base}/addresses/billing`, grant).json({
            ...ADDRESS,
            phone: "09129999999",
        });
        phone.assertStatus(422);
        assert.equal(errorOf(phone).field, "phone");
        const redirect = await grantRequest(client, "patch", `${base}/addresses/shipping`, grant).json({
            ...ADDRESS,
            address_line_1: "نشانی دیگر",
        });
        redirect.assertStatus(422);
        assert.deepInclude(errorOf(redirect), { field: "address_line_1", reason: "paid_order" });

        (
            await grantRequest(client, "patch", `${base}/addresses/billing`, grant).json({ ...ADDRESS, last_name: "تازه" })
        ).assertStatus(200);
        const billing = await admin().from("order_addresses").where({ order_id: order.id, kind: "billing" }).first();
        assert.equal(billing.last_name, "تازه");
        assert.equal(billing.phone, "09120000000", "a grant that leaves the phone out keeps it");
        const audit = await admin().from("admin_audit_log").where("action", "order.address.update").first();
        assert.equal(audit.via, "mcp");

        (
            await client
                .patch(`${base}/addresses/shipping`)
                .bearerToken(await staffBearer(owner))
                .json({ ...ADDRESS, address_line_1: "نشانی دیگر", phone: "09127777777" })
        ).assertStatus(200);
    });

    test("customers are created as guests and keep their phone; settings that reprice the shop are refused", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@writes.test", role: "owner" });
        const grant = await createGrant(owner);
        const withEmail = await grantRequest(client, "post", "/api/v1/admin/customers", grant).json({
            first_name: "مریم",
            last_name: "احمدی",
            email: "maryam@example.com",
            send_password_reset_email: true,
        });
        withEmail.assertStatus(422);
        assert.equal(errorOf(withEmail).field, "send_password_reset_email");

        const created = await grantRequest(client, "post", "/api/v1/admin/customers", grant).json({
            first_name: "مریم",
            last_name: "احمدی",
            phone: "09121231234",
        });
        created.assertStatus(201);
        const id = created.body().data.id;
        const audit = await admin().from("admin_audit_log").where({ action: "customer.create", entity_id: id }).first();
        assert.equal(audit.via, "mcp");

        const phone = await grantRequest(client, "put", `/api/v1/admin/customers/${id}`, grant).json({ phone: "09125555555" });
        phone.assertStatus(422);
        assert.equal(errorOf(phone).field, "phone");
        (
            await grantRequest(client, "put", `/api/v1/admin/customers/${id}`, grant).json({ first_name: "مریم‌سادات" })
        ).assertStatus(200);

        const currency = await grantRequest(client, "patch", "/api/v1/admin/settings/general", grant).json({
            currency: { num_decimals: 2 },
        });
        currency.assertStatus(422);
        assert.equal(errorOf(currency).field, "currency.num_decimals");
    });

    test("coupons: no email restrictions, fixed_product needs targets, and discounts stay inside the budgets", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@writes.test", role: "owner" });
        const staff = await createMember({ email: "staff@writes.test", role: "staff" });
        await admin()
            .table("ai_policies")
            .insert({ tenant_id: TEST_TENANT_ID, staff_mode: "read_write" })
            .onConflict("tenant_id")
            .merge(["staff_mode"]);
        const grant = await createGrant(owner);
        const staffGrant = await createGrant(staff);
        const url = "/api/v1/admin/coupons";

        const emails = await grantRequest(client, "post", url, grant).json({
            code: "VIP10",
            discount_type: "percent",
            amount_percent: 10,
            email_restrictions: ["vip@example.com"],
        });
        emails.assertStatus(422);
        assert.equal(errorOf(emails).field, "email_restrictions");

        const loose = await grantRequest(client, "post", url, grant).json({
            code: "FIXED1",
            discount_type: "fixed_product",
            amount_minor: 100_000,
        });
        loose.assertStatus(422);
        assert.deepInclude(errorOf(loose), { field: "product_constraints", reason: "fixed_product_needs_targets" });

        const over = await grantRequest(client, "post", url, grant).json({
            code: "HALF60",
            discount_type: "percent",
            amount_percent: 60,
        });
        over.assertStatus(409);
        assert.deepInclude(errorOf(over), {
            code: "E_AI_BUDGET_EXCEEDED",
            metric: "coupon_max_percent",
            limit: 50,
            attempted: 60,
            approvable: true,
        });
        (
            await grantRequest(client, "post", url, grant).json({ code: "OFF30", discount_type: "percent", amount_percent: 30 })
        ).assertStatus(201);
        const staffOver = await grantRequest(client, "post", url, staffGrant).json({
            code: "OFF25",
            discount_type: "percent",
            amount_percent: 25,
        });
        staffOver.assertStatus(409);
        assert.equal(errorOf(staffOver).limit, 20, "staff have the lower limit");

        const item = await product(1_000_000);
        const share = await grantRequest(client, "post", url, grant).json({
            code: "FIXEDP",
            discount_type: "fixed_product",
            amount_minor: 600_000,
            product_constraints: [{ product_id: Number(item.id), mode: "include" }],
        });
        share.assertStatus(409);
        assert.deepInclude(errorOf(share), { metric: "coupon_max_percent", attempted: 60 });

        (
            await client
                .post(url)
                .bearerToken(await staffBearer(owner))
                .json({ code: "DASH90", discount_type: "percent", amount_percent: 90, email_restrictions: ["a@example.com"] })
        ).assertStatus(201);
    });

    test("price drift is measured against the day's first AI-seen price, shared across writes", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@writes.test", role: "owner" });
        const grant = await createGrant(owner);
        const item = await product(1_000_000);
        const url = `/api/v1/admin/products/${item.id}`;
        (await grantRequest(client, "patch", url, grant).json({ regular_price: 1_200_000 })).assertStatus(200);
        const baseline = await admin()
            .from("ai_price_baselines")
            .where({ tenant_id: TEST_TENANT_ID, entity_kind: "product", entity_id: item.id })
            .first();
        assert.equal(Number(baseline.baseline_rial), 1_000_000);

        const over = await grantRequest(client, "patch", url, grant).json({ regular_price: 1_350_000 });
        over.assertStatus(409);
        assert.deepInclude(errorOf(over), {
            code: "E_AI_BUDGET_EXCEEDED",
            metric: "price_drift_max_pct",
            limit: 30,
            used: 20,
            attempted: 35,
            approvable: true,
        });
        const stored = await admin().from("products").where("id", Number(item.id)).first();
        assert.equal(Number(stored.regular_price), 1_200_000, "the refused write rolled back");

        await flushMcpWrites();
        const bell = await admin().from("admin_notifications").where("type", "ai.budget_hit");
        assert.lengthOf(bell, 1);
        assert.equal(Number(bell[0].user_id), Number(owner.id));

        (
            await client
                .patch(url)
                .bearerToken(await staffBearer(owner))
                .json({ regular_price: 5_000_000 })
        ).assertStatus(200);
    });

    test("distinct products, writes and trash are counted per member and day", async ({ client, assert }) => {
        await setBudgets({ owner: { products_touched_per_day: 2, trash_per_day: 1, writes_per_day: 6 } });
        const owner = await createMember({ email: "owner@writes.test", role: "owner" });
        const grant = await createGrant(owner);
        const [a, b, c, d] = [await product(), await product(), await product(), await product()];
        const patch = (id: unknown, featured: boolean) =>
            grantRequest(client, "patch", `/api/v1/admin/products/${id}`, grant).json({ featured });

        (await patch(a.id, true)).assertStatus(200);
        (await patch(a.id, false)).assertStatus(200);
        (await patch(b.id, true)).assertStatus(200);
        const third = await patch(c.id, true);
        third.assertStatus(409);
        assert.deepInclude(errorOf(third), { code: "E_MCP_PLAN_REQUIRED", hint: "products_bulk_preview" });
        assert.equal(await usage(grant.userId, "products_touched_per_day"), 2);

        (await grantRequest(client, "delete", `/api/v1/admin/products/${a.id}`, grant)).assertStatus(204);
        const trash = await grantRequest(client, "delete", `/api/v1/admin/products/${b.id}`, grant);
        trash.assertStatus(409);
        assert.deepInclude(errorOf(trash), { metric: "trash_per_day", approvable: true });

        assert.equal(await usage(grant.userId, "writes_per_day"), 4, "only committed writes count");
        (await patch(d.id, true)).assertStatus(409);
        (await patch(b.id, false)).assertStatus(200);
        (await patch(b.id, true)).assertStatus(200);
        const spent = await patch(b.id, false);
        spent.assertStatus(409);
        assert.deepInclude(errorOf(spent), { metric: "writes_per_day", limit: 6, approvable: false });

        (
            await client
                .patch(`/api/v1/admin/products/${d.id}`)
                .bearerToken(await staffBearer(owner))
                .json({ featured: true })
        ).assertStatus(200);
    });

    test("a grant's product batch may not create, hard-delete or exceed 100 items; every item is audited", async ({
        client,
        assert,
        cleanup,
    }) => {
        batchWithoutPlan(cleanup);
        const owner = await createMember({ email: "owner@writes.test", role: "owner" });
        const grant = await createGrant(owner);
        const url = "/api/v1/admin/products/batch";
        const create = await grantRequest(client, "post", url, grant).json({
            create: [{ translations: [{ locale: "fa", name: "تازه" }] }],
        });
        create.assertStatus(422);
        assert.equal(errorOf(create).field, "create");
        const item = await product();
        const force = await grantRequest(client, "post", url, grant).json({ delete: [{ id: Number(item.id), force: true }] });
        force.assertStatus(422);
        assert.equal(errorOf(force).field, "force");
        const many = await grantRequest(client, "post", url, grant).json({
            delete: Array.from({ length: 101 }, (_, i) => i + 1),
        });
        many.assertStatus(422);
        assert.deepInclude(errorOf(many), { field: "items", reason: "too_many" });

        const other = await product();
        (
            await client
                .post(url)
                .bearerToken(await staffBearer(owner))
                .json({ update: [{ id: Number(item.id), featured: true }], delete: [Number(other.id)] })
        ).assertStatus(200);
        const rows = await admin()
            .from("admin_audit_log")
            .whereIn("action", ["product.update", "product.trash"])
            .whereRaw("payload->>'batch' = 'true'")
            .orderBy("id");
        assert.deepEqual(
            rows.map((row) => [row.action, Number(row.entity_id)]),
            [
                ["product.update", Number(item.id)],
                ["product.trash", Number(other.id)],
            ],
        );
    });

    test("a grant only trashes a product: force in the query or the body is refused; the dashboard may still", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@writes.test", role: "owner" });
        const grant = await createGrant(owner);
        const item = await product();
        const url = `/api/v1/admin/products/${item.id}`;

        const viaQuery = await grantRequest(client, "delete", url, grant).qs({ force: "1" });
        viaQuery.assertStatus(422);
        assert.deepInclude(errorOf(viaQuery), { code: "E_MCP_FIELD_FORBIDDEN", field: "force", reason: "permanent_delete" });
        const viaBody = await grantRequest(client, "delete", url, grant).json({ force: "1" });
        viaBody.assertStatus(422);
        assert.equal(errorOf(viaBody).field, "force");
        const stored = await admin().from("products").where("id", Number(item.id)).first();
        assert.isNull(stored.deleted_at, "nothing was deleted");
        assert.equal(await usage(Number(owner.id), "trash_per_day"), 0, "a refused delete spends no trash budget");

        (await grantRequest(client, "delete", url, grant)).assertStatus(204);
        const trashed = await admin().from("products").where("id", Number(item.id)).first();
        assert.isNotNull(trashed.deleted_at, "a plain delete is a soft trash");

        (
            await client
                .delete(url)
                .bearerToken(await staffBearer(owner))
                .qs({ force: "1" })
        ).assertStatus(204);
        assert.isNull(await admin().from("products").where("id", Number(item.id)).first(), "the dashboard hard-deletes");
    });

    test("a grant's variation price change is held to the price-drift budget per variation", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@writes.test", role: "owner" });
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
        const url = `/api/v1/admin/products/${parent.id}/variations/batch`;

        const fits = await grantRequest(client, "post", url, grant).json({
            update: [{ id: variationId, regular_price: 1_200_000 }],
        });
        fits.assertStatus(200);
        const baseline = await admin()
            .from("ai_price_baselines")
            .where({ tenant_id: TEST_TENANT_ID, entity_kind: "variation", entity_id: variationId })
            .first();
        assert.equal(Number(baseline.baseline_rial), 1_000_000);

        const over = await grantRequest(client, "post", url, grant).json({ update: [{ id: variationId, regular_price: 1 }] });
        over.assertStatus(409);
        assert.deepInclude(errorOf(over), {
            code: "E_AI_BUDGET_EXCEEDED",
            metric: "price_drift_max_pct",
            limit: 30,
            approvable: true,
        });
        const stored = await admin().from("product_variations").where("id", variationId).first();
        assert.equal(Number(stored.regular_price), 1_200_000, "the refused write rolled back");

        (
            await client
                .post(url)
                .bearerToken(await staffBearer(owner))
                .json({ update: [{ id: variationId, regular_price: 1 }] })
        ).assertStatus(200);
    });

    test("the dry run reports what a change set would exceed without writing anything", async ({ assert }) => {
        const staff = await createMember({ email: "staff@writes.test", role: "staff" });
        const subject: BudgetSubject = {
            tenantId: TEST_TENANT_ID,
            userId: Number(staff.id),
            role: "staff",
            budgets: null,
            approvedMetrics: [],
            viaPlan: true,
        };
        let verdicts: Awaited<ReturnType<typeof dryRunBudgets>> = [];
        await forEachTenant(async () => {
            verdicts = await dryRunBudgets(currentTrx(), subject, {
                writes: 1,
                bulkItems: 150,
                trash: 11,
                prices: [{ kind: "product", id: 1, before: 1_000_000, after: 1_200_000 }],
                discounts: [{ percent: 10, fixedRial: null, lowestPriceRial: null }],
            });
        }, TEST_TENANT_ID);
        assert.deepEqual(
            verdicts.map((v) => [v.metric, v.limit, v.attempted, v.approvable]),
            [
                ["trash_per_day", 10, 11, true],
                ["bulk_items_max", 100, 150, true],
                ["price_drift_max_pct", 15, 20, true],
            ],
        );
        const big = await forEachTenant(async () => {
            verdicts = await dryRunBudgets(currentTrx(), { ...subject, role: "owner" }, { bulkItems: 6000, customerRows: 6000 });
        }, TEST_TENANT_ID);
        assert.lengthOf(big, 1);
        /** 6,000 a day is under the 10,000 ceiling (approvable); 6,000 in one plan is over the 5,000 one. */
        assert.deepEqual(
            verdicts.map((v) => [v.metric, v.approvable]),
            [
                ["bulk_items_per_day", true],
                ["bulk_items_max", false],
                ["customer_export_max_rows", false],
            ],
        );
        assert.lengthOf(await admin().from("ai_budget_usage").where("user_id", Number(staff.id)), 0);
        assert.lengthOf(await admin().from("ai_price_baselines").where("tenant_id", TEST_TENANT_ID), 0);
    });
});
