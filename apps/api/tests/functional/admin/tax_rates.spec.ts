import { test } from "@japa/runner";

import Customer from "#models/customer";
import Region from "#models/region";
import TaxClass from "#models/tax_class";
import TaxRate from "#models/tax_rate";
import type User from "#models/user";
import { makeUser } from "#tests/helpers/members";
import { truncateAndCleanup } from "#tests/helpers/truncate";

async function createUser(role: "owner" | "customer"): Promise<User> {
    const user = await makeUser({ email: `${role}-tax-rates@raayti.dev`, passwordHash: "Passw0rd1!", role, locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "T", lastName: "R", countryDefault: "IR" });
    return user;
}

test.group("/api/v1/admin/tax-rates", (group) => {
    let admin: User;
    let standard: TaxClass;

    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        admin = await createUser("owner");
        standard = await TaxClass.create({ slug: "standard", name: "Standard" });
        return cleanup;
    });

    test("unauthenticated → 401", async ({ client }) => {
        const response = await client.get("/api/v1/admin/tax-rates");
        response.assertStatus(401);
    });

    test("non-admin → 403", async ({ client }) => {
        const customer = await createUser("customer");
        const response = await client.get("/api/v1/admin/tax-rates").withGuard("api").loginAs(customer);
        response.assertStatus(403);
    });

    test("index lists rates in calculator order and filters by class", async ({ client, assert }) => {
        const reduced = await TaxClass.create({ slug: "reduced", name: "Reduced" });
        await TaxRate.createMany([
            { taxClassId: standard.id, rate: "1.0000", label: "Levy", priority: 2 },
            { taxClassId: standard.id, rate: "9.0000", label: "VAT", priority: 1 },
            { taxClassId: reduced.id, rate: "3.0000", label: "Reduced VAT" },
        ]);

        const all = await client.get("/api/v1/admin/tax-rates").withGuard("api").loginAs(admin);
        all.assertStatus(200);
        all.assertAgainstApiSpec();
        assert.deepEqual(
            all.body().data.map((row: { label: string }) => row.label),
            ["VAT", "Reduced VAT", "Levy"],
        );

        const filtered = await client
            .get("/api/v1/admin/tax-rates")
            .qs({ "filter[]": `tax_class_id:eq:${standard.id}` })
            .withGuard("api")
            .loginAs(admin);
        filtered.assertStatus(200);
        filtered.assertAgainstApiSpec();
        assert.sameMembers(
            filtered.body().data.map((row: { label: string }) => row.label),
            ["VAT", "Levy"],
        );
    });

    test("store creates a rate, infers country from the region, and normalises lists", async ({ client, assert }) => {
        const response = await client
            .post("/api/v1/admin/tax-rates")
            .withGuard("api")
            .loginAs(admin)
            .json({
                tax_class_id: Number(standard.id),
                region_code: "IR-24",
                postcodes: ["11111", "11111", "22222"],
                cities: [],
                rate: 9.5,
                label: "Tehran VAT",
            });
        response.assertStatus(201);
        response.assertAgainstApiSpec();
        const body = response.body().data;
        assert.equal(body.country, "IR");
        assert.equal(body.region_code, "IR-24");
        assert.equal(body.rate, 9.5);
        assert.equal(body.priority, 1);
        assert.isFalse(body.compound);
        assert.deepEqual(body.postcodes, ["11111", "22222"]);
        assert.isNull(body.cities);

        const tehran = await Region.findByOrFail("code", "IR-24");
        const stored = await TaxRate.findOrFail(body.id);
        assert.equal(Number(stored.regionId), Number(tehran.id));
        assert.equal(stored.rate, "9.5000");
    });

    test("store rejects a region outside the given country with 422", async ({ client }) => {
        const response = await client
            .post("/api/v1/admin/tax-rates")
            .withGuard("api")
            .loginAs(admin)
            .json({ tax_class_id: Number(standard.id), country: "TR", region_code: "IR-24", rate: 9, label: "Bad" });
        response.assertStatus(422);
    });

    test("store rejects an unknown tax class with 422", async ({ client }) => {
        const response = await client
            .post("/api/v1/admin/tax-rates")
            .withGuard("api")
            .loginAs(admin)
            .json({ tax_class_id: 999999, rate: 9, label: "Orphan" });
        response.assertStatus(422);
    });

    test("store validates the rate bounds", async ({ client }) => {
        const response = await client
            .post("/api/v1/admin/tax-rates")
            .withGuard("api")
            .loginAs(admin)
            .json({ tax_class_id: Number(standard.id), rate: 150, label: "Too much" });
        response.assertStatus(422);
    });

    test("update patches flags and clears the region", async ({ client, assert }) => {
        const tehran = await Region.findByOrFail("code", "IR-24");
        const rate = await TaxRate.create({
            taxClassId: standard.id,
            country: "IR",
            regionId: tehran.id,
            rate: "9.0000",
            label: "VAT",
        });
        const response = await client
            .patch(`/api/v1/admin/tax-rates/${rate.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ compound: true, applies_to_shipping: true, region_code: null });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const reloaded = await TaxRate.findOrFail(rate.id);
        assert.isTrue(reloaded.compound);
        assert.isTrue(reloaded.appliesToShipping);
        assert.isNull(reloaded.regionId);
        assert.equal(reloaded.country?.trim(), "IR");
    });

    test("same-value PATCH is a no-op", async ({ client, assert }) => {
        const rate = await TaxRate.create({ taxClassId: standard.id, rate: "9.0000", label: "VAT" });
        const before = (await TaxRate.findOrFail(rate.id)).updatedAt.toISO();
        const response = await client
            .patch(`/api/v1/admin/tax-rates/${rate.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ rate: 9, label: "VAT" });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const after = (await TaxRate.findOrFail(rate.id)).updatedAt.toISO();
        assert.equal(after, before);
    });

    test("show 404s for a missing rate; delete removes the row", async ({ client, assert }) => {
        const missing = await client.get("/api/v1/admin/tax-rates/999999").withGuard("api").loginAs(admin);
        missing.assertStatus(404);

        const rate = await TaxRate.create({ taxClassId: standard.id, rate: "9.0000", label: "VAT" });
        const shown = await client.get(`/api/v1/admin/tax-rates/${rate.id}`).withGuard("api").loginAs(admin);
        shown.assertStatus(200);
        shown.assertAgainstApiSpec();

        const deleted = await client.delete(`/api/v1/admin/tax-rates/${rate.id}`).withGuard("api").loginAs(admin);
        deleted.assertStatus(204);
        assert.isNull(await TaxRate.find(rate.id));
    });
});
