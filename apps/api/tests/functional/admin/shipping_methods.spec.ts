import { test } from "@japa/runner";

import Customer from "#models/customer";
import Region from "#models/region";
import ShippingMethod from "#models/shipping_method";
import ShippingZone from "#models/shipping_zone";
import ShippingZoneMethod from "#models/shipping_zone_method";
import type User from "#models/user";
import { createTaxableProduct, resetWithFoundation } from "#tests/helpers/cart";
import { makeUser } from "#tests/helpers/members";
import { truncateAndCleanup } from "#tests/helpers/truncate";

async function createUser(role: "owner" | "customer", tag = "methods"): Promise<User> {
    const user = await makeUser({ email: `${role}-${tag}@raayti.dev`, passwordHash: "Passw0rd1!", role, locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "S", lastName: "M", countryDefault: "IR" });
    return user;
}

test.group("/api/v1/admin/shipping-methods", (group) => {
    let admin: User;
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        admin = await createUser("owner");
        return cleanup;
    });

    test("unauthenticated → 401, non-admin → 403", async ({ client }) => {
        (await client.get("/api/v1/admin/shipping-methods")).assertStatus(401);
        const customer = await createUser("customer");
        const response = await client.get("/api/v1/admin/shipping-methods").withGuard("api").loginAs(customer);
        response.assertStatus(403);
    });

    test("index lists methods with their zone counts", async ({ client, assert }) => {
        const zone = await ShippingZone.create({ name: "Iran", isFallback: true });
        const flat = await ShippingMethod.create({ code: "flat_rate", titleDefault: "Flat rate" });
        await ShippingMethod.create({ code: "pickup", titleDefault: "Pickup" });
        await ShippingZoneMethod.create({ zoneId: zone.id, methodId: flat.id, settings: { cost: 500_000 } });

        const response = await client.get("/api/v1/admin/shipping-methods").withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const counts = new Map(response.body().data.map((m: { code: string; zone_count: number }) => [m.code, m.zone_count]));
        assert.equal(counts.get("flat_rate"), 1);
        assert.equal(counts.get("pickup"), 0);
    });

    test("store creates a method; a duplicate code is a 409", async ({ client, assert }) => {
        const created = await client
            .post("/api/v1/admin/shipping-methods")
            .withGuard("api")
            .loginAs(admin)
            .json({ code: "Tipax", title_default: "تیپاکس" });
        created.assertStatus(201);
        created.assertAgainstApiSpec();
        assert.equal(created.body().data.code, "tipax");

        const duplicate = await client
            .post("/api/v1/admin/shipping-methods")
            .withGuard("api")
            .loginAs(admin)
            .json({ code: "tipax", title_default: "Again" });
        duplicate.assertStatus(409);
    });

    test("update renames; code is not patchable", async ({ client, assert }) => {
        const method = await ShippingMethod.create({ code: "post", titleDefault: "Post" });
        const response = await client
            .patch(`/api/v1/admin/shipping-methods/${method.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ title_default: "Iran Post", description_default: "3–5 days" });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const reloaded = await ShippingMethod.findOrFail(method.id);
        assert.equal(reloaded.titleDefault, "Iran Post");
        assert.equal(reloaded.code, "post");
    });

    test("delete is refused while a zone offers the method, then succeeds", async ({ client, assert }) => {
        const zone = await ShippingZone.create({ name: "Iran", isFallback: true });
        const method = await ShippingMethod.create({ code: "courier", titleDefault: "Courier" });
        const instance = await ShippingZoneMethod.create({ zoneId: zone.id, methodId: method.id, settings: {} });

        const refused = await client.delete(`/api/v1/admin/shipping-methods/${method.id}`).withGuard("api").loginAs(admin);
        refused.assertStatus(409);

        await instance.delete();
        const deleted = await client.delete(`/api/v1/admin/shipping-methods/${method.id}`).withGuard("api").loginAs(admin);
        deleted.assertStatus(204);
        assert.isNull(await ShippingMethod.find(method.id));
    });
});

test.group("/api/v1/admin/shipping-zones/:zone_id/methods", (group) => {
    let admin: User;
    let zone: ShippingZone;
    let flat: ShippingMethod;
    let free: ShippingMethod;

    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        admin = await createUser("owner", "zone-methods");
        zone = await ShippingZone.create({ name: "Iran", isFallback: true });
        flat = await ShippingMethod.create({ code: "flat_rate", titleDefault: "Flat rate" });
        free = await ShippingMethod.create({ code: "free_shipping", titleDefault: "Free shipping" });
        return cleanup;
    });

    test("store appends instances, index returns them in order", async ({ client, assert }) => {
        const first = await client
            .post(`/api/v1/admin/shipping-zones/${zone.id}/methods`)
            .withGuard("api")
            .loginAs(admin)
            .json({ method_id: Number(flat.id), settings: { cost: 450_000, taxable: false } });
        first.assertStatus(201);
        first.assertAgainstApiSpec();
        assert.equal(first.body().data.ordering, 0);
        assert.deepEqual(first.body().data.settings, { cost: 450_000, min_amount: null, taxable: false });

        const second = await client
            .post(`/api/v1/admin/shipping-zones/${zone.id}/methods`)
            .withGuard("api")
            .loginAs(admin)
            .json({ method_id: Number(free.id), title_override: "ارسال رایگان", settings: { min_amount: 10_000_000 } });
        second.assertStatus(201);
        assert.equal(second.body().data.ordering, 1);
        assert.equal(second.body().data.title, "ارسال رایگان");

        const index = await client.get(`/api/v1/admin/shipping-zones/${zone.id}/methods`).withGuard("api").loginAs(admin);
        index.assertStatus(200);
        index.assertAgainstApiSpec();
        assert.deepEqual(
            index.body().data.map((row: { method_code: string }) => row.method_code),
            ["flat_rate", "free_shipping"],
        );
    });

    test("store rejects a duplicate method (409) and an off-step free-shipping minimum (422)", async ({ client }) => {
        await ShippingZoneMethod.create({ zoneId: zone.id, methodId: flat.id, settings: {} });
        const duplicate = await client
            .post(`/api/v1/admin/shipping-zones/${zone.id}/methods`)
            .withGuard("api")
            .loginAs(admin)
            .json({ method_id: Number(flat.id) });
        duplicate.assertStatus(409);

        const offStep = await client
            .post(`/api/v1/admin/shipping-zones/${zone.id}/methods`)
            .withGuard("api")
            .loginAs(admin)
            .json({ method_id: Number(free.id), settings: { min_amount: 12_345 } });
        offStep.assertStatus(422);
    });

    test("update merges settings and same-value PATCH is a no-op", async ({ client, assert }) => {
        const instance = await ShippingZoneMethod.create({
            zoneId: zone.id,
            methodId: flat.id,
            settings: { cost: 100_000, carrier_ref: "keep-me" },
        });
        const updated = await client
            .patch(`/api/v1/admin/shipping-zones/${zone.id}/methods/${instance.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ enabled: false, settings: { cost: 200_000 } });
        updated.assertStatus(200);
        updated.assertAgainstApiSpec();
        const reloaded = await ShippingZoneMethod.findOrFail(instance.id);
        assert.isFalse(reloaded.enabled);
        assert.deepEqual(reloaded.settings, { cost: 200_000, carrier_ref: "keep-me" });

        const stamp = reloaded.updatedAt.toISO();
        const noop = await client
            .patch(`/api/v1/admin/shipping-zones/${zone.id}/methods/${instance.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ enabled: false, settings: { cost: 200_000 } });
        noop.assertStatus(200);
        assert.equal((await ShippingZoneMethod.findOrFail(instance.id)).updatedAt.toISO(), stamp);
    });

    test("reorder rewrites ordering and rejects partial id lists", async ({ client, assert }) => {
        const a = await ShippingZoneMethod.create({ zoneId: zone.id, methodId: flat.id, ordering: 0, settings: {} });
        const b = await ShippingZoneMethod.create({ zoneId: zone.id, methodId: free.id, ordering: 1, settings: {} });

        const partial = await client
            .post(`/api/v1/admin/shipping-zones/${zone.id}/methods/reorder`)
            .withGuard("api")
            .loginAs(admin)
            .json({ ids: [Number(b.id)] });
        partial.assertStatus(422);

        const response = await client
            .post(`/api/v1/admin/shipping-zones/${zone.id}/methods/reorder`)
            .withGuard("api")
            .loginAs(admin)
            .json({ ids: [Number(b.id), Number(a.id)] });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal((await ShippingZoneMethod.findOrFail(b.id)).ordering, 0);
        assert.equal((await ShippingZoneMethod.findOrFail(a.id)).ordering, 1);
    });

    test("delete removes the instance; another zone's instance 404s", async ({ client, assert }) => {
        const other = await ShippingZone.create({ name: "Other", isFallback: false });
        const foreign = await ShippingZoneMethod.create({ zoneId: other.id, methodId: flat.id, settings: {} });
        const mismatched = await client
            .delete(`/api/v1/admin/shipping-zones/${zone.id}/methods/${foreign.id}`)
            .withGuard("api")
            .loginAs(admin);
        mismatched.assertStatus(404);

        const own = await ShippingZoneMethod.create({ zoneId: zone.id, methodId: flat.id, settings: {} });
        const deleted = await client
            .delete(`/api/v1/admin/shipping-zones/${zone.id}/methods/${own.id}`)
            .withGuard("api")
            .loginAs(admin);
        deleted.assertStatus(204);
        assert.isNull(await ShippingZoneMethod.find(own.id));
    });
});

test.group("admin shipping writes reach the storefront rates", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
    });

    test("disabling a zone method drops it from cached cart shipping rates", async ({ client, assert }) => {
        const admin = await createUser("owner", "rates-cache");
        const product = await createTaxableProduct({ regularPrice: 5_000_000 });
        const tehran = await Region.findByOrFail("code", "IR-24");
        const seeded = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
        const token = seeded.cookie("cart_token")!.value as string;
        const address = { country: "IR", region_id: Number(tehran.id), postcode: "1234567890" };

        const before = await client.post("/api/v1/cart/customer").cookie("cart_token", token).json(address);
        const rateIds: number[] = before.body().data.shipping_rates.map((r: { id: number }) => r.id);
        assert.isAbove(rateIds.length, 0);
        const target = await ShippingZoneMethod.findOrFail(rateIds[0]!);

        const patched = await client
            .patch(`/api/v1/admin/shipping-zones/${target.zoneId}/methods/${target.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ enabled: false });
        patched.assertStatus(200);

        const after = await client.post("/api/v1/cart/customer").cookie("cart_token", token).json(address);
        const afterIds: number[] = after.body().data.shipping_rates.map((r: { id: number }) => r.id);
        assert.notInclude(afterIds, Number(target.id));
    });
});
