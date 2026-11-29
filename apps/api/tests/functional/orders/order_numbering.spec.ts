import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import { UserFactory } from "#factories/user_factory";
import Customer from "#models/customer";
import Order from "#models/order";
import PaymentGateway from "#models/payment_gateway";
import { bootstrapRoles } from "#services/db_roles";
import { runWithTenant } from "#services/tenant_context";
import { nextNumber, reserveNumberBlock } from "#services/tenant_numbering_service";
import env from "#start/env";
import { createTaxableProduct } from "#tests/helpers/cart";
import { iranRegionId, resetPhase05 } from "#tests/helpers/orders";
import { TEST_TENANT_ID, runInTestTenant } from "#tests/helpers/tenant";

/**
 * Order numbers are per-tenant: every allocation path (storefront draft, admin draft, seeders) draws
 * from the tenant's `tenant_number_counters` row, never a database-global sequence. These specs pin
 * the regression where draft creation used the global `order_number_seq` while the seeders advanced
 * the per-tenant counter — on a freshly seeded tenant the two collided on the
 * `(tenant_id, order_number)` unique index and draft creation 500'd.
 */

const OTHER_TENANT_ID = 900_051;

function tokenFromResponse(response: { cookie(name: string): { value: unknown } | undefined }): string {
    const cookie = response.cookie("cart_token");
    if (!cookie || typeof cookie.value !== "string") throw new Error("expected cart_token cookie");
    return cookie.value;
}

/** Insert an order carrying an explicit number, the way a seeder or importer writes history rows. */
async function insertOrderWithNumber(orderNumber: number, tenantId = TEST_TENANT_ID): Promise<void> {
    const now = DateTime.utc().toSQL()!;
    await db.table("orders").insert({
        tenant_id: tenantId,
        order_number: orderNumber,
        status: OrderStatus.Pending,
        created_at: now,
        updated_at: now,
    });
}

/** Materialize a storefront draft through `GET /api/v1/checkout` and return the response. */
async function createStorefrontDraft(client: any) {
    const product = await createTaxableProduct({ regularPrice: 1_000_000 });
    const seeded = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
    const token = tokenFromResponse(seeded);
    await client
        .post("/api/v1/cart/customer")
        .cookie("cart_token", token)
        .json({ country: "IR", region_id: await iranRegionId(), postcode: "1234567890" });
    return client.get("/api/v1/checkout").cookie("cart_token", token);
}

async function adminUser() {
    const admin = await UserFactory.apply("admin").create();
    await Customer.create({
        userId: admin.id,
        firstName: "Admin",
        lastName: "User",
        countryDefault: "IR",
        isPayingCustomer: false,
    });
    return admin;
}

function adminDraftPayload(productId: number, gatewayId: number) {
    return {
        billing_address: {
            first_name: "Ali",
            last_name: "Reza",
            address_line_1: "Vali-Asr 1",
            city: "Tehran",
            country: "IR",
            postcode: "1234567890",
            email: "ali@example.test",
        },
        payment_gateway_id: gatewayId,
        lines: [{ product_id: productId, quantity: 1 }],
    };
}

