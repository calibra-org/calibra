import { test } from "@japa/runner";

import { UserFactory } from "#factories/user_factory";
import Customer from "#models/customer";
import Order from "#models/order";
import OrderAddress from "#models/order_address";
import { createTaxableProduct } from "#tests/helpers/cart";
import { makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";

const URL = "/api/v1/admin/orders/export";

async function adminUser() {
    const admin = await UserFactory.apply("admin").create();
    await Customer.create({ userId: admin.id, firstName: "Admin", lastName: "User", countryDefault: "IR" });
    return admin;
}

/** Parses the CSV body (BOM stripped) into header + rows of cells; good enough for unquoted fixtures. */
function parse(text: string): { header: string[]; rows: string[][] } {
    const lines = text.replace(/^﻿/, "").trimEnd().split("\r\n");
    const [head, ...rest] = lines;
    return { header: (head ?? "").split(","), rows: rest.map((line) => line.split(",")) };
}

async function seedOrders() {
    const product = await createTaxableProduct({ regularPrice: 1_000_000 });
    const a = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 2, price: 1_000_000 });
    const b = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
    await OrderAddress.create({
        orderId: a.id,
        kind: "billing",
        firstName: "سارا",
        lastName: "احمدی",
        city: "تهران",
        country: "IR",
        phone: "+989121234567",
        addressLine1: "خیابان آزادی",
    } as never);
    await Order.query().where("id", Number(a.id)).update({ status: "processing" });
    return { a, b };
}

test.group("GET /api/v1/admin/orders/export", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("requires authentication", async ({ client }) => {
        const res = await client.get(URL);
        res.assertStatus(401);
    });

    test("requires the admin role", async ({ client }) => {
        const shopper = await UserFactory.create();
        const res = await client.get(URL).loginAs(shopper);
        res.assertStatus(403);
    });

    test("streams every filtered order as a UTF-8 CSV with a BOM", async ({ client, assert }) => {
        const admin = await adminUser();
        await seedOrders();
        const res = await client.get(URL).header("accept-language", "fa").loginAs(admin);
        res.assertStatus(200);
        /** No `assertAgainstApiSpec()`: the OpenAPI assertion plugin only validates JSON bodies (a
         * `text/csv` body parses to `{}`), so the contract is pinned through the headers below —
         * the same approach as the coupons CSV export spec. */
        assert.match(res.header("content-type") ?? "", /^text\/csv/);
        assert.match(res.header("content-disposition") ?? "", /attachment; filename="orders-\d{8}-\d{4}\.csv"/);
        assert.equal(res.header("x-export-total"), "2");
        assert.equal(res.header("x-export-truncated"), "false");
        const text = res.text();
        assert.isTrue(text.startsWith("﻿"));
        const { header, rows } = parse(text);
        assert.equal(header[0], "order_number");
        assert.lengthOf(rows, 2);
        const sara = rows.find((row) => row.includes("سارا احمدی"));
        assert.exists(sara);
        assert.include(sara as string[], "در حال پردازش");
        assert.include(sara as string[], "تهران");
    });

    test("applies the list's filter grammar (status) and ignores paging", async ({ client, assert }) => {
        const admin = await adminUser();
        await seedOrders();
        const res = await client
            .get(URL)
            .qs({ "filter[]": "status:eq:processing", page: 2, limit: 1 })
            .header("accept-language", "en")
            .loginAs(admin);
        res.assertStatus(200);
        const { rows } = parse(res.text());
        assert.lengthOf(rows, 1);
        assert.include(rows[0] as string[], "Processing");
    });

    test("rejects unknown query keys like the list endpoint", async ({ client }) => {
        const admin = await adminUser();
        const res = await client.get(URL).qs({ nope: "1" }).loginAs(admin);
        res.assertStatus(422);
    });

    test("does not shadow the order detail route", async ({ client }) => {
        const admin = await adminUser();
        const { a } = await seedOrders();
        const res = await client.get(`/api/v1/admin/orders/${a.id}`).loginAs(admin);
        res.assertStatus(200);
    });
});
