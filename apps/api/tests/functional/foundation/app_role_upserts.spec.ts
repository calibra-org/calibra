import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import Customer from "#models/customer";
import CustomerIranProfile from "#models/customer_iran_profile";
import PaymentGateway from "#models/payment_gateway";
import ShippingMethod from "#models/shipping_method";
import ShippingMethodTranslation from "#models/shipping_method_translation";
import type User from "#models/user";
import { runWithTenant } from "#services/tenant_context";
import { appRoleBearer, switchToAppRoleConnection } from "#tests/helpers/app_role";
import { createTaxableProduct } from "#tests/helpers/cart";
import { makeUser } from "#tests/helpers/members";
import { iranRegionId, resetPhase05 } from "#tests/helpers/orders";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Lucid's `updateOrCreate` / `createMany` / `updateOrCreateMany` / `fetchOrCreateMany` /
 * `fetchOrNewUpMany` open their OWN managed transaction on the model's default connection unless a
 * `client` is passed. Inside a request that is a second pool connection with no `app.current_tenant`,
 * so under the production role (`raayti_app`, FORCE RLS) the lookup sees zero rows and the insert
 * fails the policy's `WITH CHECK` → 500. The superuser suite (BYPASSRLS + a session-level test GUC on
 * every connection) cannot see it, so each case here runs its request on the production posture.
 */
const FIXTURE_METHOD_CODES = ["rls_rate", "rls_bulk_rate"];

async function createUser(role: "owner" | "customer", email: string): Promise<{ user: User; customer: Customer }> {
    const user = await makeUser({ email, passwordHash: "Passw0rd1!", role, locale: "fa" });
    const customer = await Customer.create({
        userId: user.id,
        firstName: "F",
        lastName: "L",
        phone: "+989121234567",
        countryDefault: "IR",
    });
    return { user, customer };
}

/** Runs `fn` with the default connection on the production posture, restoring it afterwards. */
async function asAppRole<T>(fn: () => Promise<T>): Promise<T> {
    const restore = await switchToAppRoleConnection();
    try {
        return await fn();
    } finally {
        await restore();
    }
}

