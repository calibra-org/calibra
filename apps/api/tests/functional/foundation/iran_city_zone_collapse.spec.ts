import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import Customer from "#models/customer";
import CustomerAddress from "#models/customer_address";
import Region from "#models/region";
import User from "#models/user";
import { collapseIranCityZones } from "#services/iran_city_zone_collapse";
import { truncatePhase03Tables } from "#tests/helpers/db";

/** Re-creates a legacy zone row (as the old dataset seeded them) under a province. */
async function legacyCity(provinceCode: string, code: string, name: string): Promise<Region> {
    const province = await Region.findByOrFail("code", provinceCode);
    const region = await Region.create({ countryCode: "IR", code, parentId: province.id, ordering: 99, attributes: {} });
    await db.table("region_translations").insert({ region_id: region.id, locale: "fa", name });
    return region;
}

async function cityNamed(provinceCode: string, name: string): Promise<Region> {
    const province = await Region.findByOrFail("code", provinceCode);
    const row = await db
        .from("regions as r")
        .join("region_translations as t", "t.region_id", "r.id")
        .where("r.parent_id", Number(province.id))
        .where("t.locale", "fa")
        .where("t.name", name)
        .select("r.id")
        .firstOrFail();
    return Region.findOrFail(row.id);
}

test.group("collapseIranCityZones (migration 1750012300000)", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
        return async () => {
            await db.from("regions").whereIn("code", ["IR-07-901", "IR-07-902", "IR-24-901"]).delete();
        };
    });

    test("re-points addresses from a numbered zone / merged neighbourhood to the city, then deletes them", async ({ assert }) => {
        const zone = await legacyCity("IR-07", "IR-07-901", "اهواز9");
        const tajrish = await legacyCity("IR-24", "IR-24-901", "تجریش");
        const ahvaz = await cityNamed("IR-07", "اهواز");
        const tehran = await cityNamed("IR-24", "تهران");

        const user = await User.create({ email: "zone@calibra.dev", passwordHash: "Passw0rd1!", role: "customer", locale: "fa" });
        const customer = await Customer.create({ userId: user.id, firstName: "م", lastName: "ر", countryDefault: "IR" });
        const base = {
            customerId: customer.id,
            kind: "shipping" as const,
            firstName: "م",
            lastName: "ر",
            addressLine1: "خیابان",
            postcode: "1965843311",
            country: "IR",
            phone: "+989121112233",
            isDefault: false,
        };
        const inZone = await CustomerAddress.create({ ...base, city: "اهواز9", cityId: zone.id, regionId: zone.parentId });
        const inTajrish = await CustomerAddress.create({
            ...base,
            city: "تجریش",
            cityId: tajrish.id,
            regionId: tajrish.parentId,
        });

        const collapsed = await collapseIranCityZones(db.connection());
        const byCode = new Map(collapsed.map((row) => [row.fromCode, row]));
        assert.equal(byCode.get("IR-07-901")?.intoId, Number(ahvaz.id));
        assert.equal(byCode.get("IR-07-901")?.references["customer_addresses.city_id"], 1);
        assert.equal(byCode.get("IR-24-901")?.intoId, Number(tehran.id));

        await inZone.refresh();
        await inTajrish.refresh();
        assert.equal(Number(inZone.cityId), Number(ahvaz.id));
        assert.equal(inZone.city, "اهواز");
        assert.equal(Number(inTajrish.cityId), Number(tehran.id));
        assert.equal(inTajrish.city, "تهران");

        assert.isNull(await Region.find(zone.id));
        assert.isNull(await Region.find(tajrish.id));
        const orphans = (await db
            .from("region_translations")
            .whereIn("region_id", [Number(zone.id), Number(tajrish.id)])
            .count("* as c")
            .first()) as { c: number | string } | undefined;
        assert.equal(Number(orphans?.c ?? 0), 0);
    });

    test("is idempotent and leaves a zone with no seeded base city alone", async ({ assert }) => {
        const orphanZone = await legacyCity("IR-07", "IR-07-902", "ناکجاآباد2");

        assert.deepEqual(await collapseIranCityZones(db.connection()), []);
        assert.deepEqual(await collapseIranCityZones(db.connection()), []);
        assert.isNotNull(await Region.find(orphanZone.id));
    });
});
