import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { test } from "@japa/runner";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import { bootstrapRoles } from "#services/db_roles";
import { nextNumber } from "#services/tenant_numbering_service";
import env from "#start/env";
import { dropOtherTenant, ensureOtherTenant, OTHER_TENANT_ID } from "#tests/helpers/other_tenant";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Sales invoice tables under the production runtime role `raayti_app` (NOBYPASSRLS), at the schema
 * level (`docs/invoices.md` §2.1, §11 "RLS"): a shop sees only its own documents, lines and events; no
 * GUC sees nothing; `WITH CHECK` refuses another shop's row; the composite foreign keys refuse a
 * foreign customer, order, product, variation or document; the CHECKs hold the lifecycle; and the
 * order-side changes (`created_via`, manual discount lines) and the two new counters work.
 */
const APP_CONNECTION = "sales_invoices_rls_app";

const TABLES = ["sales_invoices", "sales_invoice_lines", "sales_invoice_events"] as const;

interface Shop {
    customerId: number;
    productId: number;
    variationId: number;
    orderId: number;
}

interface Seeded {
    invoiceId: number;
    lineId: number;
}

const created = { customers: [] as number[], products: [] as number[], orders: [] as number[] };
let orderNumber = 990_000;

/** A customer, a product with one variation and an order for `tenantId` (suite superuser, bypasses RLS). */
async function seedShop(tenantId: number): Promise<Shop> {
    const su = db.connection();
    const [customer] = await su
        .table("customers")
        .insert({ tenant_id: tenantId, first_name: "علی", last_name: "رضایی" })
        .returning("id");
    const [product] = await su.table("products").insert({ tenant_id: tenantId }).returning("id");
    const [variation] = await su
        .table("product_variations")
        .insert({ tenant_id: tenantId, product_id: Number(product.id) })
        .returning("id");
    const [order] = await su
        .table("orders")
        .insert({ tenant_id: tenantId, order_number: (orderNumber += 1) })
        .returning("id");
    created.customers.push(Number(customer.id));
    created.products.push(Number(product.id));
    created.orders.push(Number(order.id));
    return {
        customerId: Number(customer.id),
        productId: Number(product.id),
        variationId: Number(variation.id),
        orderId: Number(order.id),
    };
}

/** The columns every document needs, as a draft direct invoice. */
function draftRow(tenantId: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        tenant_id: tenantId,
        kind: "invoice",
        client_ref: randomUUID(),
        currency_display: "IRT",
        tax_enabled: true,
        prices_include_tax: true,
        validity_hours: 48,
        reminder_enabled: true,
        ...extra,
    };
}

/** An open proforma with one product row and one event. */
async function seedInvoice(tenantId: number, shop: Shop, number: number): Promise<Seeded> {
    const su = db.connection();
    const now = DateTime.utc();
    const [invoice] = await su
        .table("sales_invoices")
        .insert(
            draftRow(tenantId, {
                kind: "proforma",
                status: "open",
                proforma_number: number,
                customer_id: shop.customerId,
                buyer: JSON.stringify({ first_name: "علی", last_name: "رضایی", phone: "+989121234567" }),
                token_hash: Buffer.from(randomUUID()),
                token_ciphertext: "x",
                expires_at: now.plus({ hours: 48 }).toSQL(),
                window_started_at: now.toSQL(),
                sent_at: now.toSQL(),
            }),
        )
        .returning("id");
    const invoiceId = Number(invoice.id);
    const [line] = await su
        .table("sales_invoice_lines")
        .insert({
            tenant_id: tenantId,
            invoice_id: invoiceId,
            position: 0,
            kind: "product",
            product_id: shop.productId,
            variation_id: shop.variationId,
            variation_id_snapshot: shop.variationId,
            name: "قاب گوشی",
            quantity_milli: 2000,
            unit_price: 1_500_000,
            tax_rate_bp: 1000,
        })
        .returning("id");
    await su
        .table("sales_invoice_events")
        .insert({ tenant_id: tenantId, invoice_id: invoiceId, type: "sent", version: 1, actor_kind: "member", actor_user_id: 1 });
    return { invoiceId, lineId: Number(line.id) };
}

