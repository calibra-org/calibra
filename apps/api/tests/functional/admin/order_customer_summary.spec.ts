import { test } from "@japa/runner";

import { OrderStatus } from "#enums/order_status";
import { UserFactory } from "#factories/user_factory";
import Customer from "#models/customer";
import OrderAddress from "#models/order_address";
import User from "#models/user";
import { createTaxableProduct } from "#tests/helpers/cart";
import { makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";

/**
 * Who placed an order, as the admin order list and detail report it. A shopper who signed in with
 * an SMS code has a customer row with no name and a login with only a phone; the admin must still
 * see them as a customer (never a guest) and get the phone to fall back to.
 */

async function adminUser() {
    const admin = await UserFactory.apply("owner").create();
    await Customer.create({ userId: admin.id, firstName: "Admin", lastName: "User", countryDefault: "IR" });
    return admin;
}

/** An SMS-code shopper: the login has only a phone, the customer row has no name and no phone. */
async function otpShopper() {
    const user = await User.create({ phone: "09364521753", passwordHash: "Passw0rd1!", role: "customer", locale: "fa" });
    const customer = await Customer.create({ userId: user.id, firstName: "", lastName: "", countryDefault: "IR" });
    return { user, customer };
}

async function placedOrder(customerId: number | null, recipient: { first: string; last: string } | null) {
    const product = await createTaxableProduct({ regularPrice: 1_000_000 });
    const order = await makeDraftOrder({ customerId, productId: Number(product.id), quantity: 1, price: 1_000_000 });
    order.status = OrderStatus.OnHold;
    await order.save();
    if (recipient !== null) {
        await OrderAddress.create({
            orderId: order.id,
            kind: "billing",
            firstName: recipient.first,
            lastName: recipient.last,
            addressLine1: "Vali-Asr 1",
            city: "Tehran",
            country: "IR",
            phone: "09364521753",
        });
    }
    return order;
}

interface ListRow {
    id: number;
    is_guest: boolean;
    customer_id: number | null;
    customer_name: string;
    billing_phone: string | null;
    shipping_city: string | null;
    customer: { id: number; first_name: string; last_name: string; phone: string | null; email: string | null } | null;
}

test.group("GET /api/v1/admin/orders (customer summary)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("a signed-in shopper with no name is a customer with a phone, not a guest", async ({ client, assert }) => {
        const admin = await adminUser();
        const { customer } = await otpShopper();
        const linked = await placedOrder(Number(customer.id), { first: "محمد علی", last: "شهبازی" });
        const guest = await placedOrder(null, null);

        const res = await client.get("/api/v1/admin/orders").qs({ limit: 50 }).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const rows = res.body().data as ListRow[];

        const linkedRow = rows.find((row) => row.id === Number(linked.id));
        assert.isDefined(linkedRow);
        assert.isFalse(linkedRow!.is_guest);
        assert.equal(linkedRow!.customer_id, Number(customer.id));
        assert.equal(linkedRow!.customer_name, "محمد علی شهبازی");
        assert.equal(linkedRow!.billing_phone, "09364521753");
        assert.equal(linkedRow!.shipping_city, "Tehran");
        assert.deepInclude(linkedRow!.customer!, { id: Number(customer.id), first_name: "", phone: "09364521753", email: null });

        const guestRow = rows.find((row) => row.id === Number(guest.id));
        assert.isDefined(guestRow);
        assert.isTrue(guestRow!.is_guest);
        assert.isNull(guestRow!.customer);
        assert.equal(guestRow!.customer_name, "");
    });

    test("requires authentication", async ({ client }) => {
        const res = await client.get("/api/v1/admin/orders");
        res.assertStatus(401);
    });
});

test.group("GET /api/v1/admin/orders/:id (customer summary)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("carries is_guest, the customer's phone from the login, and a line image slot", async ({ client, assert }) => {
        const admin = await adminUser();
        const { customer } = await otpShopper();
        const order = await placedOrder(Number(customer.id), null);

        const res = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body().data;
        assert.isFalse(body.is_guest);
        assert.equal(body.customer.id, Number(customer.id));
        assert.equal(body.customer.phone, "09364521753");
        assert.isTrue(body.customer.has_account);
        assert.property(body.line_items[0], "image_url");
    });

    test("a guest checkout has is_guest and no customer", async ({ client, assert }) => {
        const admin = await adminUser();
        const order = await placedOrder(null, { first: "Sara", last: "T" });

        const res = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isTrue(res.body().data.is_guest);
        assert.isNull(res.body().data.customer);
    });

    test("requires admin role", async ({ client }) => {
        const { user, customer } = await otpShopper();
        const order = await placedOrder(Number(customer.id), null);
        const res = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(user);
        res.assertStatus(401);
    });
});
