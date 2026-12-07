import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import { UserFactory } from "#factories/user_factory";
import Customer from "#models/customer";
import Order from "#models/order";
import OrderLineItem from "#models/order_line_item";
import Product from "#models/product";
import ProductTranslation from "#models/product_translation";
import { createTaxableProduct } from "#tests/helpers/cart";
import { makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";
import { advanceOrderTo } from "#tests/helpers/refunds";

async function adminUser() {
    const admin = await UserFactory.apply("owner").create();
    await Customer.create({
        userId: admin.id,
        firstName: "Admin",
        lastName: "User",
        countryDefault: "IR",
        isPayingCustomer: false,
    });
    return admin;
}

async function plainUser() {
    const user = await UserFactory.create();
    await Customer.create({
        userId: user.id,
        firstName: "Plain",
        lastName: "User",
        countryDefault: "IR",
        isPayingCustomer: true,
    });
    return user;
}

/**
 * Force the order's `created_at` so the trailing-window filter on the endpoint catches (or
 * excludes) the row. The state machine writes the timestamp on transition; tests need to back-date
 * orders to land in / out of the 30-day window.
 */
async function backdate(order: Order, daysAgo: number) {
    await Order.query()
        .where("id", Number(order.id))
        .update({ created_at: DateTime.utc().minus({ days: daysAgo }).toSQL({ includeOffset: false }) });
}

test.group("GET /api/v1/admin/reports/top-products", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("rejects unauthenticated requests with 401", async ({ client }) => {
        const response = await client.get("/api/v1/admin/reports/top-products");
        response.assertStatus(401);
    });

    test("rejects shopper sessions with 401", async ({ client }) => {
        const user = await plainUser();
        const response = await client.get("/api/v1/admin/reports/top-products").loginAs(user);
        response.assertStatus(401);
    });

    test("ranks products by gross revenue across completed + processing orders", async ({ client, assert }) => {
        const admin = await adminUser();
        const productA = await createTaxableProduct({ regularPrice: 1_000_000 });
        const productB = await createTaxableProduct({ regularPrice: 500_000 });

        /** Product A sold once at 5x = 5,000,000 (winner). */
        const orderA = await makeDraftOrder({
            customerId: null,
            productId: Number(productA.id),
            quantity: 5,
            price: 1_000_000,
        });
        await advanceOrderTo(orderA, OrderStatus.Completed);

        /** Product B sold once at 4x = 2,000,000 (second). */
        const orderB = await makeDraftOrder({
            customerId: null,
            productId: Number(productB.id),
            quantity: 4,
            price: 500_000,
        });
        await advanceOrderTo(orderB, OrderStatus.Processing);

        const response = await client.get("/api/v1/admin/reports/top-products").loginAs(admin);

        response.assertStatus(200);
        response.assertAgainstApiSpec();

        const body = response.body() as {
            data: { product_id: number; name: string; sku: string | null; units: number; revenue: number }[];
            range: { start_date: string; end_date: string; days: number };
        };
        assert.equal(body.data.length, 2);
        assert.equal(body.data[0]!.product_id, Number(productA.id));
        assert.equal(body.data[0]!.units, 5);
        assert.equal(body.data[0]!.revenue, 5_000_000);
        assert.equal(body.data[1]!.product_id, Number(productB.id));
        assert.equal(body.data[1]!.revenue, 2_000_000);
        assert.equal(body.range.days, 30);
        /** `range.start_date` is `days` ago at UTC; assert the shape but not the exact value (clock drift). */
        assert.match(body.range.start_date, /^\d{4}-\d{2}-\d{2}$/);
    });

    test("excludes draft / cancelled / refunded / failed orders", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });

        /** Draft never sees the report (no transition). */
        await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 2, price: 1_000_000 });

        /** Cancelled is excluded. */
        const cancelled = await makeDraftOrder({
            customerId: null,
            productId: Number(product.id),
            quantity: 3,
            price: 1_000_000,
        });
        await advanceOrderTo(cancelled, OrderStatus.Pending);
        await cancelled.refresh();
        cancelled.status = OrderStatus.Cancelled;
        await cancelled.save();

        const response = await client.get("/api/v1/admin/reports/top-products").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.deepEqual(response.body().data, []);
    });

    test("respects the trailing days window", async ({ client, assert }) => {
        const admin = await adminUser();
        const fresh = await createTaxableProduct({ regularPrice: 1_000_000 });
        const stale = await createTaxableProduct({ regularPrice: 1_000_000 });

        const freshOrder = await makeDraftOrder({
            customerId: null,
            productId: Number(fresh.id),
            quantity: 1,
            price: 1_000_000,
        });
        await advanceOrderTo(freshOrder, OrderStatus.Completed);

        const staleOrder = await makeDraftOrder({
            customerId: null,
            productId: Number(stale.id),
            quantity: 1,
            price: 1_000_000,
        });
        await advanceOrderTo(staleOrder, OrderStatus.Completed);
        await backdate(staleOrder, 60);

        const wide = await client.get("/api/v1/admin/reports/top-products").qs({ days: 90 }).loginAs(admin);
        wide.assertStatus(200);
        wide.assertAgainstApiSpec();
        assert.equal((wide.body().data as unknown[]).length, 2);

        const narrow = await client.get("/api/v1/admin/reports/top-products").qs({ days: 7 }).loginAs(admin);
        narrow.assertStatus(200);
        narrow.assertAgainstApiSpec();
        const narrowData = narrow.body().data as { product_id: number }[];
        assert.equal(narrowData.length, 1);
        assert.equal(narrowData[0]!.product_id, Number(fresh.id));
    });

    test("limit caps the returned rows", async ({ client, assert }) => {
        const admin = await adminUser();
        for (let i = 0; i < 3; i += 1) {
            const product = await createTaxableProduct({ regularPrice: 1_000_000 + i });
            const order = await makeDraftOrder({
                customerId: null,
                productId: Number(product.id),
                quantity: i + 1,
                price: 1_000_000 + i,
            });
            await advanceOrderTo(order, OrderStatus.Completed);
        }

        const response = await client.get("/api/v1/admin/reports/top-products").qs({ limit: 2 }).loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal((response.body().data as unknown[]).length, 2);
    });

    test("rejects invalid query params (days > 365)", async ({ client }) => {
        const admin = await adminUser();
        const response = await client.get("/api/v1/admin/reports/top-products").qs({ days: 9999 }).loginAs(admin);
        response.assertStatus(422);
    });
});