async function clearAll(): Promise<void> {
    const su = db.connection();
    await su.from("sales_invoices").whereIn("tenant_id", [TEST_TENANT_ID, OTHER_TENANT_ID]).delete();
    await su.from("order_coupon_lines").whereIn("order_id", created.orders).delete();
    await su.from("orders").whereIn("id", created.orders).delete();
    await su.from("product_variations").whereIn("product_id", created.products).delete();
    await su.from("products").whereIn("id", created.products).delete();
    await su.from("customers").whereIn("id", created.customers).delete();
    created.customers = [];
    created.products = [];
    created.orders = [];
}

/** Runs `run` and answers the Postgres error code it failed with, or `null` when it succeeded. */
async function failureCode(run: () => Promise<unknown>): Promise<string | null> {
    try {
        await run();
        return null;
    } catch (error) {
        return (error as { code?: string }).code ?? "unknown";
    }
}

async function asTenant<T>(tenantId: number, run: (trx: TransactionClientContract) => Promise<T>): Promise<T> {
    return db.connection(APP_CONNECTION).transaction(async (trx) => {
        await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
        return run(trx);
    });
}

test.group("Sales invoice tables: tenant isolation and integrity (raayti_app)", (group) => {
    let mineShop: Shop;
    let theirShop: Shop;
    let mine: Seeded[] = [];
    let theirs: Seeded;

    group.setup(async () => {
        await bootstrapRoles(db.connection(), {
            appUser: "raayti_app",
            appPassword: "raayti_app",
            adminUser: "raayti_admin",
            adminPassword: "raayti_admin",
        });
        await ensureOtherTenant();
        await clearAll();
        mineShop = await seedShop(TEST_TENANT_ID);
        theirShop = await seedShop(OTHER_TENANT_ID);
        mine = [await seedInvoice(TEST_TENANT_ID, mineShop, 1000), await seedInvoice(TEST_TENANT_ID, mineShop, 1001)];
        theirs = await seedInvoice(OTHER_TENANT_ID, theirShop, 1000);
        await seedInvoice(OTHER_TENANT_ID, theirShop, 1001);

        db.manager.add(APP_CONNECTION, {
            client: "pg",
            connection: {
                host: env.get("DB_HOST"),
                port: env.get("DB_PORT"),
                user: "raayti_app",
                password: "raayti_app",
                database: env.get("DB_DATABASE"),
            },
        });

        return async () => {
            await db.manager.close(APP_CONNECTION, true);
            await clearAll();
            await dropOtherTenant();
        };
    });

    async function countsFor(tenantId: number | null): Promise<Record<string, number>> {
        return db.connection(APP_CONNECTION).transaction(async (trx) => {
            if (tenantId !== null) {
                await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
            }
            const out: Record<string, number> = {};
            for (const table of TABLES) {
                const res = await trx.rawQuery(`SELECT count(*)::int AS count FROM "${table}"`);
                out[table] = res.rows[0].count as number;
            }
            return out;
        });
    }

    test("each shop sees only its own rows in every sales invoice table", async ({ assert }) => {
        const all = (n: number) => Object.fromEntries(TABLES.map((table) => [table, n]));
        assert.deepEqual(await countsFor(TEST_TENANT_ID), all(2));
        assert.deepEqual(await countsFor(OTHER_TENANT_ID), all(2));
        assert.deepEqual(await countsFor(null), all(0), "fail-closed without a tenant");
    });

    test("a foreign document is invisible by id and by number, and cannot be updated", async ({ assert }) => {
        await asTenant(TEST_TENANT_ID, async (trx) => {
            assert.lengthOf(await trx.from("sales_invoices").where("id", theirs.invoiceId), 0);
            assert.lengthOf(await trx.from("sales_invoices").where("proforma_number", 1000), 1, "only my own 1000");
            const updated = await trx.from("sales_invoices").where("id", theirs.invoiceId).update({ notes_internal: "x" });
            assert.equal(Number(updated), 0);
        });
        const after = await db.connection().from("sales_invoices").where("id", theirs.invoiceId).firstOrFail();
        assert.isNull(after.notes_internal);
    });

    test("tenant_id defaults from the GUC and WITH CHECK refuses another shop's row", async ({ assert }) => {
        const row = draftRow(TEST_TENANT_ID);
        delete row.tenant_id;
        const id = await asTenant(TEST_TENANT_ID, async (trx) => {
            const [inserted] = await trx.table("sales_invoices").insert(row).returning(["id", "tenant_id"]);
            assert.equal(Number(inserted.tenant_id), TEST_TENANT_ID);
            return Number(inserted.id);
        });
        await db.connection().from("sales_invoices").where("id", id).delete();

        const code = await failureCode(() =>
            asTenant(TEST_TENANT_ID, (trx) => trx.table("sales_invoices").insert(draftRow(OTHER_TENANT_ID))),
        );
        assert.equal(code, "42501");
    });

    test("composite foreign keys refuse another shop's customer, order, product, variation and document", async ({ assert }) => {
        const su = db.connection();
        const [a] = mine;
        const line = (extra: Record<string, unknown>) => ({
            tenant_id: TEST_TENANT_ID,
            invoice_id: a!.invoiceId,
            position: 9,
            kind: "product",
            name: "x",
            quantity_milli: 1000,
            unit_price: 10,
            tax_rate_bp: 0,
            ...extra,
        });
        const attempts: Array<[string, () => Promise<unknown>]> = [
            [
                "document for a foreign customer",
                () => su.table("sales_invoices").insert(draftRow(TEST_TENANT_ID, { customer_id: theirShop.customerId })),
            ],
            [
                "document paid through a foreign order",
                () => su.from("sales_invoices").where("id", a!.invoiceId).update({ order_id: theirShop.orderId }),
            ],
            ["line on a foreign document", () => su.table("sales_invoice_lines").insert(line({ invoice_id: theirs.invoiceId }))],
            [
                "line for a foreign product",
                () => su.table("sales_invoice_lines").insert(line({ product_id: theirShop.productId })),
            ],
            [
                "line for a foreign variation",
                () => su.table("sales_invoice_lines").insert(line({ variation_id: theirShop.variationId })),
            ],
            [
                "event on a foreign document",
                () =>
                    su.table("sales_invoice_events").insert({
                        tenant_id: TEST_TENANT_ID,
                        invoice_id: theirs.invoiceId,
                        type: "viewed",
                        version: 1,
                        actor_kind: "customer",
                    }),
            ],
        ];
        for (const [label, run] of attempts) {
            assert.equal(await failureCode(run), "23503", label);
        }
        assert.isNull(
            await failureCode(() => su.from("sales_invoices").where("id", a!.invoiceId).update({ order_id: mineShop.orderId })),
        );
        await su.from("sales_invoices").where("id", a!.invoiceId).update({ order_id: null });
    });

    test("deleting a product or variation keeps the row and the tenant; a named customer cannot be deleted", async ({
        assert,
    }) => {
        const su = db.connection();
        const shop = await seedShop(TEST_TENANT_ID);
        const seeded = await seedInvoice(TEST_TENANT_ID, shop, 1500);

        await su.from("product_variations").where("id", shop.variationId).delete();
        let row = await su.from("sales_invoice_lines").where("id", seeded.lineId).firstOrFail();
        assert.isNull(row.variation_id);
        assert.equal(Number(row.variation_id_snapshot), shop.variationId, "a vanished variation stays recognisable");
        assert.equal(Number(row.tenant_id), TEST_TENANT_ID);

        await su.from("products").where("id", shop.productId).delete();
        row = await su.from("sales_invoice_lines").where("id", seeded.lineId).firstOrFail();
        assert.isNull(row.product_id);
        assert.equal(Number(row.tenant_id), TEST_TENANT_ID);

        assert.equal(await failureCode(() => su.from("customers").where("id", shop.customerId).delete()), "23503");

        await su.from("sales_invoices").where("id", seeded.invoiceId).update({ order_id: shop.orderId });
        await su.from("orders").where("id", shop.orderId).delete();
        const invoice = await su.from("sales_invoices").where("id", seeded.invoiceId).firstOrFail();
        assert.isNull(invoice.order_id, "a deleted order unlinks the document");
        assert.equal(Number(invoice.tenant_id), TEST_TENANT_ID);
        await su.from("sales_invoices").where("id", seeded.invoiceId).delete();
        created.orders = created.orders.filter((id) => id !== shop.orderId);
    });

    test("deleting a shop removes its documents in one statement", async ({ assert }) => {
        const trx = await db.connection().transaction();
        try {
            await trx.from("media").where("tenant_id", OTHER_TENANT_ID).delete();
            await trx.from("tenants").where("id", OTHER_TENANT_ID).delete();
            const left = await trx.from("sales_invoices").where("tenant_id", OTHER_TENANT_ID).count("* as n");
            assert.equal(Number(left[0].n), 0);
        } finally {
            await trx.rollback();
        }
        const kept = await db.connection().from("sales_invoices").where("tenant_id", OTHER_TENANT_ID).count("* as n");
        assert.equal(Number(kept[0].n), 2, "rolled back");
    });

    test("CHECKs hold the lifecycle, the closed sets and the money bounds", async ({ assert }) => {
        const su = db.connection();
        const [a] = mine;
        const update = (values: Record<string, unknown>) => () =>
            su.from("sales_invoices").where("id", a!.invoiceId).update(values);
        const updateLine = (values: Record<string, unknown>) => () =>
            su.from("sales_invoice_lines").where("id", a!.lineId).update(values);
        const now = DateTime.utc().toSQL();
        const checks: Array<[string, () => Promise<unknown>]> = [
            ["proforma without a number", update({ proforma_number: null })],
            ["open without a customer", update({ customer_id: null })],
            ["open without a buyer phone", update({ buyer: JSON.stringify({ first_name: "x" }) })],
            ["open without a link", update({ token_hash: null })],
            ["open without an expiry", update({ expires_at: null })],
            ["draft with a link", update({ status: "draft" })],
            ["paid while still a proforma", update({ status: "paid", paid_at: now, order_id: mineShop.orderId })],
            ["cancelled without cancelled_at", update({ status: "cancelled" })],
            ["unknown status", update({ status: "expired" })],
            ["unknown kind", update({ kind: "receipt" })],
            ["created via an unknown source", update({ created_via: "import" })],
            ["validity out of range", update({ validity_hours: 721 })],
            ["a none discount with a value", update({ discount_value: 10 })],
            ["a percent discount above 100 %", update({ discount_kind: "percent", discount_value: 10_001 })],
            ["requires_address out of step with shipping", update({ requires_address: true })],
            ["negative grand total", update({ grand_total: -10 })],
            ["fractional product quantity", updateLine({ quantity_milli: 1500 })],
            ["zero quantity", updateLine({ quantity_milli: 0 })],
            ["tax rate above 100 %", updateLine({ tax_rate_bp: 10_001 })],
            ["custom row with a product", updateLine({ kind: "custom" })],
            [
                "event by an unknown actor",
                () =>
                    su.table("sales_invoice_events").insert({
                        tenant_id: TEST_TENANT_ID,
                        invoice_id: a!.invoiceId,
                        type: "viewed",
                        version: 1,
                        actor_kind: "bot",
                    }),
            ],
        ];
        for (const [label, run] of checks) {
            assert.equal(await failureCode(run), "23514", label);
        }
        assert.isNull(
            await failureCode(update({ shipping_mode: "amount", requires_address: true, shipping_amount: 400_000 })),
            "shipping with an address step",
        );
        assert.isNull(
            await failureCode(
                updateLine({
                    kind: "custom",
                    product_id: null,
                    variation_id: null,
                    variation_id_snapshot: null,
                    quantity_milli: 2500,
                }),
            ),
        );
        assert.isNull(await failureCode(update({ status: "cancelled", cancelled_at: now })));
        await su
            .from("sales_invoices")
            .where("id", a!.invoiceId)
            .update({ status: "open", cancelled_at: null, shipping_mode: "none", requires_address: false, shipping_amount: 0 });
    });

    test("a paid document needs the invoice number, the payment time, the order and (when shipped) the address", async ({
        assert,
    }) => {
        const su = db.connection();
        const [, b] = mine;
        const now = DateTime.utc().toSQL();
        const paid = { status: "paid", kind: "invoice", invoice_number: 1007, paid_at: now, order_id: mineShop.orderId };
        assert.equal(
            await failureCode(() =>
                su
                    .from("sales_invoices")
                    .where("id", b!.invoiceId)
                    .update({ ...paid, invoice_number: null }),
            ),
            "23514",
        );
        assert.equal(
            await failureCode(() =>
                su
                    .from("sales_invoices")
                    .where("id", b!.invoiceId)
                    .update({ ...paid, shipping_mode: "amount", requires_address: true }),
            ),
            "23514",
            "shipped without an address",
        );
        assert.isNull(
            await failureCode(() => su.from("sales_invoices").where("id", b!.invoiceId).update(paid)),
            "the proforma number stays as the reference",
        );
        assert.equal(
            await failureCode(() =>
                su.from("sales_invoices").where("id", mine[0]!.invoiceId).update({ order_id: mineShop.orderId }),
            ),
            "23505",
            "one document per order",
        );
    });

    test("uniques: client_ref and numbers per shop, link hashes per shop", async ({ assert }) => {
        const su = db.connection();
        const ref = randomUUID();
        await su.table("sales_invoices").insert(draftRow(TEST_TENANT_ID, { client_ref: ref }));
        assert.equal(
            await failureCode(() => su.table("sales_invoices").insert(draftRow(TEST_TENANT_ID, { client_ref: ref }))),
            "23505",
        );
        assert.isNull(await failureCode(() => su.table("sales_invoices").insert(draftRow(OTHER_TENANT_ID, { client_ref: ref }))));
        assert.equal(
            await failureCode(() =>
                su.table("sales_invoices").insert(draftRow(TEST_TENANT_ID, { kind: "proforma", proforma_number: 1000 })),
            ),
            "23505",
        );
        assert.isNull(
            await failureCode(() =>
                su.table("sales_invoices").insert(draftRow(OTHER_TENANT_ID, { kind: "proforma", proforma_number: 1002 })),
            ),
        );
        await su.from("sales_invoices").where("client_ref", ref).delete();
        await su.from("sales_invoices").where({ tenant_id: OTHER_TENANT_ID, proforma_number: 1002 }).delete();
    });

    test("row positions may swap inside a transaction; a duplicate fails at commit", async ({ assert }) => {
        const [a] = mine;
        const [second] = await db
            .connection()
            .table("sales_invoice_lines")
            .insert({
                tenant_id: TEST_TENANT_ID,
                invoice_id: a!.invoiceId,
                position: 1,
                kind: "custom",
                name: "نصب",
                quantity_milli: 1000,
                unit_price: 800_000,
                tax_rate_bp: 0,
            })
            .returning("id");
        await asTenant(TEST_TENANT_ID, async (trx) => {
            await trx.from("sales_invoice_lines").where("id", a!.lineId).update({ position: 1 });
            await trx.from("sales_invoice_lines").where("id", Number(second.id)).update({ position: 0 });
        });
        const code = await failureCode(() =>
            asTenant(TEST_TENANT_ID, async (trx) => {
                await trx.from("sales_invoice_lines").where("id", a!.lineId).update({ position: 0 });
            }),
        );
        assert.equal(code, "23505");
        await db.connection().from("sales_invoice_lines").where("id", Number(second.id)).delete();
        await db.connection().from("sales_invoice_lines").where("id", a!.lineId).update({ position: 0 });
    });

    test("orders accept created_via sales_invoice; a manual discount line has no coupon", async ({ assert }) => {
        const su = db.connection();
        const [order] = await su
            .table("orders")
            .insert({ tenant_id: TEST_TENANT_ID, order_number: (orderNumber += 1), created_via: "sales_invoice" })
            .returning("id");
        const orderId = Number(order.id);
        created.orders.push(orderId);
        assert.equal(await failureCode(() => su.from("orders").where("id", orderId).update({ created_via: "phone" })), "23514");

        const [coupon] = await su
            .table("order_coupon_lines")
            .insert({ tenant_id: TEST_TENANT_ID, order_id: orderId, code_snapshot: "SAVE20", discount: 20_000 })
            .returning(["kind", "label"]);
        assert.equal(coupon.kind, "coupon", "existing writers default to a coupon line");
        assert.isNull(coupon.label);

        assert.isNull(
            await failureCode(() =>
                su.table("order_coupon_lines").insert({
                    tenant_id: TEST_TENANT_ID,
                    order_id: orderId,
                    kind: "manual",
                    coupon_id: null,
                    code_snapshot: "تخفیف فاکتور",
                    label: "تخفیف فاکتور",
                    discount: 100_000,
                }),
            ),
        );
        const [realCoupon] = await su
            .table("coupons")
            .insert({ tenant_id: TEST_TENANT_ID, code: `RLS${orderId}`, discount_type: "free_shipping" })
            .returning("id");
        assert.equal(
            await failureCode(() =>
                su.table("order_coupon_lines").insert({
                    tenant_id: TEST_TENANT_ID,
                    order_id: orderId,
                    kind: "manual",
                    coupon_id: Number(realCoupon.id),
                    code_snapshot: "x",
                    discount: 10,
                }),
            ),
            "23514",
            "a manual line never names a coupon",
        );
        await su.from("coupons").where("id", Number(realCoupon.id)).delete();
        assert.equal(
            await failureCode(() =>
                su
                    .table("order_coupon_lines")
                    .insert({ tenant_id: TEST_TENANT_ID, order_id: orderId, kind: "gift", code_snapshot: "x", discount: 10 }),
            ),
            "23514",
        );
    });
});

