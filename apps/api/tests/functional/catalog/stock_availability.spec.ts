import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { UserFactory } from "#factories/user_factory";
import InventoryItem from "#models/inventory_item";
import type Product from "#models/product";
import type ProductVariation from "#models/product_variation";
import { summarizeStockStatuses } from "#services/catalog/stock_availability";
import InventoryService from "#services/inventory_service";
import { applyCreate, applyUpdate } from "#services/product_import/product_writer";
import { newCounters } from "#services/product_import/taxonomy_resolver";
import { currentTrx } from "#services/tenant_context";
import { createTaxableProduct, createVariation, resetWithFoundation } from "#tests/helpers/cart";
import { runInTestTenant } from "#tests/helpers/tenant";

/**
 * One definition of availability (migration `1750032000000_derived_stock_status`): the database
 * derives a managed row's status from quantity + backorders and stamps the product-level status, and
 * every reader (admin filter + facets, export, storefront filter, search) goes through that column.
 */

/** A variable product whose only inventory rows are its variations, with the given quantities. */
async function variableProduct(
    quantities: number[],
    backorders: "no" | "notify" = "no",
): Promise<{
    product: Product;
    variations: ProductVariation[];
}> {
    const product = await createTaxableProduct({ regularPrice: 1_000_000, type: "variable" });
    await InventoryItem.query().where("product_id", Number(product.id)).whereNull("variation_id").delete();
    const variations: ProductVariation[] = [];
    for (const quantity of quantities) {
        const variation = await createVariation(product, 1_000_000);
        await InventoryItem.query().where("variation_id", Number(variation.id)).update({ stock_quantity: quantity, backorders });
        variations.push(variation);
    }
    return { product, variations };
}

async function productStatus(product: Product): Promise<string> {
    const row = await db.from("products").where("id", Number(product.id)).select("stock_status").firstOrFail();
    return row.stock_status as string;
}

async function rowStatuses(product: Product): Promise<string[]> {
    const rows = await db.from("inventory_items").where("product_id", Number(product.id)).orderBy("id").select("stock_status");
    return rows.map((row) => row.stock_status as string);
}

