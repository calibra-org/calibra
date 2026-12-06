import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import AdminAuditLog from "#models/admin_audit_log";
import PaymentGateway from "#models/payment_gateway";
import ProductAttribute from "#models/product_attribute";
import ProductAttributeTerm from "#models/product_attribute_term";
import ProductAttributeTermTranslation from "#models/product_attribute_term_translation";
import ProductCategory from "#models/product_category";
import ShippingMethod from "#models/shipping_method";
import ShippingZone from "#models/shipping_zone";
import ShippingZoneMethod from "#models/shipping_zone_method";
import TaxClass from "#models/tax_class";
import TaxRate from "#models/tax_rate";
import type User from "#models/user";
import { makeUser } from "#tests/helpers/members";
import { truncateAndCleanup } from "#tests/helpers/truncate";

import { createAdmin, createCategory } from "../catalog/helpers.js";

/**
 * Drag-and-drop ordering endpoints. Each one takes the ids in their new display order, writes
 * contiguous positions in one transaction, is a no-op (no write, no audit row) when the order is
 * unchanged, and never lets a row of another tenant into the sibling set. The suite connects as the
 * superuser (RLS bypassed), so the "foreign id" cases prove the explicit tenant filter; the RLS
 * policy itself is exercised under `raayti_app` in `reorder_isolation.spec.ts`.
 */
const FOREIGN_TENANT_ID = 100_096;
const FOREIGN_TENANT_SLUG = "reorder-foreign";