test.group("tenant upserts under the production role (raayti_app)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        /** Shipping methods survive the phase reset (the foundation seeds them); drop this spec's own. */
        const ownMethods = db.from("shipping_methods").whereIn("code", FIXTURE_METHOD_CODES).select("id");
        await db.from("shipping_method_translations").whereIn("shipping_method_id", ownMethods).delete();
        await db.from("shipping_methods").whereIn("code", FIXTURE_METHOD_CODES).delete();
    });

    test("PATCH shipping method translations updates one locale and inserts the missing one", async ({ client, assert }) => {
        const { user: admin } = await createUser("owner", "admin-rls@raayti.dev");
        const method = await ShippingMethod.create({ code: "rls_rate", titleDefault: "ارسال عادی", deliveryMode: "carrier" });
        await ShippingMethodTranslation.create({ shippingMethodId: Number(method.id), locale: "fa", title: "ارسال عادی" });
        const bearer = await appRoleBearer(admin);

        const response = await asAppRole(() =>
            client
                .patch(`/api/v1/admin/shipping-methods/${method.id}`)
                .bearerToken(bearer)
                .json({
                    translations: [
                        { locale: "fa", title: "پست پیشتاز" },
                        { locale: "en", title: "Iran Post express" },
                    ],
                }),
        );

        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const rows = await db
            .from("shipping_method_translations")
            .where("shipping_method_id", Number(method.id))
            .orderBy("locale")
            .select("locale", "title", "tenant_id");
        assert.deepEqual(
            rows.map((row) => [row.locale, row.title, Number(row.tenant_id)]),
            [
                ["en", "Iran Post express", TEST_TENANT_ID],
                ["fa", "پست پیشتاز", TEST_TENANT_ID],
            ],
        );
    });

    test("PUT /account/me creates the customer's Iran profile", async ({ client, assert }) => {
        const { user, customer } = await createUser("customer", "me-rls@raayti.dev");
        const bearer = await appRoleBearer(user);

        const response = await asAppRole(() =>
            client
                .put("/api/v1/account/me")
                .bearerToken(bearer)
                .json({ iran_extension: { national_id: "1234567891" } }),
        );

        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const profile = await CustomerIranProfile.findByOrFail("customerId", customer.id);
        assert.equal(profile.nationalId, "1234567891");
    });

    test("POST /account/addresses creates the customer's Iran profile", async ({ client, assert }) => {
        const { user, customer } = await createUser("customer", "addr-rls@raayti.dev");
        const regionId = await iranRegionId();
        const bearer = await appRoleBearer(user);

        const response = await asAppRole(() =>
            client
                .post("/api/v1/account/addresses")
                .bearerToken(bearer)
                .json({
                    kind: "billing",
                    first_name: "علی",
                    last_name: "احمدی",
                    address_line_1: "خیابان آزادی",
                    city: "تهران",
                    region_id: regionId,
                    postcode: "1234567890",
                    country: "IR",
                    phone: "09121234567",
                    iran_extension: { national_id: "1234567891" },
                }),
        );

        response.assertStatus(201);
        response.assertAgainstApiSpec();
        const profile = await CustomerIranProfile.findByOrFail("customerId", customer.id);
        assert.equal(profile.nationalId, "1234567891");
    });

    test("PUT /checkout stores the billing address's Iran extension", async ({ client, assert }) => {
        const { user } = await createUser("customer", "checkout-rls@raayti.dev");
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const regionId = await iranRegionId();
        const gateway = await PaymentGateway.findByOrFail("code", "cod");
        const bearer = await appRoleBearer(user);
        (
            await client
                .post("/api/v1/cart/items")
                .bearerToken(bearer)
                .json({ product_id: Number(product.id), quantity: 1 })
        ).assertStatus(200);

        const response = await asAppRole(() =>
            client
                .put("/api/v1/checkout")
                .bearerToken(bearer)
                .json({
                    billing_address: {
                        first_name: "محمد",
                        last_name: "شهبازی",
                        address_line_1: "Vali-Asr 1",
                        city: "Tehran",
                        country: "IR",
                        region_id: regionId,
                        postcode: "1234567890",
                        phone: "09364521753",
                        email: "checkout-rls@raayti.dev",
                    },
                    billing_iran_extension: { national_id: "1234567891" },
                    payment_gateway_id: Number(gateway.id),
                }),
        );

        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const rows = await db.from("order_address_iran_extensions").select("national_id", "tenant_id");
        assert.deepEqual(
            rows.map((row) => [row.national_id, Number(row.tenant_id)]),
            [["1234567891", TEST_TENANT_ID]],
        );
    });

    test("createMany and updateOrCreate ride the tenant transaction instead of opening their own", async ({ assert }) => {
        const method = await ShippingMethod.create({ code: "rls_bulk_rate", titleDefault: "ارسال", deliveryMode: "carrier" });
        const methodId = Number(method.id);

        await asAppRole(() =>
            db.transaction(async (trx) => {
                await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(TEST_TENANT_ID)]);
                await runWithTenant(BigInt(TEST_TENANT_ID), trx, async () => {
                    await ShippingMethodTranslation.createMany([{ shippingMethodId: methodId, locale: "fa", title: "یک" }]);
                    /** Finds the row above, still uncommitted on the request transaction (else: unique violation). */
                    await ShippingMethodTranslation.updateOrCreate({ shippingMethodId: methodId, locale: "fa" }, { title: "دو" });
                    await ShippingMethodTranslation.updateOrCreate(
                        { shippingMethodId: methodId, locale: "en" },
                        { title: "Two" },
                    );
                });
            }),
        );

        const rows = await db
            .from("shipping_method_translations")
            .where("shipping_method_id", methodId)
            .orderBy("locale")
            .select("locale", "title");
        assert.deepEqual(
            rows.map((row) => [row.locale, row.title]),
            [
                ["en", "Two"],
                ["fa", "دو"],
            ],
        );
    });
});
