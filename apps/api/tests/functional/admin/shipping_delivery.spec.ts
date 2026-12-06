import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import Customer from "#models/customer";
import ShippingMethod from "#models/shipping_method";
import ShippingMethodTranslation from "#models/shipping_method_translation";
import ShippingZone from "#models/shipping_zone";
import ShippingZoneMethod from "#models/shipping_zone_method";
import type User from "#models/user";
import SettingsService from "#services/settings_service";
import { pinSlotClock, tehran } from "#tests/helpers/delivery_slots";
import { makeUser } from "#tests/helpers/members";
import { truncateAndCleanup } from "#tests/helpers/truncate";

async function createUser(role: "owner" | "customer", tag = "delivery"): Promise<User> {
    const user = await makeUser({ email: `${role}-${tag}@raayti.dev`, passwordHash: "Passw0rd1!", role, locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "S", lastName: "M", countryDefault: "IR" });
    return user;
}

async function auditCount(action: string): Promise<number> {
    const row = (await db.from("admin_audit_log").where("action", action).count("* as c").first()) as { c: string | number };
    return Number(row.c);
}

test.group("/api/v1/admin shipping delivery (carriers, calendar, estimate preview)", (group) => {
    let admin: User;
    let restoreClock: () => void = () => {};
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await new SettingsService().clearCache();
        admin = await createUser("owner");
        /** Monday ۹ آذر ۱۴۰۵, 10:00 Tehran. */
        restoreClock = pinSlotClock(tehran("2026-11-30T10:00"));
        return cleanup;
    });
    group.each.teardown(() => restoreClock());

    test("carriers: 401 / 403, then the registry with logos keys and default titles", async ({ client, assert }) => {
        (await client.get("/api/v1/admin/shipping-carriers")).assertStatus(401);
        const customer = await createUser("customer");
        (await client.get("/api/v1/admin/shipping-carriers").withGuard("api").loginAs(customer)).assertStatus(403);

        const response = await client.get("/api/v1/admin/shipping-carriers").withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const tipax = response.body().data.find((row: { code: string }) => row.code === "tipax");
        assert.deepEqual(tipax.default_title, { fa: "ارسال با تیپاکس", en: "Tipax" });
        assert.includeMembers(
            response.body().data.map((row: { code: string }) => row.code),
            ["post_pishtaz", "post_sefareshi", "chapar", "amadast", "mahex", "alopeyk", "snappbox", "miare"],
        );
    });

    test("calendar defaults to Saturday–Thursday; a same-value save writes no audit row", async ({ client, assert }) => {
        const initial = await client.get("/api/v1/admin/shipping-calendar").withGuard("api").loginAs(admin);
        initial.assertStatus(200);
        initial.assertAgainstApiSpec();
        assert.deepEqual(initial.body().data, { working_days: [1, 2, 3, 4, 6, 7], holidays: [] });

        const saved = await client
            .put("/api/v1/admin/shipping-calendar")
            .withGuard("api")
            .loginAs(admin)
            .json({ working_days: [6, 7, 1, 2, 3], holidays: ["2027-03-21", "2027-03-20", "2027-03-21"] });
        saved.assertStatus(200);
        saved.assertAgainstApiSpec();
        assert.deepEqual(saved.body().data, { working_days: [1, 2, 3, 6, 7], holidays: ["2027-03-20", "2027-03-21"] });
        assert.equal(await auditCount("shipping_calendar.update"), 1);

        const again = await client
            .put("/api/v1/admin/shipping-calendar")
            .withGuard("api")
            .loginAs(admin)
            .json({ working_days: [7, 6, 3, 2, 1], holidays: ["2027-03-20", "2027-03-21"] });
        again.assertStatus(200);
        assert.equal(await auditCount("shipping_calendar.update"), 1);

        const invalid = await client
            .put("/api/v1/admin/shipping-calendar")
            .withGuard("api")
            .loginAs(admin)
            .json({ working_days: [], holidays: [] });
        invalid.assertStatus(422);
    });

    test("estimate preview applies cutoff, handling and the saved calendar", async ({ client, assert }) => {
        const preview = await client
            .post("/api/v1/admin/shipping-methods/estimate-preview")
            .withGuard("api")
            .loginAs(admin)
            .json({
                delivery_mode: "carrier",
                handling_days: 1,
                dispatch_cutoff: "09:00",
                transit_min_days: 1,
                transit_max_days: 3,
            });
        preview.assertStatus(200);
        preview.assertAgainstApiSpec();
        /** After 09:00 → accepted Tuesday, +1 handling → Wednesday dispatch; Friday skipped in transit. */
        assert.deepEqual(preview.body().data, {
            dispatch_date: "2026-12-02",
            estimated_delivery: { from: "2026-12-03", to: "2026-12-06" },
        });

        const scheduled = await client
            .post("/api/v1/admin/shipping-methods/estimate-preview")
            .withGuard("api")
            .loginAs(admin)
            .json({ delivery_mode: "scheduled", handling_days: 0 });
        assert.deepEqual(scheduled.body().data, { dispatch_date: null, estimated_delivery: null });
    });

    test("creating a carrier method derives its code, localized titles and transit", async ({ client, assert }) => {
        const created = await client
            .post("/api/v1/admin/shipping-methods")
            .withGuard("api")
            .loginAs(admin)
            .json({ delivery_mode: "carrier", carrier_code: "tipax" });
        created.assertStatus(201);
        created.assertAgainstApiSpec();
        const data = created.body().data;
        assert.equal(data.code, "tipax");
        assert.equal(data.title, "ارسال با تیپاکس");
        assert.equal(data.title_default, "ارسال با تیپاکس");
        assert.deepEqual([data.transit_min_days, data.transit_max_days], [1, 3]);
        assert.deepEqual(
            data.translations.map((row: { locale: string; title: string }) => [row.locale, row.title]),
            [
                ["en", "Tipax"],
                ["fa", "ارسال با تیپاکس"],
            ],
        );

        const second = await client
            .post("/api/v1/admin/shipping-methods")
            .withGuard("api")
            .loginAs(admin)
            .json({ delivery_mode: "carrier", carrier_code: "tipax" });
        assert.equal(second.body().data.code, "tipax_2");

        const courier = await client
            .post("/api/v1/admin/shipping-methods")
            .withGuard("api")
            .loginAs(admin)
            .header("Accept-Language", "en")
            .json({ delivery_mode: "scheduled" });
        assert.equal(courier.body().data.code, "courier");
        assert.equal(courier.body().data.title, "Shop courier");

        const other = await client
            .post("/api/v1/admin/shipping-methods")
            .withGuard("api")
            .loginAs(admin)
            .json({ delivery_mode: "carrier", carrier_code: "other" });
        other.assertStatus(422);
    });

    test("PATCH updates mode, carrier and translations; a same-value PATCH writes nothing", async ({ client, assert }) => {
        const method = await ShippingMethod.create({ code: "flat_rate", titleDefault: "ارسال عادی", deliveryMode: "carrier" });
        const updated = await client
            .patch(`/api/v1/admin/shipping-methods/${method.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({
                carrier_code: "post_pishtaz",
                handling_days: 2,
                dispatch_cutoff: "13:30",
                transit_min_days: 2,
                transit_max_days: 5,
                translations: [
                    { locale: "fa", title: "پست پیشتاز", description: "تحویل درب منزل در سراسر ایران" },
                    { locale: "en", title: "Iran Post express" },
                ],
            });
        updated.assertStatus(200);
        updated.assertAgainstApiSpec();
        const reloaded = await ShippingMethod.findOrFail(method.id);
        assert.equal(reloaded.carrierCode, "post_pishtaz");
        assert.equal(reloaded.titleDefault, "پست پیشتاز");
        assert.equal(reloaded.dispatchCutoff, "13:30");

        const stamp = reloaded.updatedAt.toISO();
        const translationStamp = (await ShippingMethodTranslation.findByOrFail("locale", "fa")).updatedAt.toISO();
        const noop = await client
            .patch(`/api/v1/admin/shipping-methods/${method.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({
                carrier_code: "post_pishtaz",
                translations: [{ locale: "fa", title: "پست پیشتاز", description: "تحویل درب منزل در سراسر ایران" }],
            });
        noop.assertStatus(200);
        assert.equal((await ShippingMethod.findOrFail(method.id)).updatedAt.toISO(), stamp);
        assert.equal((await ShippingMethodTranslation.findByOrFail("locale", "fa")).updatedAt.toISO(), translationStamp);

        const badRange = await client
            .patch(`/api/v1/admin/shipping-methods/${method.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ transit_min_days: 6 });
        badRange.assertStatus(422);
    });

    test("a zone overrides the method's transit range; null restores the default", async ({ client, assert }) => {
        const zone = await ShippingZone.create({ name: "Tehran", isFallback: true });
        const method = await ShippingMethod.create({
            code: "tipax",
            titleDefault: "ارسال با تیپاکس",
            deliveryMode: "carrier",
            carrierCode: "tipax",
            transitMinDays: 2,
            transitMaxDays: 5,
        });
        const instance = await ShippingZoneMethod.create({ zoneId: zone.id, methodId: method.id, settings: { cost: 900_000 } });
        const updated = await client
            .patch(`/api/v1/admin/shipping-zones/${zone.id}/methods/${instance.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ transit_min_days: 1, transit_max_days: 2 });
        updated.assertStatus(200);
        updated.assertAgainstApiSpec();
        assert.deepEqual(
            [
                updated.body().data.transit_min_days,
                updated.body().data.transit_max_days,
                updated.body().data.method_transit_max_days,
            ],
            [1, 2, 5],
        );
        assert.equal(updated.body().data.carrier_code, "tipax");

        const reset = await client
            .patch(`/api/v1/admin/shipping-zones/${zone.id}/methods/${instance.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ transit_min_days: null, transit_max_days: null });
        assert.isNull(reset.body().data.transit_min_days);

        const inverted = await client
            .patch(`/api/v1/admin/shipping-zones/${zone.id}/methods/${instance.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ transit_min_days: 4, transit_max_days: 2 });
        inverted.assertStatus(422);
    });
});