test.group("Sales invoice numbering", (group) => {
    group.each.setup(async () => {
        await db.connection().from("sales_invoices").where("tenant_id", TEST_TENANT_ID).delete();
        await db
            .connection()
            .from("tenant_number_counters")
            .where("tenant_id", TEST_TENANT_ID)
            .whereIn("kind", ["proforma", "sales_invoice"])
            .delete();
        return async () => {
            await db.connection().from("sales_invoices").where("tenant_id", TEST_TENANT_ID).delete();
        };
    });

    test("proforma and invoice counters start at 1000 and run independently of orders", async ({ assert }) => {
        await db.connection().transaction(async (trx) => {
            const order = await nextNumber("order", { client: trx, tenantId: TEST_TENANT_ID });
            assert.equal(await nextNumber("proforma", { client: trx, tenantId: TEST_TENANT_ID }), 1000);
            assert.equal(await nextNumber("proforma", { client: trx, tenantId: TEST_TENANT_ID }), 1001);
            assert.equal(await nextNumber("sales_invoice", { client: trx, tenantId: TEST_TENANT_ID }), 1000);
            assert.equal(await nextNumber("order", { client: trx, tenantId: TEST_TENANT_ID }), order + 1);
        });
    });

    test("each counter floors on the highest number already stored", async ({ assert }) => {
        await db
            .connection()
            .table("sales_invoices")
            .insert(draftRow(TEST_TENANT_ID, { kind: "proforma", proforma_number: 5000, invoice_number: 7000 }));
        await db.connection().transaction(async (trx) => {
            assert.equal(await nextNumber("proforma", { client: trx, tenantId: TEST_TENANT_ID }), 5001);
            assert.equal(await nextNumber("sales_invoice", { client: trx, tenantId: TEST_TENANT_ID }), 7001);
        });
    });
});