test.group("Stock availability / one definition", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
    });

    test("a managed row's status follows its quantity and backorders, whatever a writer sends", async ({ assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const query = () => InventoryItem.query().where("product_id", Number(product.id));

        await query().update({ stock_quantity: 0, stock_status: "instock" });
        assert.deepEqual(await rowStatuses(product), ["outofstock"]);

        await db.rawQuery("UPDATE inventory_items SET stock_status = 'instock' WHERE product_id = ?", [Number(product.id)]);
        assert.deepEqual(await rowStatuses(product), ["outofstock"]);

        await query().update({ backorders: "notify" });
        assert.deepEqual(await rowStatuses(product), ["onbackorder"]);

        await query().update({ stock_quantity: 3, stock_status: "outofstock" });
        assert.deepEqual(await rowStatuses(product), ["instock"]);
        assert.equal(await productStatus(product), "instock");
    });

    test("an untracked row keeps the owner's status", async ({ assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        await InventoryItem.query()
            .where("product_id", Number(product.id))
            .update({ manage_stock: false, stock_quantity: 0, stock_status: "instock" });
        assert.deepEqual(await rowStatuses(product), ["instock"]);
        await InventoryItem.query().where("product_id", Number(product.id)).update({ stock_status: "outofstock" });
        assert.deepEqual(await rowStatuses(product), ["outofstock"]);
        assert.equal(await productStatus(product), "outofstock");
    });

    test("the database refuses a drifted managed row even with the trigger out of the way", async ({ assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const trx = await db.transaction();
        try {
            await trx.rawQuery("ALTER TABLE inventory_items DISABLE TRIGGER inventory_items_derive_status");
            await assert.rejects(
                () =>
                    trx.rawQuery("UPDATE inventory_items SET stock_quantity = 0, stock_status = 'instock' WHERE product_id = ?", [
                        Number(product.id),
                    ]),
                /inventory_items_stock_status_derived/,
            );
        } finally {
            await trx.rollback();
        }
    });

    test("product level: any variation in stock wins, then backorder, else sold out; no rows is in stock", async ({ assert }) => {
        const mixed = await variableProduct([0, 0, 4]);
        assert.equal(await productStatus(mixed.product), "instock");

        const soldOut = await variableProduct([0, 0]);
        assert.equal(await productStatus(soldOut.product), "outofstock");

        const backorder = await variableProduct([0, 0], "notify");
        assert.equal(await productStatus(backorder.product), "onbackorder");

        const unmanaged = await createTaxableProduct({ regularPrice: 1_000_000, virtual: true });
        assert.equal(await productStatus(unmanaged), "instock");

        /** Deleting the last in-stock variation's row re-stamps the product. */
        await InventoryItem.query().where("variation_id", Number(mixed.variations[2]!.id)).delete();
        assert.equal(await productStatus(mixed.product), "outofstock");
    });

    test("the in-memory rule matches the SQL rule", async ({ assert }) => {
        const cases: string[][] = [
            [],
            ["instock"],
            ["outofstock"],
            ["onbackorder"],
            ["outofstock", "onbackorder"],
            ["outofstock", "instock"],
        ];
        for (const statuses of cases) {
            const sql = await db.rawQuery(
                `SELECT CASE WHEN bool_or(s = 'instock') IS NOT FALSE THEN 'instock'
                             WHEN bool_or(s = 'onbackorder') THEN 'onbackorder' ELSE 'outofstock' END AS status
                   FROM unnest(?::text[]) AS s`,
                [statuses],
            );
            assert.equal(summarizeStockStatuses(statuses), sql.rows[0].status, statuses.join(","));
        }
        const fn = await db.rawQuery("SELECT calibra_inventory_stock_status(true, 0, 'yes', 'instock') AS s");
        assert.equal(fn.rows[0].s, "onbackorder");
    });

    test("an order decrement and a cancellation restock move the product between buckets", async ({ assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        await InventoryItem.query().where("product_id", Number(product.id)).update({ stock_quantity: 2 });
        const service = new InventoryService();

        await runInTestTenant(() => service.decrement({ productId: product.id }, 2, { kind: "order", id: 1 }));
        assert.deepEqual(await rowStatuses(product), ["outofstock"]);
        assert.equal(await productStatus(product), "outofstock");
        assert.equal((await runInTestTenant(() => service.snapshot({ productId: product.id }))).status, "outofstock");

        await runInTestTenant(() => service.increment({ productId: product.id }, 1, { kind: "refund", id: 1 }));
        assert.equal(await productStatus(product), "instock");
    });

    test("an import keeps the row consistent and only touches the columns it carries", async ({ assert }) => {
        const counters = newCounters();
        const created = await runInTestTenant(() =>
            applyCreate(
                currentTrx(),
                { sku: "IMP-STOCK-1", name: "وارداتی", stock_quantity: 0, stock_status: "instock" },
                "fa",
                counters,
                1,
            ),
        );
        const row = await db.from("inventory_items").where("product_id", created.productId).firstOrFail();
        assert.isTrue(row.manage_stock);
        assert.equal(row.stock_status, "outofstock");
        assert.equal(
            (await db.from("products").where("id", created.productId).select("stock_status").firstOrFail()).stock_status,
            "outofstock",
        );

        const existing = await db.from("products").where("id", created.productId).firstOrFail();
        await runInTestTenant(() => applyUpdate(currentTrx(), existing, { stock_quantity: 6 }, "fa", counters, 1));
        const restocked = await db.from("inventory_items").where("product_id", created.productId).firstOrFail();
        assert.equal(restocked.stock_status, "instock");
        assert.isTrue(restocked.manage_stock);

        /** A file without a quantity creates an untracked, in-stock row. */
        const plain = await runInTestTenant(() =>
            applyCreate(currentTrx(), { sku: "IMP-STOCK-2", name: "بدون موجودی" }, "fa", counters, 1),
        );
        const plainRow = await db.from("inventory_items").where("product_id", plain.productId).firstOrFail();
        assert.isFalse(plainRow.manage_stock);
        assert.equal(plainRow.stock_status, "instock");
    });
});

test.group("Stock availability / admin list, facets, export, storefront", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
    });

    test("each product lands in exactly one stock bucket and the facet counts add up", async ({ client, assert }) => {
        const admin = await UserFactory.apply("admin").create();
        const mixed = await variableProduct([0, 0, 3]);
        const soldOut = await variableProduct([0, 0]);
        const backorder = await variableProduct([0], "notify");
        const simpleOut = await createTaxableProduct({ regularPrice: 1_000_000, stockStatus: "outofstock" });
        const simpleIn = await createTaxableProduct({ regularPrice: 1_000_000 });

        const ids = (response: { body(): { data: { id: number }[] } }) =>
            response
                .body()
                .data.map((row) => row.id)
                .sort((a, b) => a - b);
        const sorted = (...products: Product[]) => products.map((p) => Number(p.id)).sort((a, b) => a - b);

        const out = await client
            .get("/api/v1/admin/products")
            .qs({ stock_status: "outofstock", include: "facet_counts" })
            .withGuard("api")
            .loginAs(admin);
        out.assertStatus(200);
        out.assertAgainstApiSpec();
        assert.deepEqual(ids(out), sorted(soldOut.product, simpleOut));
        for (const row of out.body().data as { stock_status: string }[]) assert.equal(row.stock_status, "out_of_stock");

        const facets = out.body().facets.stock_status as Record<string, number>;
        assert.deepEqual(facets, { instock: 2, outofstock: 2, onbackorder: 1 });
        const total = await client.get("/api/v1/admin/products").withGuard("api").loginAs(admin);
        assert.equal(facets.instock + facets.outofstock + facets.onbackorder, total.body().meta.total);

        const inStock = await client
            .get("/api/v1/admin/products")
            .qs({ stock_status: "instock" })
            .withGuard("api")
            .loginAs(admin);
        assert.deepEqual(ids(inStock), sorted(mixed.product, simpleIn));

        const onBackorder = await client
            .get("/api/v1/admin/products")
            .qs({ stock_status: "onbackorder" })
            .withGuard("api")
            .loginAs(admin);
        assert.deepEqual(ids(onBackorder), sorted(backorder.product));

        /** `stock_level` instock / outofstock are aliases of the same column. */
        const level = await client
            .get("/api/v1/admin/products")
            .qs({ stock_level: "outofstock" })
            .withGuard("api")
            .loginAs(admin);
        assert.deepEqual(ids(level), sorted(soldOut.product, simpleOut));

        /** `facets=` narrows the facet block. */
        const narrowed = await client
            .get("/api/v1/admin/products")
            .qs({ include: "facet_counts", facets: "stock_status" })
            .withGuard("api")
            .loginAs(admin);
        narrowed.assertStatus(200);
        assert.deepEqual(Object.keys(narrowed.body().facets), ["stock_status"]);
    });

    test("stock_level=low is tracked stock above zero at or under the row's or the shop's threshold", async ({
        client,
        assert,
    }) => {
        const admin = await UserFactory.apply("admin").create();
        const low = await createTaxableProduct({ regularPrice: 1_000_000 });
        await InventoryItem.query().where("product_id", Number(low.id)).update({ stock_quantity: 3 });
        const ownThreshold = await createTaxableProduct({ regularPrice: 1_000_000 });
        await InventoryItem.query()
            .where("product_id", Number(ownThreshold.id))
            .update({ stock_quantity: 8, low_stock_threshold: 10 });
        await createTaxableProduct({ regularPrice: 1_000_000, stockStatus: "outofstock" });
        await createTaxableProduct({ regularPrice: 1_000_000 });

        const response = await client.get("/api/v1/admin/products").qs({ stock_level: "low" }).withGuard("api").loginAs(admin);
        response.assertStatus(200);
        assert.sameMembers(
            response.body().data.map((row: { id: number }) => row.id),
            [Number(low.id), Number(ownThreshold.id)],
        );
        for (const row of response.body().data as { inventory: { low_stock: boolean } }[]) assert.isTrue(row.inventory.low_stock);
    });

    test("the export filters on the same product-level status", async ({ client, assert }) => {
        const admin = await UserFactory.apply("admin").create();
        await variableProduct([0, 5]);
        const soldOut = await variableProduct([0, 0]);

        const response = await client
            .get("/api/v1/admin/products/export/count")
            .qs({ "stock_status[]": "outofstock" })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        assert.equal(response.body().data.products, 1);

        const preview = await client
            .get("/api/v1/admin/products/export/count")
            .qs({ "stock_status[]": "instock" })
            .withGuard("api")
            .loginAs(admin);
        assert.equal(preview.body().data.products, 1);
        assert.isAbove(Number(soldOut.product.id), 0);
    });

    test("the storefront filter and the card badge read the product-level status", async ({ client, assert }) => {
        const mixed = await variableProduct([0, 2]);
        const soldOut = await variableProduct([0, 0]);

        const out = await client.get("/api/v1/products").qs({ stock_status: "out_of_stock" });
        out.assertStatus(200);
        assert.deepEqual(
            out.body().data.map((row: { id: number }) => row.id),
            [Number(soldOut.product.id)],
        );
        assert.equal(out.body().data[0].stock_status, "out_of_stock");

        const buyable = await client.get("/api/v1/products").qs({ stock_status: "in_stock" });
        const buyableIds = buyable.body().data.map((row: { id: number }) => row.id);
        assert.include(buyableIds, Number(mixed.product.id));
        assert.notInclude(buyableIds, Number(soldOut.product.id));
    });
});

