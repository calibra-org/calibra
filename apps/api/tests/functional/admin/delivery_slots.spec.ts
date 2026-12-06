import { test } from "@japa/runner";

import { UserFactory } from "#factories/user_factory";
import AdminAuditLog from "#models/admin_audit_log";
import Customer from "#models/customer";
import DeliverySlotWindow from "#models/delivery_slot_window";
import ShippingMethod from "#models/shipping_method";
import ShippingZoneMethod from "#models/shipping_zone_method";
import { createTaxableProduct } from "#tests/helpers/cart";
import { bookSlot, configureSlotsForRate, truncateDeliverySlots } from "#tests/helpers/delivery_slots";
import { makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";

async function adminUser() {
    const admin = await UserFactory.apply("owner").create();
    await Customer.create({ userId: admin.id, firstName: "Admin", lastName: "User", countryDefault: "IR" });
    return admin;
}

async function pishtaz(): Promise<ShippingMethod> {
    return ShippingMethod.findByOrFail("code", "post_pishtaz");
}

const CALENDAR = {
    enabled: true,
    delivery_days: [6, 7, 1, 2, 3],
    lead_time_minutes: 90,
    same_day_cutoff: "11:00",
    days_ahead: 5,
    day_surcharges: { "6": 30_000 },
    closed_dates: ["2026-12-20", "2026-12-17"],
    windows: [
        { starts_at: "09:00", ends_at: "13:00", capacity: 20, surcharge: 0 },
        { starts_at: "17:00", ends_at: "22:00", capacity: null, surcharge: 120_000 },
        { starts_at: "13:00", ends_at: "17:00" },
    ],
};

test.group("/api/v1/admin/shipping-methods/:id/delivery-slots", (group) => {
    group.each.setup(async () => {
        await truncateDeliverySlots();
        await resetPhase05();
    });

    test("unauthenticated → 401, shopper token → 401, unknown method → 404", async ({ client }) => {
        const method = await pishtaz();
        (await client.get(`/api/v1/admin/shipping-methods/${method.id}/delivery-slots`)).assertStatus(401);
        const shopper = await UserFactory.create();
        (await client.get(`/api/v1/admin/shipping-methods/${method.id}/delivery-slots`).loginAs(shopper)).assertStatus(401);
        const admin = await adminUser();
        (await client.get("/api/v1/admin/shipping-methods/999999/delivery-slots").loginAs(admin)).assertStatus(404);
    });

    test("an unconfigured method returns the defaults", async ({ client, assert }) => {
        const admin = await adminUser();
        const method = await pishtaz();
        const response = await client.get(`/api/v1/admin/shipping-methods/${method.id}/delivery-slots`).loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.isFalse(data.configured);
        assert.isFalse(data.enabled);
        assert.deepEqual(data.windows, []);
        assert.equal(data.timezone, "Asia/Tehran");
    });

    test("PUT saves the calendar and keeps windows in the given (drag-and-drop) order", async ({ client, assert }) => {
        const admin = await adminUser();
        const method = await pishtaz();
        const response = await client
            .put(`/api/v1/admin/shipping-methods/${method.id}/delivery-slots`)
            .loginAs(admin)
            .json(CALENDAR);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.isTrue(data.configured);
        assert.isTrue(data.enabled);
        assert.deepEqual(data.delivery_days, [1, 2, 3, 6, 7]);
        assert.deepEqual(data.closed_dates, ["2026-12-17", "2026-12-20"]);
        assert.deepEqual(data.day_surcharges, { "6": 30_000 });
        assert.equal(data.same_day_cutoff, "11:00");
        assert.deepEqual(
            data.windows.map((w: { starts_at: string; position: number }) => [w.starts_at, w.position]),
            [
                ["09:00", 0],
                ["17:00", 1],
                ["13:00", 2],
            ],
        );
        assert.equal(data.windows[1].surcharge, 120_000);
        assert.isNull(data.windows[2].capacity);
        assert.equal((await AdminAuditLog.query().where("action", "shipping_methods.delivery_slots.update")).length, 1);
    });

    test("windows with an id are updated in place, missing ones are deleted", async ({ client, assert }) => {
        const admin = await adminUser();
        const method = await pishtaz();
        const saved = await client
            .put(`/api/v1/admin/shipping-methods/${method.id}/delivery-slots`)
            .loginAs(admin)
            .json(CALENDAR);
        const [morning, evening] = saved.body().data.windows as Array<{ id: number }>;
        const response = await client
            .put(`/api/v1/admin/shipping-methods/${method.id}/delivery-slots`)
            .loginAs(admin)
            .json({
                ...CALENDAR,
                windows: [
                    { id: evening!.id, starts_at: "18:00", ends_at: "22:00", surcharge: 90_000 },
                    { id: morning!.id, starts_at: "09:00", ends_at: "13:00", capacity: 10 },
                ],
            });
        response.assertStatus(200);
        const windows = response.body().data.windows as Array<{ id: number; starts_at: string; capacity: number | null }>;
        assert.deepEqual(
            windows.map((w) => w.id),
            [evening!.id, morning!.id],
        );
        assert.equal(windows[0]!.starts_at, "18:00");
        assert.equal(windows[1]!.capacity, 10);
        assert.equal((await DeliverySlotWindow.query().where("shipping_method_id", Number(method.id))).length, 2);
    });

    test("an unchanged save writes nothing (no second audit row)", async ({ client, assert }) => {
        const admin = await adminUser();
        const method = await pishtaz();
        const first = await client
            .put(`/api/v1/admin/shipping-methods/${method.id}/delivery-slots`)
            .loginAs(admin)
            .json(CALENDAR);
        const ids = (first.body().data.windows as Array<{ id: number }>).map((w) => w.id);
        const same = {
            ...CALENDAR,
            windows: CALENDAR.windows.map((w, i) => ({ capacity: null, surcharge: 0, ...w, id: ids[i] })),
        };
        const again = await client.put(`/api/v1/admin/shipping-methods/${method.id}/delivery-slots`).loginAs(admin).json(same);
        again.assertStatus(200);
        assert.equal((await AdminAuditLog.query().where("action", "shipping_methods.delivery_slots.update")).length, 1);
    });

    test("overlapping or inverted windows and an empty enabled calendar are 422", async ({ client, assert }) => {
        const admin = await adminUser();
        const method = await pishtaz();
        const url = `/api/v1/admin/shipping-methods/${method.id}/delivery-slots`;
        const overlap = await client
            .put(url)
            .loginAs(admin)
            .header("Accept-Language", "en")
            .json({
                ...CALENDAR,
                windows: [
                    { starts_at: "09:00", ends_at: "14:00" },
                    { starts_at: "13:00", ends_at: "17:00" },
                ],
            });
        overlap.assertStatus(422);
        assert.equal(overlap.body().errors[0].rule, "delivery_slots.window_overlap");

        const inverted = await client
            .put(url)
            .loginAs(admin)
            .json({ ...CALENDAR, windows: [{ starts_at: "17:00", ends_at: "09:00" }] });
        inverted.assertStatus(422);
        assert.equal(inverted.body().errors[0].rule, "delivery_slots.window_order");

        const empty = await client
            .put(url)
            .loginAs(admin)
            .json({ ...CALENDAR, windows: [] });
        empty.assertStatus(422);
        assert.equal(empty.body().errors[0].rule, "delivery_slots.windows_required");

        const badClock = await client
            .put(url)
            .loginAs(admin)
            .json({ ...CALENDAR, same_day_cutoff: "25:00" });
        badClock.assertStatus(422);
    });
});

test.group("admin orders — delivery slot", (group) => {
    group.each.setup(async () => {
        await truncateDeliverySlots();
        await resetPhase05();
    });

    test("orders carry their delivery slot and filter by delivery date", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 500_000 });
        const method = await pishtaz();
        const rate = await ShippingZoneMethod.query().where("method_id", Number(method.id)).firstOrFail();
        const { windows } = await configureSlotsForRate(Number(rate.id));
        const onSunday = await makeDraftOrder({ productId: Number(product.id), quantity: 1, price: 500_000 });
        const onMonday = await makeDraftOrder({ productId: Number(product.id), quantity: 1, price: 500_000 });
        await bookSlot(Number(onSunday.id), "processing", "2026-12-06", Number(windows[0]!.id));
        await bookSlot(Number(onMonday.id), "processing", "2026-12-07", Number(windows[2]!.id));

        const filtered = await client
            .get("/api/v1/admin/orders")
            .qs({ "filter[]": "delivery_slot_date:eq:2026-12-06" })
            .loginAs(admin);
        filtered.assertStatus(200);
        filtered.assertAgainstApiSpec();
        const rows = filtered.body().data as Array<{ id: number; delivery_slot: { date: string; starts_at: string } | null }>;
        assert.deepEqual(
            rows.map((row) => row.id),
            [Number(onSunday.id)],
        );
        assert.equal(rows[0]!.delivery_slot!.date, "2026-12-06");
        assert.equal(rows[0]!.delivery_slot!.starts_at, "09:00");

        const detail = await client.get(`/api/v1/admin/orders/${onMonday.id}`).loginAs(admin);
        detail.assertStatus(200);
        detail.assertAgainstApiSpec();
        assert.equal(detail.body().data.delivery_slot.ends_at, "22:00");
    });
});
