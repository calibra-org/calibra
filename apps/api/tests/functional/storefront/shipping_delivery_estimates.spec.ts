import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import Region from "#models/region";
import ShippingMethod from "#models/shipping_method";
import ShippingZoneMethod from "#models/shipping_zone_method";
import { TenantProvisioningService } from "#services/tenant_provisioning_service";
import { resetWithFoundation } from "#tests/helpers/cart";
import { pinSlotClock, tehran, truncateDeliverySlots } from "#tests/helpers/delivery_slots";
import { ensureTestTenant } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

interface EstimateRate {
    method_code: string;
    title: string;
    delivery_mode: string;
    carrier: { code: string; name: string } | null;
    dispatch_date: string | null;
    estimated_delivery: { from: string; to: string } | null;
}

test.group("Storefront shipping estimate — carrier delivery estimates", (group) => {
    let restoreClock: () => void = () => {};
    group.each.setup(async () => {
        await truncateDeliverySlots();
        await resetWithFoundation();
        await cache.clear();
        /** Monday ۹ آذر ۱۴۰۵, 10:00 Tehran. */
        restoreClock = pinSlotClock(tehran("2026-11-30T10:00"));
    });
    group.each.teardown(() => restoreClock());

    test("carrier rates carry the localized title, the carrier and a computed delivery range", async ({ client, assert }) => {
        const tipax = await ShippingMethod.findByOrFail("code", "tipax");
        tipax.merge({
            deliveryMode: "carrier",
            carrierCode: "tipax",
            handlingDays: 0,
            dispatchCutoff: "14:00",
            transitMinDays: 1,
            transitMaxDays: 3,
        });
        await tipax.save();
        const province = await Region.findByOrFail("code", "IR-24");

        const response = await client
            .get("/api/v1/storefront/shipping-estimate")
            .header("Accept-Language", "en")
            .qs({ region_id: Number(province.id), amount: 1_000_000 });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const rate = (response.body().data.rates as EstimateRate[]).find((row) => row.method_code === "tipax")!;
        assert.equal(rate.delivery_mode, "carrier");
        assert.deepEqual(rate.carrier, { code: "tipax", name: "Tipax" });
        assert.equal(rate.dispatch_date, "2026-11-30");
        assert.deepEqual(rate.estimated_delivery, { from: "2026-12-01", to: "2026-12-03" });

        const pickup = (response.body().data.rates as EstimateRate[]).find((row) => row.method_code === "local_pickup");
        if (pickup) {
            assert.equal(pickup.delivery_mode, "pickup");
            assert.isNull(pickup.carrier);
        }
    });

    test("a zone's transit override wins over the method default", async ({ client, assert }) => {
        const tipax = await ShippingMethod.findByOrFail("code", "tipax");
        tipax.merge({
            deliveryMode: "carrier",
            carrierCode: "tipax",
            handlingDays: 0,
            dispatchCutoff: null,
            transitMinDays: 1,
            transitMaxDays: 3,
        });
        await tipax.save();
        await ShippingZoneMethod.query().where("method_id", Number(tipax.id)).update({ transitMinDays: 4, transitMaxDays: 6 });
        await cache.clear();
        const province = await Region.findByOrFail("code", "IR-24");

        const response = await client.get("/api/v1/storefront/shipping-estimate").qs({ region_id: Number(province.id) });
        response.assertStatus(200);
        const rate = (response.body().data.rates as EstimateRate[]).find((row) => row.method_code === "tipax")!;
        /** Monday + 4 / 6 carrier days, Friday 12-04 skipped. */
        assert.deepEqual(rate.estimated_delivery, { from: "2026-12-05", to: "2026-12-07" });
        assert.equal(rate.title, "تیپاکس");
    });
});

test.group("Provisioned shops — titles and calendars stay per tenant", (group) => {
    let restoreClock: () => void = () => {};
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await ensureTestTenant();
        await cache.clear();
        restoreClock = pinSlotClock(tehran("2026-11-30T10:00"));
        return async () => {
            restoreClock();
            await cleanup();
        };
    });

    test("a new shop ships with Iran Post Pishtaz — never «Flat rate» — and each shop's holidays only move its own estimate", async ({
        client,
        assert,
    }) => {
        const provisioning = new TenantProvisioningService();
        const a = await provisioning.provision({
            slug: "carrier-a",
            name: "A",
            planKey: "starter",
            currencyCode: "IRR",
            ownerEmail: "a@carrier.dev",
        });
        const b = await provisioning.provision({
            slug: "carrier-b",
            name: "B",
            planKey: "starter",
            currencyCode: "IRR",
            ownerEmail: "b@carrier.dev",
        });
        const tenantA = a.id;
        const tenantB = b.id;

        const admin = db.connection("postgres_admin");
        const methods = await admin
            .from("shipping_methods")
            .whereIn("tenant_id", [tenantA, tenantB])
            .select("tenant_id", "code", "title_default");
        assert.lengthOf(methods, 2);
        for (const method of methods) {
            assert.equal(method.code, "post_pishtaz");
            assert.equal(method.title_default, "پست پیشتاز");
        }
        const titles = await admin
            .from("shipping_method_translations")
            .where("tenant_id", tenantA)
            .orderBy("locale")
            .select("locale", "title");
        assert.deepEqual(
            titles.map((row) => [row.locale, row.title]),
            [
                ["en", "Iran Post — Pishtaz (express)"],
                ["fa", "پست پیشتاز"],
            ],
        );

        /** Tenant B closes Tuesday–Wednesday; tenant A must not notice. */
        await admin
            .from("settings")
            .where("tenant_id", tenantB)
            .where("group_key", "shipping")
            .where("key", "holidays")
            .update({ value: JSON.stringify(["2026-12-01", "2026-12-02"]) });
        await cache.clear();

        const estimateFor = async (slug: string, locale = "fa") => {
            const response = await client
                .get("/api/v1/storefront/shipping-estimate")
                .header("X-Calibra-Tenant", slug)
                .header("Accept-Language", locale)
                .qs({ region_id: 1 });
            response.assertStatus(200);
            response.assertAgainstApiSpec();
            return response.body().data.rates as EstimateRate[];
        };

        const [rateA] = await estimateFor("carrier-a");
        assert.equal(rateA!.title, "پست پیشتاز");
        assert.deepEqual(rateA!.carrier, { code: "post_pishtaz", name: "پست پیشتاز" });
        /** Handling 1 day, cutoff 14:00: Monday 10:00 → dispatch Tuesday; 2–5 carrier days (Friday skipped). */
        assert.equal(rateA!.dispatch_date, "2026-12-01");
        assert.deepEqual(rateA!.estimated_delivery, { from: "2026-12-03", to: "2026-12-07" });

        const [rateB] = await estimateFor("carrier-b", "en");
        assert.equal(rateB!.title, "Iran Post — Pishtaz (express)");
        assert.equal(rateB!.dispatch_date, "2026-12-03");
    });
});