async function ensureForeignTenant(): Promise<void> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const plan = await admin.from("plans").where("key", "starter").firstOrFail();
    await admin
        .table("tenants")
        .insert({
            id: FOREIGN_TENANT_ID,
            slug: FOREIGN_TENANT_SLUG,
            name: "Reorder Foreign",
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
        .merge(["slug", "name", "template_key", "status"]);
}

/** Inserts a row owned by the foreign tenant (bypassing RLS) and returns its id. */
async function insertForeign(table: string, row: Record<string, unknown>): Promise<number> {
    const [inserted] = await db
        .connection("postgres_admin")
        .table(table)
        .insert({ ...row, tenant_id: FOREIGN_TENANT_ID })
        .returning("id");
    return Number((inserted as { id: number }).id);
}

async function auditCount(action: string): Promise<number> {
    const rows = await AdminAuditLog.query().where("action", action);
    return rows.length;
}

const ids = (rows: Array<{ id: bigint | number }>) => rows.map((row) => Number(row.id));

test.group("/api/v1/admin/payment-gateways/reorder", (group) => {
    let admin: User;

    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await ensureForeignTenant();
        admin = await createAdmin();
        return cleanup;
    });

    async function gatewayIds(client: ApiClient): Promise<number[]> {
        const response = await client
            .get("/api/v1/admin/payment-gateways")
            .qs({ "sort[]": "ordering:asc" })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        return (response.body().data as Array<{ id: number }>).map((row) => row.id);
    }

    test("unauthenticated → 401, non-admin → 403", async ({ client }) => {
        (await client.post("/api/v1/admin/payment-gateways/reorder").json({ ids: [1] })).assertStatus(401);
        const customer = await makeUser({
            email: `reorder-shopper-${Date.now()}@raayti.dev`,
            passwordHash: "Passw0rd1!",
            role: "customer",
            locale: "fa",
        });
        (
            await client
                .post("/api/v1/admin/payment-gateways/reorder")
                .withGuard("api")
                .loginAs(customer)
                .json({ ids: [1] })
        ).assertStatus(403);
    });

    test("reorder writes contiguous positions and audits once", async ({ client, assert }) => {
        const current = await gatewayIds(client);
        assert.isAbove(current.length, 1);
        const next = [...current].reverse();
        const response = await client
            .post("/api/v1/admin/payment-gateways/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ ids: next });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.deepEqual(
            (response.body().data as Array<{ id: number }>).map((row) => row.id),
            next,
        );
        const stored = await PaymentGateway.query().whereIn("id", next);
        for (const row of stored) assert.equal(row.ordering, next.indexOf(Number(row.id)));
        assert.equal(await auditCount("payment_gateways.reorder"), 1);
    });

    test("an unchanged order is a no-op: no write, no audit row", async ({ client, assert }) => {
        const current = await gatewayIds(client);
        const before = await PaymentGateway.query().whereIn("id", current);
        const stamps = new Map(before.map((row) => [Number(row.id), row.updatedAt.toISO()]));
        const response = await client
            .post("/api/v1/admin/payment-gateways/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ ids: current });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(await auditCount("payment_gateways.reorder"), 0);
        for (const row of await PaymentGateway.query().whereIn("id", current)) {
            assert.equal(row.updatedAt.toISO(), stamps.get(Number(row.id)));
        }
    });

    test("a foreign tenant's gateway is rejected and never joins the sibling set", async ({ client, assert }) => {
        const current = await gatewayIds(client);
        const foreign = await insertForeign("payment_gateways", { code: "cod", ordering: 7 });

        const withForeign = await client
            .post("/api/v1/admin/payment-gateways/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ ids: [...current.slice(1), foreign] });
        withForeign.assertStatus(422);
        assert.equal(withForeign.body().errors[0].rule, "reorder.mismatch");

        const partial = await client
            .post("/api/v1/admin/payment-gateways/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ ids: current.slice(1) });
        partial.assertStatus(422);

        const own = await client
            .post("/api/v1/admin/payment-gateways/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ ids: [...current].reverse() });
        own.assertStatus(200);
        const foreignRow = await db.connection("postgres_admin").from("payment_gateways").where("id", foreign).firstOrFail();
        assert.equal(foreignRow.ordering, 7);
    });
});

test.group("/api/v1/admin/tax-rates/reorder", (group) => {
    let admin: User;
    let standard: TaxClass;
    let rates: TaxRate[];

    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await ensureForeignTenant();
        admin = await createAdmin();
        standard = await TaxClass.create({ slug: "standard", name: "Standard" });
        rates = await TaxRate.createMany([
            { taxClassId: standard.id, rate: "9.0000", label: "A", ordering: 0 },
            { taxClassId: standard.id, rate: "1.0000", label: "B", ordering: 1 },
            { taxClassId: standard.id, rate: "2.0000", label: "C", ordering: 2 },
        ]);
        return cleanup;
    });

    test("unauthenticated → 401", async ({ client }) => {
        (await client.post("/api/v1/admin/tax-rates/reorder").json({ tax_class_id: 1, ids: [1] })).assertStatus(401);
    });

    test("reorder rewrites the class's ordering", async ({ client, assert }) => {
        const next = [rates[2], rates[0], rates[1]].map((row) => Number(row.id));
        const response = await client
            .post("/api/v1/admin/tax-rates/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ tax_class_id: Number(standard.id), ids: next });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.deepEqual(
            (response.body().data as Array<{ id: number }>).map((row) => row.id),
            next,
        );
        for (const [index, id] of next.entries()) assert.equal((await TaxRate.findOrFail(id)).ordering, index);
        assert.equal(await auditCount("tax_rates.reorder"), 1);
    });

    test("an unchanged order is a no-op", async ({ client, assert }) => {
        const response = await client
            .post("/api/v1/admin/tax-rates/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ tax_class_id: Number(standard.id), ids: ids(rates) });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(await auditCount("tax_rates.reorder"), 0);
    });

    test("a foreign tenant's rate is rejected", async ({ client, assert }) => {
        const foreign = await insertForeign("tax_rates", {
            tax_class_id: Number(standard.id),
            rate: "5.0000",
            label: "Foreign",
            ordering: 9,
        });
        const response = await client
            .post("/api/v1/admin/tax-rates/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ tax_class_id: Number(standard.id), ids: [...ids(rates), foreign] });
        response.assertStatus(422);
        assert.equal(response.body().errors[0].rule, "reorder.mismatch");

        const own = await client
            .post("/api/v1/admin/tax-rates/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ tax_class_id: Number(standard.id), ids: ids(rates).reverse() });
        own.assertStatus(200);
        assert.equal((await db.connection("postgres_admin").from("tax_rates").where("id", foreign).firstOrFail()).ordering, 9);
    });

    test("a new rate without an explicit ordering lands at the end of its class", async ({ client, assert }) => {
        const response = await client
            .post("/api/v1/admin/tax-rates")
            .withGuard("api")
            .loginAs(admin)
            .json({ tax_class_id: Number(standard.id), rate: 3, label: "D" });
        response.assertStatus(201);
        assert.equal((await TaxRate.findOrFail(response.body().data.id)).ordering, 3);
    });
});

test.group("/api/v1/admin/categories/reorder", (group) => {
    let admin: User;
    let roots: ProductCategory[];
    let child: ProductCategory;

    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await ensureForeignTenant();
        admin = await createAdmin();
        roots = [];
        for (const menuOrder of [0, 1, 2]) {
            const row = await createCategory({ fa: { name: `ریشه ${menuOrder}` }, en: { name: `Root ${menuOrder}` } });
            row.menuOrder = menuOrder;
            await row.save();
            roots.push(row);
        }
        child = await createCategory({ fa: { name: "فرزند" }, en: { name: "Child" }, parentId: roots[0].id });
        return cleanup;
    });

    test("unauthenticated → 401", async ({ client }) => {
        (await client.post("/api/v1/admin/categories/reorder").json({ parent_id: null, ids: [1] })).assertStatus(401);
    });

    test("reorders siblings", async ({ client, assert }) => {
        const next = [roots[2], roots[0], roots[1]].map((row) => Number(row.id));
        const response = await client
            .post("/api/v1/admin/categories/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ parent_id: null, ids: next });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        for (const [index, id] of next.entries()) assert.equal((await ProductCategory.findOrFail(id)).menuOrder, index);
        assert.equal(await auditCount("categories.reorder"), 1);
    });

    test("moves a node in from another parent in the same write", async ({ client, assert }) => {
        const next = [roots[0], child, roots[1], roots[2]].map((row) => Number(row.id));
        const response = await client
            .post("/api/v1/admin/categories/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ parent_id: null, ids: next });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const moved = await ProductCategory.findOrFail(child.id);
        assert.isNull(moved.parentId);
        assert.equal(moved.menuOrder, 1);
        assert.equal((await ProductCategory.findOrFail(roots[2].id)).menuOrder, 3);
    });

    test("an unchanged order is a no-op", async ({ client, assert }) => {
        const response = await client
            .post("/api/v1/admin/categories/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ parent_id: null, ids: ids(roots) });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(await auditCount("categories.reorder"), 0);
    });

    test("rejects incomplete lists, cycles, missing parents and foreign ids", async ({ client, assert }) => {
        const post = (body: Record<string, unknown>) =>
            client.post("/api/v1/admin/categories/reorder").withGuard("api").loginAs(admin).json(body);

        const partial = await post({ parent_id: null, ids: ids(roots).slice(1) });
        partial.assertStatus(422);
        assert.equal(partial.body().errors[0].rule, "reorder.mismatch");

        const cycle = await post({ parent_id: Number(child.id), ids: [Number(roots[0].id)] });
        cycle.assertStatus(422);
        assert.equal(cycle.body().errors[0].rule, "reorder.cycle");

        const missing = await post({ parent_id: 999_999, ids: [Number(roots[1].id)] });
        missing.assertStatus(422);
        assert.equal(missing.body().errors[0].rule, "reorder.parent_not_found");

        const foreign = await insertForeign("product_categories", { parent_id: null, menu_order: 5 });
        const withForeign = await post({ parent_id: null, ids: [...ids(roots), foreign] });
        withForeign.assertStatus(422);
        assert.equal(withForeign.body().errors[0].rule, "reorder.mismatch");

        (await post({ parent_id: null, ids: ids(roots).reverse() })).assertStatus(200);
        assert.equal(
            (await db.connection("postgres_admin").from("product_categories").where("id", foreign).firstOrFail()).menu_order,
            5,
        );
    });
});

test.group("/api/v1/admin/attributes/:attribute_id/terms/reorder", (group) => {
    let admin: User;
    let attribute: ProductAttribute;
    let terms: ProductAttributeTerm[];

    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await ensureForeignTenant();
        admin = await createAdmin();
        attribute = await ProductAttribute.create({ code: "color", orderBy: "menu_order", hasArchives: false, attributes: {} });
        terms = [];
        for (const menuOrder of [0, 1, 2]) {
            const term = await ProductAttributeTerm.create({ attributeId: attribute.id, menuOrder, attributes: {} });
            await ProductAttributeTermTranslation.create({
                termId: term.id,
                locale: "fa",
                name: `رنگ ${menuOrder}`,
                slug: `color-${menuOrder}-fa`,
            });
            await ProductAttributeTermTranslation.create({
                termId: term.id,
                locale: "en",
                name: `Color ${menuOrder}`,
                slug: `color-${menuOrder}`,
            });
            terms.push(term);
        }
        return cleanup;
    });

    const url = () => `/api/v1/admin/attributes/${attribute.id}/terms/reorder`;

    test("unauthenticated → 401, unknown attribute → 404", async ({ client }) => {
        (await client.post(url()).json({ ids: [1] })).assertStatus(401);
        (
            await client
                .post("/api/v1/admin/attributes/999999/terms/reorder")
                .withGuard("api")
                .loginAs(admin)
                .json({ ids: [1] })
        ).assertStatus(404);
    });

    test("reorders the terms", async ({ client, assert }) => {
        const next = ids(terms).reverse();
        const response = await client.post(url()).withGuard("api").loginAs(admin).json({ ids: next });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        for (const [index, id] of next.entries()) assert.equal((await ProductAttributeTerm.findOrFail(id)).menuOrder, index);
        assert.equal(await auditCount("attribute_terms.reorder"), 1);
    });

    test("an unchanged order is a no-op", async ({ client, assert }) => {
        const response = await client
            .post(url())
            .withGuard("api")
            .loginAs(admin)
            .json({ ids: ids(terms) });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(await auditCount("attribute_terms.reorder"), 0);
    });

    test("a foreign tenant's term is rejected", async ({ client, assert }) => {
        const foreign = await insertForeign("product_attribute_terms", { attribute_id: Number(attribute.id), menu_order: 4 });
        const response = await client
            .post(url())
            .withGuard("api")
            .loginAs(admin)
            .json({ ids: [...ids(terms), foreign] });
        response.assertStatus(422);
        assert.equal(response.body().errors[0].rule, "reorder.mismatch");
        (
            await client
                .post(url())
                .withGuard("api")
                .loginAs(admin)
                .json({ ids: ids(terms).reverse() })
        ).assertStatus(200);
        assert.equal(
            (await db.connection("postgres_admin").from("product_attribute_terms").where("id", foreign).firstOrFail()).menu_order,
            4,
        );
    });
});

test.group("/api/v1/admin/shipping-zones/:zone_id/methods/reorder (no-op + tenancy)", (group) => {
    let admin: User;
    let zone: ShippingZone;
    let rows: ShippingZoneMethod[];

    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await ensureForeignTenant();
        admin = await createAdmin();
        zone = await ShippingZone.create({ name: "Tehran", isFallback: false });
        const flat = await ShippingMethod.create({ code: "flat_rate", titleDefault: "Flat rate" });
        const free = await ShippingMethod.create({ code: "free_shipping", titleDefault: "Free shipping" });
        rows = [
            await ShippingZoneMethod.create({ zoneId: zone.id, methodId: flat.id, ordering: 0, settings: {} }),
            await ShippingZoneMethod.create({ zoneId: zone.id, methodId: free.id, ordering: 1, settings: {} }),
        ];
        return cleanup;
    });

    const url = () => `/api/v1/admin/shipping-zones/${zone.id}/methods/reorder`;

    test("an unchanged order is a no-op and a changed one audits", async ({ client, assert }) => {
        const same = await client
            .post(url())
            .withGuard("api")
            .loginAs(admin)
            .json({ ids: ids(rows) });
        same.assertStatus(200);
        same.assertAgainstApiSpec();
        assert.equal(await auditCount("shipping_zone_methods.reorder"), 0);

        const swapped = await client
            .post(url())
            .withGuard("api")
            .loginAs(admin)
            .json({ ids: ids(rows).reverse() });
        swapped.assertStatus(200);
        assert.equal(await auditCount("shipping_zone_methods.reorder"), 1);
    });

    test("a foreign tenant's instance is rejected", async ({ client, assert }) => {
        const pickup = await ShippingMethod.create({ code: "pickup", titleDefault: "Pickup" });
        const foreign = await insertForeign("shipping_zone_methods", {
            zone_id: Number(zone.id),
            method_id: Number(pickup.id),
            ordering: 6,
            settings: JSON.stringify({}),
        });
        const response = await client
            .post(url())
            .withGuard("api")
            .loginAs(admin)
            .json({ ids: [...ids(rows), foreign] });
        response.assertStatus(422);
        assert.equal(
            (await db.connection("postgres_admin").from("shipping_zone_methods").where("id", foreign).firstOrFail()).ordering,
            6,
        );
    });
});
