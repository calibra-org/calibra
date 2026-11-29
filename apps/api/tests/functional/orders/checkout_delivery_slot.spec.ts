import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import Customer from "#models/customer";
import CustomerAddress from "#models/customer_address";
import Order from "#models/order";
import PaymentGateway from "#models/payment_gateway";
import Region from "#models/region";
import User from "#models/user";
import { createTaxableProduct } from "#tests/helpers/cart";
import { bookSlot, configureSlotsForRate, pinSlotClock, tehran, truncateDeliverySlots } from "#tests/helpers/delivery_slots";
import { makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";

function tokenFrom(response: { cookie(name: string): { value: unknown } | undefined }): string {
    const cookie = response.cookie("cart_token");
    if (!cookie || typeof cookie.value !== "string") throw new Error("expected cart_token");
    return cookie.value;
}

interface Rate {
    id: number;
    method_code: string;
}

const ADDRESS = {
    first_name: "S",
    last_name: "T",
    address_line_1: "Vali-Asr 1",
    city: "Tehran",
    country: "IR",
    postcode: "1965843311",
    phone: "+989121234567",
    email: "t@example.test",
};

/** Guest cart: product, Tehran address, `post_pishtaz` rate, COD, billing address on the draft. */
async function readyGuestCart(client: ApiClient): Promise<{ token: string; rate: Rate; productId: number }> {
    const product = await createTaxableProduct({ regularPrice: 2_000_000 });
    const region = await Region.findByOrFail("code", "IR-24");
    const gateway = await PaymentGateway.findByOrFail("code", "cod");
    const seeded = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
    const token = tokenFrom(seeded);
    const withAddress = await client
        .post("/api/v1/cart/customer")
        .cookie("cart_token", token)
        .json({ country: "IR", region_id: Number(region.id), postcode: ADDRESS.postcode });
    const rate = (withAddress.body().data.shipping_rates as Rate[]).find((r) => r.method_code === "post_pishtaz")!;
    await client.post("/api/v1/cart/shipping-rate").cookie("cart_token", token).json({ shipping_zone_method_id: rate.id });
    await client
        .put("/api/v1/checkout")
        .cookie("cart_token", token)
        .json({ billing_address: { ...ADDRESS, region_id: Number(region.id) }, payment_gateway_id: Number(gateway.id) });
    return { token, rate, productId: Number(product.id) };
}

test.group("checkout with delivery time slots", (group) => {
    let restoreClock: () => void = () => {};
    group.each.setup(async () => {
        await truncateDeliverySlots();
        await resetPhase05();
        restoreClock = pinSlotClock(tehran("2026-12-05T08:00"));
    });
    group.each.teardown(() => restoreClock());

    test("submit without a slot is refused when the method has time slots", async ({ client, assert }) => {
        const { token, rate } = await readyGuestCart(client);
        await configureSlotsForRate(rate.id);
        await client.put("/api/v1/checkout").cookie("cart_token", token).json({});
        const submit = await client
            .post("/api/v1/checkout/submit")
            .cookie("cart_token", token)
            .header("Idempotency-Key", "slot-required");
        submit.assertStatus(422);
        assert.equal(submit.body().errors[0].code, "E_DELIVERY_SLOT_REQUIRED");
    });

    test("the order stores the slot and its surcharge lands in the shipping total", async ({ client, assert }) => {
        const { token, rate } = await readyGuestCart(client);
        const { windows } = await configureSlotsForRate(rate.id, { daySurcharges: { "7": 40_000 } });
        const before = await client.get("/api/v1/cart").cookie("cart_token", token);
        const baseShipping = before.body().data.totals.shipping_total as number;

        await client
            .post("/api/v1/cart/delivery-slot")
            .cookie("cart_token", token)
            .json({ date: "2026-12-06", window_id: Number(windows[2]!.id) });
        await client.put("/api/v1/checkout").cookie("cart_token", token).json({});
        const submit = await client
            .post("/api/v1/checkout/submit")
            .cookie("cart_token", token)
            .header("Idempotency-Key", "slot-ok");
        submit.assertStatus(200);
        submit.assertAgainstApiSpec();
        const order = submit.body().data;
        assert.deepEqual(order.delivery_slot, {
            date: "2026-12-06",
            window_id: Number(windows[2]!.id),
            starts_at: "17:00",
            ends_at: "22:00",
            surcharge: 190_000,
        });
        assert.equal(order.totals.shipping_total, baseShipping + 190_000);
        assert.equal(order.shipping_lines[0].total, baseShipping + 190_000);

        const cart = await client.get("/api/v1/cart").cookie("cart_token", token);
        assert.isNull(cart.body().data.delivery_slot.selected);
    });

    test("a slot that filled up after it was picked fails submit with E_DELIVERY_SLOT_UNAVAILABLE", async ({
        client,
        assert,
    }) => {
        const { token, rate, productId } = await readyGuestCart(client);
        const { windows } = await configureSlotsForRate(rate.id, { capacity: 1 });
        const capped = windows[1]!;
        const picked = await client
            .post("/api/v1/cart/delivery-slot")
            .cookie("cart_token", token)
            .json({ date: "2026-12-06", window_id: Number(capped.id) });
        picked.assertStatus(200);

        /** Someone else books the last seat in the meantime. */
        const other = await makeDraftOrder({ productId, quantity: 1, price: 1_000 });
        await bookSlot(Number(other.id), "processing", "2026-12-06", Number(capped.id));

        await client.put("/api/v1/checkout").cookie("cart_token", token).json({});
        const submit = await client
            .post("/api/v1/checkout/submit")
            .cookie("cart_token", token)
            .header("Idempotency-Key", "slot-stale");
        submit.assertStatus(409);
        assert.equal(submit.body().errors[0].code, "E_DELIVERY_SLOT_UNAVAILABLE");
        assert.equal(submit.body().errors[0].reason, "full");
        const placed = await Order.query().where("idempotency_key", "slot-stale");
        assert.lengthOf(placed, 0);
    });

    test("a slot past the cutoff by submit time is refused", async ({ client, assert }) => {
        const { token, rate } = await readyGuestCart(client);
        const { windows } = await configureSlotsForRate(rate.id, { sameDayCutoff: "12:00" });
        await client
            .post("/api/v1/cart/delivery-slot")
            .cookie("cart_token", token)
            .json({ date: "2026-12-05", window_id: Number(windows[2]!.id) });
        restoreClock();
        restoreClock = pinSlotClock(tehran("2026-12-05T12:05"));
        await client.put("/api/v1/checkout").cookie("cart_token", token).json({});
        const submit = await client
            .post("/api/v1/checkout/submit")
            .cookie("cart_token", token)
            .header("Idempotency-Key", "slot-cutoff");
        submit.assertStatus(409);
        assert.equal(submit.body().errors[0].reason, "cutoff");
    });
});

test.group("checkout ships to a saved address", (group) => {
    group.each.setup(async () => {
        await truncateDeliverySlots();
        await resetPhase05();
    });

    async function shopper(email: string) {
        const user = await User.create({ email, passwordHash: "Passw0rd1!", role: "customer", locale: "fa" });
        const customer = await Customer.create({
            userId: user.id,
            firstName: "S",
            lastName: "T",
            phone: "+989121234567",
            countryDefault: "IR",
        });
        const region = await Region.findByOrFail("code", "IR-24");
        const address = await CustomerAddress.create({
            customerId: customer.id,
            kind: "shipping",
            labelKind: "home",
            firstName: "نرگس",
            lastName: "احمدی",
            addressLine1: "خیابان شریعتی",
            city: "تهران",
            regionId: region.id,
            postcode: "1965843311",
            plaque: "8",
            unit: "2",
            country: "IR",
            phone: "+989351112233",
            isDefault: true,
        });
        return { user, customer, address, region };
    }

    test("shipping_address_id copies the saved address onto the order and stamps last_used_at", async ({ client, assert }) => {
        const { user, address, region } = await shopper("saved-addr@calibra.dev");
        const product = await createTaxableProduct({ regularPrice: 2_000_000 });
        const gateway = await PaymentGateway.findByOrFail("code", "cod");
        await client
            .post("/api/v1/cart/items")
            .withGuard("api")
            .loginAs(user)
            .json({ product_id: Number(product.id), quantity: 1 });
        await client
            .post("/api/v1/cart/customer")
            .withGuard("api")
            .loginAs(user)
            .json({ country: "IR", region_id: Number(region.id), postcode: "1965843311" });

        const draft = await client
            .put("/api/v1/checkout")
            .withGuard("api")
            .loginAs(user)
            .json({
                shipping_address_id: Number(address.id),
                billing_email: "n@example.test",
                payment_gateway_id: Number(gateway.id),
            });
        draft.assertStatus(200);
        draft.assertAgainstApiSpec();
        const body = draft.body().data;
        assert.equal(body.shipping_address.first_name, "نرگس");
        assert.equal(body.shipping_address.plaque, "8");
        assert.equal(body.shipping_address.unit, "2");
        assert.equal(body.billing_address.address_line_1, "خیابان شریعتی");
        assert.equal(body.billing_email, "n@example.test");

        await address.refresh();
        assert.isNotNull(address.lastUsedAt);

        const submit = await client
            .post("/api/v1/checkout/submit")
            .withGuard("api")
            .loginAs(user)
            .header("Idempotency-Key", "saved-1");
        submit.assertStatus(200);
        assert.equal(submit.body().data.shipping_address.phone, "+989351112233");
    });

    test("a typed self-recipient address takes the profile's name + phone; a nameless profile stores the typed name", async ({
        client,
        assert,
    }) => {
        const { user, customer, region } = await shopper("self-checkout@calibra.dev");
        customer.firstName = "";
        customer.lastName = "";
        await customer.save();
        const product = await createTaxableProduct({ regularPrice: 2_000_000 });
        await client
            .post("/api/v1/cart/items")
            .withGuard("api")
            .loginAs(user)
            .json({ product_id: Number(product.id), quantity: 1 });
        const typed = {
            address_line_1: "خیابان ولیعصر",
            city: "تهران",
            region_id: Number(region.id),
            postcode: "1965843311",
            country: "IR",
            recipient_is_self: true,
        };

        const refused = await client.put("/api/v1/checkout").withGuard("api").loginAs(user).json({ shipping_address: typed });
        refused.assertStatus(422);
        assert.equal(refused.body().errors[0].field, "shipping_address.first_name");
        assert.equal(refused.body().errors[0].rule, "self_required");

        const draft = await client
            .put("/api/v1/checkout")
            .withGuard("api")
            .loginAs(user)
            .json({ shipping_address: { ...typed, first_name: "نرگس", last_name: "احمدی" } });
        draft.assertStatus(200);
        draft.assertAgainstApiSpec();
        assert.equal(draft.body().data.shipping_address.first_name, "نرگس");
        assert.equal(draft.body().data.shipping_address.phone, "+989121234567");
        assert.isNull(draft.body().data.shipping_address.plaque);
        await customer.refresh();
        assert.equal(customer.firstName, "نرگس");
        assert.equal(customer.lastName, "احمدی");
    });

    test("a guest can't be a self recipient; other recipients still need their fields", async ({ client, assert }) => {
        const { region } = await shopper("guest-self@calibra.dev");
        const product = await createTaxableProduct({ regularPrice: 2_000_000 });
        const guest = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
        const typed = {
            address_line_1: "خیابان ولیعصر",
            city: "تهران",
            region_id: Number(region.id),
            postcode: "1965843311",
            country: "IR",
        };
        const self = await client
            .put("/api/v1/checkout")
            .cookie("cart_token", tokenFrom(guest))
            .json({ shipping_address: { ...typed, recipient_is_self: true, first_name: "الف", last_name: "ب" } });
        self.assertStatus(422);
        assert.equal(self.body().errors[0].rule, "self_guest");

        const missing = await client
            .put("/api/v1/checkout")
            .cookie("cart_token", tokenFrom(guest))
            .json({ shipping_address: typed });
        missing.assertStatus(422);
        const fields = (missing.body().errors as Array<{ field: string }>).map((error) => error.field);
        assert.include(fields, "shipping_address.first_name");
        assert.include(fields, "shipping_address.phone");
    });

    test("another shopper's address id (or a guest cart) answers 404", async ({ client, assert }) => {
        const { address } = await shopper("owner-addr@calibra.dev");
        const { user: intruder, region } = await shopper("intruder-addr@calibra.dev");
        const product = await createTaxableProduct({ regularPrice: 2_000_000 });
        await client
            .post("/api/v1/cart/items")
            .withGuard("api")
            .loginAs(intruder)
            .json({ product_id: Number(product.id), quantity: 1 });
        await client
            .post("/api/v1/cart/customer")
            .withGuard("api")
            .loginAs(intruder)
            .json({ country: "IR", region_id: Number(region.id), postcode: "1965843311" });
        const stolen = await client
            .put("/api/v1/checkout")
            .withGuard("api")
            .loginAs(intruder)
            .json({ shipping_address_id: Number(address.id) });
        stolen.assertStatus(404);
        assert.equal(stolen.body().errors[0].code, "E_ADDRESS_NOT_FOUND");

        const guest = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
        const guestTry = await client
            .put("/api/v1/checkout")
            .cookie("cart_token", tokenFrom(guest))
            .json({ shipping_address_id: Number(address.id) });
        guestTry.assertStatus(404);
    });

    test("the address list puts the default first, then the most recently used", async ({ client, assert }) => {
        const { user, customer, address, region } = await shopper("ordering-addr@calibra.dev");
        const older = await CustomerAddress.create({
            customerId: customer.id,
            kind: "shipping",
            firstName: "A",
            lastName: "B",
            addressLine1: "قدیمی",
            city: "تهران",
            regionId: region.id,
            postcode: "1965843311",
            country: "IR",
            phone: "+989121234567",
            isDefault: false,
        });
        const recent = await CustomerAddress.create({
            customerId: customer.id,
            kind: "shipping",
            firstName: "A",
            lastName: "B",
            addressLine1: "اخیر",
            city: "تهران",
            regionId: region.id,
            postcode: "1965843311",
            country: "IR",
            phone: "+989121234567",
            isDefault: false,
        });
        const product = await createTaxableProduct({ regularPrice: 2_000_000 });
        await client
            .post("/api/v1/cart/items")
            .withGuard("api")
            .loginAs(user)
            .json({ product_id: Number(product.id), quantity: 1 });
        await client
            .put("/api/v1/checkout")
            .withGuard("api")
            .loginAs(user)
            .json({ shipping_address_id: Number(recent.id) });

        const list = await client.get("/api/v1/account/addresses").withGuard("api").loginAs(user);
        const ids = (list.body().data as Array<{ id: number }>).map((row) => Number(row.id));
        assert.deepEqual(ids, [Number(address.id), Number(recent.id), Number(older.id)]);
    });
});
