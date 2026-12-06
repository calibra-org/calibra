import { test } from "@japa/runner";

import Customer from "#models/customer";
import ShippingMethod from "#models/shipping_method";
import ShippingZone from "#models/shipping_zone";
import ShippingZoneLocation from "#models/shipping_zone_location";
import ShippingZoneMethod from "#models/shipping_zone_method";
import type User from "#models/user";
import { makeUser } from "#tests/helpers/members";
import { truncateAndCleanup } from "#tests/helpers/truncate";

async function createUser(role: "owner" | "customer"): Promise<User> {
    const user = await makeUser({ email: `${role}-zones@raayti.dev`, passwordHash: "Passw0rd1!", role, locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "S", lastName: "Z", countryDefault: "IR" });
    return user;
}

test.group("/api/v1/admin/shipping-zones", (group) => {
    let admin: User;
    let fallback: ShippingZone;

    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        admin = await createUser("owner");
        fallback = await ShippingZone.create({ name: "Everywhere else", isFallback: true });
        return cleanup;
    });

    test("unauthenticated → 401, non-admin → 403", async ({ client }) => {
        (await client.get("/api/v1/admin/shipping-zones")).assertStatus(401);
        const customer = await createUser("customer");
        const response = await client.get("/api/v1/admin/shipping-zones").withGuard("api").loginAs(customer);
        response.assertStatus(403);
    });

    test("index lists zones with locations and method counts, fallback last", async ({ client, assert }) => {
        const tehran = await ShippingZone.create({ name: "Tehran", isFallback: false });
        await ShippingZoneLocation.create({ zoneId: tehran.id, type: "state", code: "IR-24" });
        const method = await ShippingMethod.create({ code: "flat_rate", titleDefault: "Flat" });
        await ShippingZoneMethod.create({ zoneId: tehran.id, methodId: method.id, settings: {} });

        const response = await client.get("/api/v1/admin/shipping-zones").withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const rows = response.body().data as Array<{ name: string; locations: unknown[]; method_count: number }>;
        assert.deepEqual(
            rows.map((r) => r.name),
            ["Tehran", "Everywhere else"],
        );
        assert.equal(rows[0]!.method_count, 1);
        assert.deepInclude(rows[0]!.locations[0] as object, { type: "state", code: "IR-24" });
    });

    test("store canonicalises and de-duplicates locations", async ({ client, assert }) => {
        const response = await client
            .post("/api/v1/admin/shipping-zones")
            .withGuard("api")
            .loginAs(admin)
            .json({
                name: "Tehran + Alborz",
                locations: [
                    { type: "state", code: "ir-24" },
                    { type: "state", code: "IR-24" },
                    { type: "country", code: "ir" },
                    { type: "postcode", code: "1234567890" },
                ],
            });
        response.assertStatus(201);
        response.assertAgainstApiSpec();
        const locations = response.body().data.locations as Array<{ type: string; code: string }>;
        assert.sameDeepMembers(
            locations.map(({ type, code }) => ({ type, code })),
            [
                { type: "state", code: "IR-24" },
                { type: "country", code: "IR" },
                { type: "postcode", code: "1234567890" },
            ],
        );
    });

    test("store rejects an unknown state code with 422", async ({ client }) => {
        const response = await client
            .post("/api/v1/admin/shipping-zones")
            .withGuard("api")
            .loginAs(admin)
            .json({ name: "Nowhere", locations: [{ type: "state", code: "XX-99" }] });
        response.assertStatus(422);
    });

    test("promoting a zone to fallback demotes the old one; demoting the fallback directly is refused", async ({
        client,
        assert,
    }) => {
        const zone = await ShippingZone.create({ name: "Iran", isFallback: false });
        const promoted = await client
            .patch(`/api/v1/admin/shipping-zones/${zone.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ is_fallback: true });
        promoted.assertStatus(200);
        promoted.assertAgainstApiSpec();
        assert.isTrue((await ShippingZone.findOrFail(zone.id)).isFallback);
        assert.isFalse((await ShippingZone.findOrFail(fallback.id)).isFallback);

        const demote = await client
            .patch(`/api/v1/admin/shipping-zones/${zone.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ is_fallback: false });
        demote.assertStatus(422);
    });

    test("update replaces locations; an identical set in another order writes nothing", async ({ client, assert }) => {
        const zone = await ShippingZone.create({ name: "North", isFallback: false });
        await ShippingZoneLocation.create({ zoneId: zone.id, type: "state", code: "IR-24" });

        const replaced = await client
            .patch(`/api/v1/admin/shipping-zones/${zone.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({
                locations: [
                    { type: "state", code: "IR-25" },
                    { type: "postcode", code: "4815" },
                ],
            });
        replaced.assertStatus(200);
        replaced.assertAgainstApiSpec();
        const ids = (await ShippingZoneLocation.query().where("zone_id", Number(zone.id))).map((l) => Number(l.id)).sort();
        assert.lengthOf(ids, 2);

        const same = await client
            .patch(`/api/v1/admin/shipping-zones/${zone.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({
                locations: [
                    { type: "postcode", code: "4815" },
                    { type: "state", code: "IR-25" },
                ],
            });
        same.assertStatus(200);
        const idsAfter = (await ShippingZoneLocation.query().where("zone_id", Number(zone.id))).map((l) => Number(l.id)).sort();
        assert.deepEqual(idsAfter, ids);
    });

    test("delete removes the zone with its locations and methods; the fallback can't be deleted", async ({ client, assert }) => {
        const refused = await client.delete(`/api/v1/admin/shipping-zones/${fallback.id}`).withGuard("api").loginAs(admin);
        refused.assertStatus(409);

        const zone = await ShippingZone.create({ name: "Temp", isFallback: false });
        await ShippingZoneLocation.create({ zoneId: zone.id, type: "country", code: "IR" });
        const method = await ShippingMethod.create({ code: "flat_rate", titleDefault: "Flat" });
        await ShippingZoneMethod.create({ zoneId: zone.id, methodId: method.id, settings: {} });

        const deleted = await client.delete(`/api/v1/admin/shipping-zones/${zone.id}`).withGuard("api").loginAs(admin);
        deleted.assertStatus(204);
        assert.isNull(await ShippingZone.find(zone.id));
        assert.lengthOf(await ShippingZoneLocation.query().where("zone_id", Number(zone.id)), 0);
        assert.lengthOf(await ShippingZoneMethod.query().where("zone_id", Number(zone.id)), 0);
    });

    test("show 404s for a missing zone", async ({ client }) => {
        const response = await client.get("/api/v1/admin/shipping-zones/999999").withGuard("api").loginAs(admin);
        response.assertStatus(404);
    });
});