test.group("Stock availability / admin stock editor", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
    });

    test("quick edit's stock settings round-trip through the ledger and back into the list row", async ({ client, assert }) => {
        const admin = await UserFactory.apply("admin").create();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const listRow = async () => {
            const response = await client
                .get("/api/v1/admin/products")
                .qs({ ids: String(product.id) })
                .withGuard("api")
                .loginAs(admin);
            response.assertStatus(200);
            response.assertAgainstApiSpec();
            return response.body().data[0] as {
                stock_status: string;
                inventory: { locations: Array<Record<string, unknown>> };
            };
        };

        const saved = await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: null, stock_quantity: 0, backorders: "notify", low_stock_threshold: 4 }] });
        saved.assertStatus(200);
        saved.assertAgainstApiSpec();
        assert.include(saved.body().data[0], {
            stock_quantity: 0,
            backorders: "notify",
            low_stock_threshold: 4,
            stock_status: "onbackorder",
        });

        /** The quantity went through the ledger, not a bare column write. */
        const movements = await db
            .from("inventory_movements")
            .join("inventory_items", "inventory_items.id", "inventory_movements.inventory_item_id")
            .where("inventory_items.product_id", Number(product.id))
            .select("inventory_movements.kind", "inventory_movements.quantity_delta");
        assert.deepEqual(
            movements.map((row) => [row.kind, Number(row.quantity_delta)]),
            [["adjustment", -100]],
        );

        let row = await listRow();
        assert.equal(row.stock_status, "on_backorder");
        assert.include(row.inventory.locations[0], { manage_stock: true, backorders: "notify", low_stock_threshold: 4 });

        /** Tracking off with the owner's status, then cleared threshold + tracking back on. */
        await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: null, manage_stock: false, stock_status: "outofstock" }] })
            .then((response) => response.assertStatus(200));
        row = await listRow();
        assert.equal(row.stock_status, "out_of_stock");
        assert.include(row.inventory.locations[0], { manage_stock: false, stock_status: "outofstock" });

        await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: null, manage_stock: true, stock_quantity: 12, low_stock_threshold: null }] })
            .then((response) => response.assertStatus(200));
        row = await listRow();
        assert.equal(row.stock_status, "in_stock");
        assert.include(row.inventory.locations[0], { manage_stock: true, stock_quantity: 12, low_stock_threshold: null });
    });

    test("a tracked row refuses a contradicting status; an untracked row takes the owner's pick", async ({ client, assert }) => {
        const admin = await UserFactory.apply("admin").create();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });

        const contradiction = await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: null, stock_quantity: 0, stock_status: "instock" }] });
        contradiction.assertStatus(422);
        assert.equal(contradiction.body().errors[0].code, "E_STOCK_STATUS_DERIVED");
        assert.deepEqual(await rowStatuses(product), ["instock"]);

        const matching = await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: null, stock_quantity: 0, stock_status: "outofstock" }] });
        matching.assertStatus(200);
        matching.assertAgainstApiSpec();
        assert.equal(matching.body().data[0].stock_status, "outofstock");
        assert.equal(await productStatus(product), "outofstock");

        const untracked = await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: null, manage_stock: false, stock_status: "onbackorder" }] });
        untracked.assertStatus(200);
        assert.equal(untracked.body().data[0].stock_status, "onbackorder");
        assert.equal(await productStatus(product), "onbackorder");

        /** Turning tracking back on hands the status to the quantity again. */
        const tracked = await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: null, manage_stock: true }] });
        tracked.assertStatus(200);
        assert.equal(tracked.body().data[0].stock_status, "outofstock");
    });
});
