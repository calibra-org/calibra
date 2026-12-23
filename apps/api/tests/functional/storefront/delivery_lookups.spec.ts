import { test } from "@japa/runner";

import Region from "#models/region";
import ShippingMethod from "#models/shipping_method";
import ShippingZoneMethod from "#models/shipping_zone_method";
import { resetWithFoundation } from "#tests/helpers/cart";
import { configureSlotsForRate, pinSlotClock, tehran, truncateDeliverySlots } from "#tests/helpers/delivery_slots";

test.group("GET /api/v1/storefront/regions/:id/cities", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
    });

    test("lists the province's seeded cities in the request's language", async ({ client, assert }) => {
        const tehranProvince = await Region.findByOrFail("code", "IR-24");
        const fa = await client.get(`/api/v1/storefront/regions/${tehranProvince.id}/cities`).header("Accept-Language", "fa");
        fa.assertStatus(200);
        fa.assertAgainstApiSpec();
        const names = (fa.body().data as Array<{ name: string; code: string }>).map((row) => row.name);
        assert.isAbove(names.length, 5);
        assert.include(names, "تهران");
        assert.isTrue((fa.body().data as Array<{ code: string }>).every((row) => row.code.startsWith("IR-24-")));
        assert.equal(names[0], "تهران", "the province capital is listed first");
        const rest = names.slice(1);
        assert.deepEqual(rest, [...rest].sort(new Intl.Collator("fa").compare));
        assert.isFalse(
            names.some((name) => /[0-9]$/.test(name)),
            "numbered municipal zones are not cities",
        );

        /** English names come from Wikidata where known; the rest fall back to Persian. */
        const en = await client.get(`/api/v1/storefront/regions/${tehranProvince.id}/cities`).header("Accept-Language", "en");
        assert.lengthOf(en.body().data, names.length);
        assert.equal(en.body().data[0].name, "Tehran");
    });

    test("Khuzestan lists Ahvaz once, without its municipal zones", async ({ client, assert }) => {
        const khuzestan = await Region.findByOrFail("code", "IR-07");
        const response = await client.get(`/api/v1/storefront/regions/${khuzestan.id}/cities`).header("Accept-Language", "fa");
        response.assertStatus(200);
        const names = (response.body().data as Array<{ name: string }>).map((row) => row.name);
        assert.equal(names[0], "اهواز");
        assert.lengthOf(
            names.filter((name) => name.startsWith("اهواز")),
            1,
        );
    });

    test("lists every city once with its province, in the same order as the province's own list", async ({ client, assert }) => {
        const tehranProvince = await Region.findByOrFail("code", "IR-24");
        const all = await client.get("/api/v1/storefront/regions/cities").header("Accept-Language", "fa");
        all.assertStatus(200);
        all.assertAgainstApiSpec();
        const rows = all.body().data as Array<{ id: number; region_id: number; name: string }>;
        assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
        const own = await client.get(`/api/v1/storefront/regions/${tehranProvince.id}/cities`).header("Accept-Language", "fa");
        assert.deepEqual(
            rows.filter((row) => row.region_id === Number(tehranProvince.id)).map((row) => row.name),
            (own.body().data as Array<{ name: string }>).map((row) => row.name),
        );
    });

    test("an unknown province answers an empty list", async ({ client, assert }) => {
        const response = await client.get("/api/v1/storefront/regions/99999999/cities");
        response.assertStatus(200);
        assert.deepEqual(response.body().data, []);
    });
});

test.group("GET /api/v1/storefront/shipping-estimate", (group) => {
    let restoreClock: () => void = () => {};
    group.each.setup(async () => {
        await truncateDeliverySlots();
        await resetWithFoundation();
        restoreClock = pinSlotClock(tehran("2026-12-05T08:00"));
    });
    group.each.teardown(() => restoreClock());

    test("returns the province's rates, the cheapest cost and the earliest slot", async ({ client, assert }) => {
        const province = await Region.findByOrFail("code", "IR-24");
        const pishtaz = await ShippingMethod.findByOrFail("code", "post_pishtaz");
        const rate = await ShippingZoneMethod.query().where("method_id", Number(pishtaz.id)).firstOrFail();
        await configureSlotsForRate(Number(rate.id), { leadTimeMinutes: 120 });

        const response = await client
            .get("/api/v1/storefront/shipping-estimate")
            .qs({ region_id: Number(province.id), amount: 1_000_000 });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.isTrue(data.available);
        assert.equal(data.min_cost, 350_000);
        const withSlots = data.rates.find((r: { method_code: string }) => r.method_code === "post_pishtaz");
        assert.isTrue(withSlots.has_delivery_slots);
        /** 08:00 + 2h lead time → the 09:00 window is too soon; 13:00 is the first. */
        assert.deepEqual(withSlots.earliest_slot, { date: "2026-12-05", starts_at: "13:00", ends_at: "17:00" });
        const without = data.rates.find((r: { method_code: string }) => r.method_code === "tipax");
        assert.isFalse(without.has_delivery_slots);
        assert.isNull(without.earliest_slot);
        assert.notInclude(
            data.rates.map((r: { method_code: string }) => r.method_code),
            "free_shipping",
        );
    });

    test("a large enough amount unlocks free shipping", async ({ client, assert }) => {
        const province = await Region.findByOrFail("code", "IR-24");
        const response = await client
            .get("/api/v1/storefront/shipping-estimate")
            .qs({ region_id: Number(province.id), amount: 60_000_000 });
        assert.equal(response.body().data.min_cost, 0);
    });

    test("region_id is required", async ({ client }) => {
        const response = await client.get("/api/v1/storefront/shipping-estimate");
        response.assertStatus(422);
    });
});