/** Ensure a second tenant row exists so cross-tenant numbering can be compared. */
async function ensureOtherTenant(): Promise<void> {
    const conn = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const plan = await conn.from("plans").where("key", "starter").firstOrFail();
    await conn
        .table("tenants")
        .insert({
            id: OTHER_TENANT_ID,
            slug: "ordnum-other",
            name: "Other Shop",
            status: "active",
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "default",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .ignore();
}

/** Run `fn` inside `tenantId`'s context the way `tenant_context_middleware` does for a request. */
async function inTenant<T>(tenantId: number, fn: () => Promise<T>): Promise<T> {
    return db.transaction(async (trx) => {
        await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
        return runWithTenant(BigInt(tenantId), trx, fn);
    });
}

test.group("order numbering — storefront + admin drafts on a seeded tenant", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("storefront draft takes the next number after seeder-reserved history", async ({ client, assert }) => {
        const base = await runInTestTenant(() => reserveNumberBlock("order", 3));
        for (let i = 0; i < 3; i += 1) await insertOrderWithNumber(base + i);

        const response = await createStorefrontDraft(client);

        response.assertStatus(200);
        assert.equal(response.body().data.order_number, base + 3);
    });

    test("storefront draft skips past orders inserted with explicit numbers (no counter row)", async ({ client, assert }) => {
        await insertOrderWithNumber(1000);
        await insertOrderWithNumber(1001);
        await insertOrderWithNumber(1002);

        const response = await createStorefrontDraft(client);

        response.assertStatus(200);
        assert.equal(response.body().data.order_number, 1003);
    });

    test("admin draft creation takes the next per-tenant number", async ({ client, assert }) => {
        await insertOrderWithNumber(1000);
        await insertOrderWithNumber(1001);
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const gateway = await PaymentGateway.findByOrFail("code", "cod");

        const response = await client
            .post("/api/v1/admin/orders")
            .loginAs(admin)
            .json(adminDraftPayload(Number(product.id), Number(gateway.id)));

        response.assertStatus(201);
        assert.equal(response.body().data.order_number, 1002);
    });

    test("parallel admin draft creations get distinct, contiguous numbers", async ({ client, assert }) => {
        await insertOrderWithNumber(1000);
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const gateway = await PaymentGateway.findByOrFail("code", "cod");
        const payload = adminDraftPayload(Number(product.id), Number(gateway.id));

        const responses = await Promise.all(
            Array.from({ length: 6 }, () => client.post("/api/v1/admin/orders").loginAs(admin).json(payload)),
        );

        for (const response of responses) response.assertStatus(201);
        const numbers = responses.map((r) => Number(r.body().data.order_number)).sort((a, b) => a - b);
        assert.deepEqual(numbers, [1001, 1002, 1003, 1004, 1005, 1006]);
    });
});

test.group("order numbering — allocator", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await ensureOtherTenant();
        await db.from("tenant_number_counters").where("tenant_id", OTHER_TENANT_ID).delete();
        return async () => {
            await db.from("orders").where("tenant_id", OTHER_TENANT_ID).delete();
            await db.from("tenant_number_counters").where("tenant_id", OTHER_TENANT_ID).delete();
        };
    });

    test("a fresh tenant starts at 1000 and allocations are monotonic", async ({ assert }) => {
        const first = await runInTestTenant(() => nextNumber("order"));
        const second = await runInTestTenant(() => nextNumber("order"));
        assert.equal(first, 1000);
        assert.equal(second, 1001);
    });

    test("concurrent allocations in separate transactions never collide", async ({ assert }) => {
        const results = await Promise.all(Array.from({ length: 10 }, () => runInTestTenant(() => nextNumber("order"))));
        assert.deepEqual(
            [...results].sort((a, b) => a - b),
            Array.from({ length: 10 }, (_, i) => 1000 + i),
        );
    });

    test("numbering is independent per tenant", async ({ assert }) => {
        for (let n = 1000; n < 1005; n += 1) await insertOrderWithNumber(n);

        const otherFirst = await inTenant(OTHER_TENANT_ID, () => nextNumber("order"));
        const testNext = await inTenant(TEST_TENANT_ID, () => nextNumber("order"));
        const otherSecond = await inTenant(OTHER_TENANT_ID, () => nextNumber("order"));

        assert.equal(otherFirst, 1000);
        assert.equal(testNext, 1005);
        assert.equal(otherSecond, 1001);
    });

    test("orders created per tenant keep the same number without violating uniqueness", async ({ assert }) => {
        await insertOrderWithNumber(1000);
        await insertOrderWithNumber(1000, OTHER_TENANT_ID);

        const rows = await Order.query().where("order_number", 1000);
        assert.lengthOf(rows, 2);
    });
});

test.group("order numbering — runtime role (calibra_app, RLS enforced)", (group) => {
    const APP_CONNECTION = "order_numbering_app";

    group.setup(async () => {
        await bootstrapRoles(db.connection(), {
            appUser: "calibra_app",
            appPassword: "calibra_app",
            adminUser: "calibra_admin",
            adminPassword: "calibra_admin",
        });
        db.manager.add(APP_CONNECTION, {
            client: "pg",
            connection: {
                host: env.get("DB_HOST"),
                port: env.get("DB_PORT"),
                user: "calibra_app",
                password: "calibra_app",
                database: env.get("DB_DATABASE"),
            },
        });
        return async () => {
            await db.manager.close(APP_CONNECTION, true);
        };
    });

    group.each.setup(async () => {
        await resetPhase05();
        await ensureOtherTenant();
        await db.from("tenant_number_counters").where("tenant_id", OTHER_TENANT_ID).delete();
        return async () => {
            await db.from("orders").where("tenant_id", OTHER_TENANT_ID).delete();
            await db.from("tenant_number_counters").where("tenant_id", OTHER_TENANT_ID).delete();
        };
    });

    /** Allocate on calibra_app inside a request-shaped transaction scoped to `tenantId`. */
    async function allocateAsApp(tenantId: number): Promise<number> {
        return db.connection(APP_CONNECTION).transaction(async (trx) => {
            await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
            return runWithTenant(BigInt(tenantId), trx, () => nextNumber("order"));
        });
    }

    test("allocation sees only the tenant's own history and its own counter row", async ({ assert }) => {
        for (let n = 1000; n < 1010; n += 1) await insertOrderWithNumber(n);
        await insertOrderWithNumber(1000, OTHER_TENANT_ID);

        assert.equal(await allocateAsApp(TEST_TENANT_ID), 1010);
        assert.equal(await allocateAsApp(OTHER_TENANT_ID), 1001);
        assert.equal(await allocateAsApp(TEST_TENANT_ID), 1011);
    });
});
