import { test } from "@japa/runner";

import { OrderStatus } from "#enums/order_status";
import Customer from "#models/customer";
import OrderAddress from "#models/order_address";
import PaymentGateway from "#models/payment_gateway";
import User from "#models/user";
import { createTaxableProduct } from "#tests/helpers/cart";
import { iranRegionId, makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";

/**
 * A shopper who signs in with an SMS code has a customer row with only a phone. Placing an order
 * fills the blank name (and the login's missing email) from the checkout recipient, without ever
 * overwriting what is already on file; `customers:backfill-names` does the same for older orders.
 */

async function otpShopper(names: { first: string; last: string } = { first: "", last: "" }) {
    const user = await User.create({ phone: "09364521753", passwordHash: "Passw0rd1!", role: "customer", locale: "fa" });
    const customer = await Customer.create({
        userId: user.id,
        firstName: names.first,
        lastName: names.last,
        phone: "+989364521753",
        countryDefault: "IR",
    });
    return { user, customer };
}

// oxlint-disable-next-line typescript/no-explicit-any -- the Japa api client type isn't exported in a usable form; same pattern as checkout_submit.spec.ts.
async function submitAs(client: any, user: User, email: string) {
    const product = await createTaxableProduct({ regularPrice: 1_000_000 });
    const regionId = await iranRegionId();
    const gateway = await PaymentGateway.findByOrFail("code", "cod");
    const seeded = await client
        .post("/api/v1/cart/items")
        .withGuard("api")
        .loginAs(user)
        .json({ product_id: Number(product.id), quantity: 1 });
    seeded.assertStatus(200);
    await client
        .post("/api/v1/cart/customer")
        .withGuard("api")
        .loginAs(user)
        .json({ country: "IR", region_id: regionId, postcode: "1234567890" });
    const draft = await client
        .put("/api/v1/checkout")
        .withGuard("api")
        .loginAs(user)
        .json({
            billing_address: {
                first_name: "محمد علی",
                last_name: "شهبازی",
                address_line_1: "Vali-Asr 1",
                city: "Tehran",
                country: "IR",
                region_id: regionId,
                postcode: "1234567890",
                phone: "09364521753",
                email,
            },
            payment_gateway_id: Number(gateway.id),
        });
    draft.assertStatus(200);
    return client.post("/api/v1/checkout/submit").withGuard("api").loginAs(user).header("Idempotency-Key", `backfill-${email}`);
}

test.group("checkout fills a nameless customer's profile", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("blank name and email are filled from the checkout recipient", async ({ client, assert }) => {
        const { user, customer } = await otpShopper();

        const submit = await submitAs(client, user, "shopper@example.test");
        submit.assertStatus(200);
        submit.assertAgainstApiSpec();
        assert.equal(submit.body().data.customer_id, Number(customer.id));

        await customer.refresh();
        await user.refresh();
        assert.equal(customer.firstName, "محمد علی");
        assert.equal(customer.lastName, "شهبازی");
        assert.equal(user.email, "shopper@example.test");
    });

    test("an existing name and email are never overwritten", async ({ client, assert }) => {
        const { user, customer } = await otpShopper({ first: "Sara", last: "" });
        user.email = "kept@example.test";
        await user.save();

        const submit = await submitAs(client, user, "other@example.test");
        submit.assertStatus(200);

        await customer.refresh();
        await user.refresh();
        assert.equal(customer.firstName, "Sara");
        assert.equal(customer.lastName, "شهبازی", "only the blank field is filled");
        assert.equal(user.email, "kept@example.test");
    });
});

test.group("customers:backfill-names", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("fills blank names from the latest placed order and is idempotent", async ({ assert }) => {
        const { customer } = await otpShopper();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const older = await makeDraftOrder({
            customerId: Number(customer.id),
            productId: Number(product.id),
            quantity: 1,
            price: 1,
        });
        older.status = OrderStatus.Completed;
        await older.save();
        const newer = await makeDraftOrder({
            customerId: Number(customer.id),
            productId: Number(product.id),
            quantity: 1,
            price: 1,
        });
        newer.status = OrderStatus.OnHold;
        await newer.save();
        for (const [order, first] of [
            [older, "Old"],
            [newer, "New"],
        ] as const) {
            await OrderAddress.create({
                orderId: order.id,
                kind: "billing",
                firstName: first,
                lastName: "Name",
                addressLine1: "x",
                city: "Tehran",
                country: "IR",
            });
        }
        const named = await Customer.create({ firstName: "Kept", lastName: "Person", countryDefault: "IR" });
        const namedOrder = await makeDraftOrder({
            customerId: Number(named.id),
            productId: Number(product.id),
            quantity: 1,
            price: 1,
        });
        namedOrder.status = OrderStatus.OnHold;
        await namedOrder.save();
        await OrderAddress.create({
            orderId: namedOrder.id,
            kind: "billing",
            firstName: "Other",
            lastName: "Name",
            addressLine1: "x",
            city: "Tehran",
            country: "IR",
        });

        const Command = (await import("#commands/customers_backfill_names")).default;
        const { default: ace } = await import("@adonisjs/core/services/ace");
        const first = await ace.create(Command, []);
        await first.exec();
        first.assertSucceeded();

        await customer.refresh();
        await named.refresh();
        assert.equal(customer.firstName, "New");
        assert.equal(customer.lastName, "Name");
        assert.equal(named.firstName, "Kept");

        customer.firstName = "Edited";
        await customer.save();
        const second = await ace.create(Command, []);
        await second.exec();
        second.assertSucceeded();
        await customer.refresh();
        assert.equal(customer.firstName, "Edited", "a re-run never overwrites a name");
    });
});