/** Rewrite the single line of an order fixture, which `makeDraftOrder` stamps "Test product" / "SKU". */
async function setLine(order: Order, values: { name_snapshot?: string; sku_snapshot?: string | null }) {
    await OrderLineItem.query().where("order_id", Number(order.id)).update(values);
}

async function soldOrder(productId: number, quantity: number, price: number, daysAgo = 1): Promise<Order> {
    const order = await makeDraftOrder({ customerId: null, productId, quantity, price });
    await advanceOrderTo(order, OrderStatus.Completed);
    await backdate(order, daysAgo);
    return order;
}

interface TopProductsBody {
    data: { product_id: number; name: string; sku: string | null; units: number; revenue: number }[];
    totals: { products: number; units: number; revenue: number };
    generated_at: string;
}

test.group("GET /api/v1/admin/reports/top-products | rows always usable", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("names fall back to the shop's default locale, then the latest line's snapshot, then the id", async ({
        client,
        assert,
    }) => {
        const admin = await adminUser();

        /** Persian only: an English request still gets the Persian name, not the line snapshot. */
        const faOnly = await createTaxableProduct({ regularPrice: 3_000_000 });
        await ProductTranslation.query().where("product_id", Number(faOnly.id)).where("locale", "en").delete();
        const faName = (await ProductTranslation.query().where("product_id", Number(faOnly.id)).firstOrFail()).name;
        await soldOrder(Number(faOnly.id), 1, 3_000_000);

        /** Blank translations: the most recent line's name wins over an older, lexically larger one. */
        const blank = await createTaxableProduct({ regularPrice: 2_000_000 });
        await ProductTranslation.query().where("product_id", Number(blank.id)).update({ name: "   " });
        await setLine(await soldOrder(Number(blank.id), 1, 2_000_000, 5), { name_snapshot: "Zebra old name" });
        await setLine(await soldOrder(Number(blank.id), 1, 2_000_000, 2), { name_snapshot: "Alpha new name" });
        await setLine(await soldOrder(Number(blank.id), 1, 2_000_000, 1), { name_snapshot: "" });

        /** No translations and only blank snapshots: the id is the last resort. */
        const bare = await createTaxableProduct({ regularPrice: 1_000_000 });
        await ProductTranslation.query().where("product_id", Number(bare.id)).delete();
        await setLine(await soldOrder(Number(bare.id), 1, 1_000_000), { name_snapshot: " " });

        const response = await client.get("/api/v1/admin/reports/top-products").header("Accept-Language", "en").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();

        const rows = (response.body() as TopProductsBody).data;
        const byId = new Map(rows.map((row) => [row.product_id, row]));
        assert.equal(byId.get(Number(faOnly.id))!.name, faName);
        assert.equal(byId.get(Number(blank.id))!.name, "Alpha new name");
        assert.equal(byId.get(Number(bare.id))!.name, `#${bare.id}`);
    });

    test("SKU is the product's own, else the latest line SKU; a trashed product keeps its name and SKU", async ({
        client,
        assert,
    }) => {
        const admin = await adminUser();

        const noSku = await createTaxableProduct({ regularPrice: 2_000_000 });
        await Product.query().where("id", Number(noSku.id)).update({ sku: null });
        await setLine(await soldOrder(Number(noSku.id), 1, 2_000_000, 4), { sku_snapshot: "V-ZZZ" });
        await setLine(await soldOrder(Number(noSku.id), 1, 2_000_000, 2), { sku_snapshot: "V-NEW" });
        await setLine(await soldOrder(Number(noSku.id), 1, 2_000_000, 1), { sku_snapshot: null });

        const trashed = await createTaxableProduct({ regularPrice: 1_000_000 });
        const trashedName = (
            await ProductTranslation.query().where("product_id", Number(trashed.id)).where("locale", "fa").firstOrFail()
        ).name;
        await setLine(await soldOrder(Number(trashed.id), 1, 1_000_000), { sku_snapshot: "OLD-LINE-SKU" });
        await Product.query()
            .where("id", Number(trashed.id))
            .update({ deleted_at: DateTime.utc().toSQL({ includeOffset: false }) });

        const response = await client.get("/api/v1/admin/reports/top-products").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();

        const byId = new Map((response.body() as TopProductsBody).data.map((row) => [row.product_id, row]));
        assert.equal(byId.get(Number(noSku.id))!.sku, "V-NEW");
        assert.equal(byId.get(Number(trashed.id))!.name, trashedName);
        assert.equal(byId.get(Number(trashed.id))!.sku, trashed.sku);
    });

    test("carries totals across every product that could rank, plus generated_at; staff orders do not count", async ({
        client,
        assert,
    }) => {
        const admin = await adminUser();
        const products = [];
        for (let i = 0; i < 3; i += 1) {
            const product = await createTaxableProduct({ regularPrice: 1_000_000 });
            await soldOrder(Number(product.id), i + 1, 1_000_000);
            products.push(product);
        }
        const staff = await soldOrder(Number(products[0]!.id), 9, 1_000_000);
        await Order.query().where("id", Number(staff.id)).update({ placed_by_staff: true });

        const response = await client.get("/api/v1/admin/reports/top-products").qs({ limit: 2 }).loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();

        const body = response.body() as TopProductsBody;
        assert.lengthOf(body.data, 2);
        assert.deepEqual(body.totals, { products: 3, units: 6, revenue: 6_000_000 });
        assert.isString(body.generated_at);
        assert.isTrue(body.data.every((row) => typeof row.units === "number" && typeof row.revenue === "number"));
    });

    test("an empty window answers zero totals", async ({ client, assert }) => {
        const admin = await adminUser();
        const response = await client.get("/api/v1/admin/reports/top-products").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as TopProductsBody;
        assert.deepEqual(body.data, []);
        assert.deepEqual(body.totals, { products: 0, units: 0, revenue: 0 });
    });
});
