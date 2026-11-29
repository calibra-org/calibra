import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import Region from "#models/region";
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
    total: number;
}

/** A cart with one product, shipping to Tehran, with the `post_pishtaz` rate (500,000) selected. */
async function cartWithRate(client: ApiClient): Promise<{ token: string; rate: Rate; rates: Rate[]; productId: number }> {
    const product = await createTaxableProduct({ regularPrice: 5_000_000 });
    const tehranProvince = await Region.findByOrFail("code", "IR-24");
    const seeded = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
    const token = tokenFrom(seeded);
    const withAddress = await client
        .post("/api/v1/cart/customer")
        .cookie("cart_token", token)
        .json({ country: "IR", region_id: Number(tehranProvince.id), postcode: "1965843311" });
    const rates = withAddress.body().data.shipping_rates as Rate[];
    const rate = rates.find((r) => r.method_code === "post_pishtaz")!;
    await client.post("/api/v1/cart/shipping-rate").cookie("cart_token", token).json({ shipping_zone_method_id: rate.id });
    return { token, rate, rates, productId: Number(product.id) };
}

test.group("cart delivery slots", (group) => {
    let restoreClock: () => void = () => {};
    group.each.setup(async () => {
        await truncateDeliverySlots();
        await resetPhase05();
        /** Saturday 2026-12-05, 08:00 Tehran. */
        restoreClock = pinSlotClock(tehran("2026-12-05T08:00"));
    });
    group.each.teardown(() => restoreClock());

    test("a method without time slots reports enabled: false and the cart needs none", async ({ client, assert }) => {
        const { token } = await cartWithRate(client);
        const response = await client.get("/api/v1/cart/delivery-slots").cookie("cart_token", token);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.isFalse(response.body().data.enabled);
        assert.deepEqual(response.body().data.days, []);
        const cart = await client.get("/api/v1/cart").cookie("cart_token", token);
        assert.isFalse(cart.body().data.delivery_slot.required);
    });

    test("lists the calendar from today in Tehran with closed dates and weekday gaps", async ({ client, assert }) => {
        const { token, rate } = await cartWithRate(client);
        /** No Friday (5) deliveries; Monday 2026-12-07 is a holiday. */
        await configureSlotsForRate(rate.id, { deliveryDays: [1, 2, 3, 4, 6, 7], closedDates: ["2026-12-07"] });

        const response = await client.get("/api/v1/cart/delivery-slots").cookie("cart_token", token);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.isTrue(data.enabled);
        assert.equal(data.timezone, "Asia/Tehran");
        assert.lengthOf(data.days, 7);
        assert.equal(data.days[0].date, "2026-12-05");
        const byDate = new Map(data.days.map((d: { date: string }) => [d.date, d]));
        assert.equal((byDate.get("2026-12-07") as { reason: string }).reason, "closed");
        assert.equal((byDate.get("2026-12-11") as { reason: string }).reason, "no_delivery");
        assert.isTrue((byDate.get("2026-12-06") as { available: boolean }).available);

        const cart = await client.get("/api/v1/cart").cookie("cart_token", token);
        assert.isTrue(cart.body().data.delivery_slot.required);
        assert.isNull(cart.body().data.delivery_slot.selected);
    });

    test("cutoff and lead time are judged on Tehran time", async ({ client, assert }) => {
        restoreClock();
        /** 12:30 Tehran is 09:00 UTC. */
        restoreClock = pinSlotClock(tehran("2026-12-05T12:30"));
        const { token, rate } = await cartWithRate(client);
        await configureSlotsForRate(rate.id, { sameDayCutoff: "12:00" });
        const response = await client.get("/api/v1/cart/delivery-slots").cookie("cart_token", token);
        const [today, tomorrow] = response.body().data.days;
        assert.isFalse(today.available);
        assert.equal(today.reason, "cutoff");
        assert.isTrue(tomorrow.available);

        restoreClock();
        restoreClock = pinSlotClock(tehran("2026-12-05T11:30"));
        const early = await client.get("/api/v1/cart/delivery-slots").cookie("cart_token", token);
        const windows = early.body().data.days[0].windows as Array<{
            starts_at: string;
            available: boolean;
            reason: string | null;
        }>;
        assert.deepEqual(
            windows.map((w) => [w.starts_at, w.reason]),
            [
                ["09:00", "too_soon"],
                ["13:00", null],
                ["17:00", null],
            ],
        );
    });

    test("capacity counts placed orders but not drafts or cancelled ones", async ({ client, assert }) => {
        const { token, rate, productId } = await cartWithRate(client);
        const { windows } = await configureSlotsForRate(rate.id, { capacity: 2 });
        const capped = windows[1]!;
        const book = async (status: string) => {
            const order = await makeDraftOrder({ productId, quantity: 1, price: 1_000 });
            await bookSlot(Number(order.id), status, "2026-12-06", Number(capped.id));
        };
        await book("processing");
        await book("draft");
        await book("cancelled");

        const first = await client.get("/api/v1/cart/delivery-slots").cookie("cart_token", token);
        const sunday = first.body().data.days.find((d: { date: string }) => d.date === "2026-12-06");
        const window = sunday.windows.find((w: { id: number }) => w.id === Number(capped.id));
        assert.isTrue(window.available);
        assert.equal(window.remaining, 1);

        await book("on_hold");
        const second = await client.get("/api/v1/cart/delivery-slots").cookie("cart_token", token);
        const full = second
            .body()
            .data.days.find((d: { date: string }) => d.date === "2026-12-06")
            .windows.find((w: { id: number }) => w.id === Number(capped.id));
        assert.isFalse(full.available);
        assert.equal(full.reason, "full");

        const refused = await client
            .post("/api/v1/cart/delivery-slot")
            .cookie("cart_token", token)
            .json({ date: "2026-12-06", window_id: Number(capped.id) });
        refused.assertStatus(422);
        assert.equal(refused.body().errors[0].code, "E_DELIVERY_SLOT_UNAVAILABLE");
        assert.equal(refused.body().errors[0].reason, "full");
    });

    test("picking a slot adds day + window surcharge to the shipping total", async ({ client, assert }) => {
        const { token, rate } = await cartWithRate(client);
        /** Sunday (7) costs 40,000 extra; the evening window 150,000. */
        const { windows } = await configureSlotsForRate(rate.id, { daySurcharges: { "7": 40_000 } });
        const before = await client.get("/api/v1/cart").cookie("cart_token", token);
        const baseShipping = before.body().data.totals.shipping_total as number;

        const response = await client
            .post("/api/v1/cart/delivery-slot")
            .cookie("cart_token", token)
            .json({ date: "2026-12-06", window_id: Number(windows[2]!.id) });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.deepEqual(data.delivery_slot.selected, {
            date: "2026-12-06",
            window_id: Number(windows[2]!.id),
            starts_at: "17:00",
            ends_at: "22:00",
            surcharge: 190_000,
        });
        assert.equal(data.totals.shipping_total, baseShipping + 190_000);
        /** The rate card keeps showing the method's own price. */
        assert.equal(data.shipping_rates.find((r: Rate) => r.id === rate.id).total, rate.total);
    });

    test("a closed or unknown slot is refused; without a rate it is E_SHIPPING_RATE_REQUIRED", async ({ client, assert }) => {
        const { token, rate } = await cartWithRate(client);
        const { windows } = await configureSlotsForRate(rate.id, { closedDates: ["2026-12-06"] });
        const closed = await client
            .post("/api/v1/cart/delivery-slot")
            .cookie("cart_token", token)
            .json({ date: "2026-12-06", window_id: Number(windows[0]!.id) });
        closed.assertStatus(422);
        assert.equal(closed.body().errors[0].reason, "closed");

        const outOfRange = await client
            .post("/api/v1/cart/delivery-slot")
            .cookie("cart_token", token)
            .json({ date: "2027-03-01", window_id: Number(windows[0]!.id) });
        outOfRange.assertStatus(422);

        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const fresh = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
        const noRate = await client
            .post("/api/v1/cart/delivery-slot")
            .cookie("cart_token", tokenFrom(fresh))
            .json({ date: "2026-12-06", window_id: Number(windows[0]!.id) });
        noRate.assertStatus(422);
        assert.equal(noRate.body().errors[0].code, "E_SHIPPING_RATE_REQUIRED");
    });

    test("switching to another shipping rate drops the picked slot", async ({ client, assert }) => {
        const { token, rate, rates } = await cartWithRate(client);
        const { windows } = await configureSlotsForRate(rate.id);
        await client
            .post("/api/v1/cart/delivery-slot")
            .cookie("cart_token", token)
            .json({ date: "2026-12-06", window_id: Number(windows[0]!.id) });
        const other = rates.find((r) => r.method_code === "tipax")!;
        const switched = await client
            .post("/api/v1/cart/shipping-rate")
            .cookie("cart_token", token)
            .json({ shipping_zone_method_id: other.id });
        assert.isNull(switched.body().data.delivery_slot.selected);
        assert.isFalse(switched.body().data.delivery_slot.required);
    });
});
