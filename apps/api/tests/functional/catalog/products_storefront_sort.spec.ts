import { test } from "@japa/runner";
import { DateTime } from "luxon";

import InventoryItem from "#models/inventory_item";
import type Product from "#models/product";
import { truncateAndCleanup } from "#tests/helpers/truncate";

import { createProduct } from "./helpers.js";

async function stock(product: Product, stockStatus: "instock" | "outofstock" | "onbackorder"): Promise<void> {
    await InventoryItem.create({
        productId: product.id,
        variationId: null,
        locationId: null,
        stockQuantity: stockStatus === "instock" ? 5 : 0,
        manageStock: true,
        backorders: stockStatus === "onbackorder" ? "notify" : "no",
        stockStatus,
    });
}

function names(response: { body(): { data: { name: string }[] } }): string[] {
    return response.body().data.map((row) => row.name);
}

test.group("GET /api/v1/products — storefront sort + stock", (group) => {
    group.each.setup(async () => truncateAndCleanup());

    test("sort=price_asc / price_desc order by the current (sale-aware) price", async ({ client, assert }) => {
        await createProduct({ fa: { name: "الف", slug: "s-a" }, en: { name: "Mid", slug: "s-a-en" }, regularPrice: 2_000_000 });
        await createProduct({
            fa: { name: "ب", slug: "s-b" },
            en: { name: "SaleCheap", slug: "s-b-en" },
            regularPrice: 9_000_000,
            salePrice: 1_000_000,
        });
        await createProduct({ fa: { name: "پ", slug: "s-c" }, en: { name: "Dear", slug: "s-c-en" }, regularPrice: 5_000_000 });

        const asc = await client.get("/api/v1/products?sort=price_asc").header("Accept-Language", "en");
        asc.assertStatus(200);
        asc.assertAgainstApiSpec();
        assert.deepEqual(names(asc), ["SaleCheap", "Mid", "Dear"]);

        const desc = await client.get("/api/v1/products?sort=price_desc").header("Accept-Language", "en");
        assert.deepEqual(names(desc), ["Dear", "Mid", "SaleCheap"]);
    });

    test("sort=newest / oldest order by creation time", async ({ client, assert }) => {
        const old = await createProduct({ fa: { name: "قدیمی", slug: "n-old" }, en: { name: "Old", slug: "n-old-en" } });
        old.createdAt = DateTime.utc().minus({ days: 3 });
        await old.save();
        await createProduct({ fa: { name: "جدید", slug: "n-new" }, en: { name: "New", slug: "n-new-en" } });

        const newest = await client.get("/api/v1/products?sort=newest").header("Accept-Language", "en");
        assert.deepEqual(names(newest), ["New", "Old"]);
        const oldest = await client.get("/api/v1/products?sort=oldest").header("Accept-Language", "en");
        assert.deepEqual(names(oldest), ["Old", "New"]);
    });

    test("sort=featured puts featured products first", async ({ client, assert }) => {
        await createProduct({ fa: { name: "عادی", slug: "f-plain" }, en: { name: "Plain", slug: "f-plain-en" } });
        await createProduct({ fa: { name: "ویژه", slug: "f-star" }, en: { name: "Star", slug: "f-star-en" }, featured: true });
        const response = await client.get("/api/v1/products?sort=featured").header("Accept-Language", "en");
        assert.equal(names(response)[0], "Star");
    });

    test("min_price / max_price compare against the sale price when one is set", async ({ client, assert }) => {
        await createProduct({
            fa: { name: "حراج", slug: "p-sale" },
            en: { name: "OnSale", slug: "p-sale-en" },
            regularPrice: 9_000_000,
            salePrice: 1_000_000,
        });
        await createProduct({
            fa: { name: "گران", slug: "p-dear" },
            en: { name: "Dear", slug: "p-dear-en" },
            regularPrice: 9_000_000,
        });
        const response = await client.get("/api/v1/products?max_price=2000000").header("Accept-Language", "en");
        assert.deepEqual(names(response), ["OnSale"]);
    });

    test("stock_status=in_stock (documented wire value) keeps in-stock and unmanaged products", async ({ client, assert }) => {
        const inStock = await createProduct({ fa: { name: "موجود", slug: "st-in" }, en: { name: "In", slug: "st-in-en" } });
        const out = await createProduct({ fa: { name: "ناموجود", slug: "st-out" }, en: { name: "Out", slug: "st-out-en" } });
        await createProduct({ fa: { name: "بدون انبار", slug: "st-free" }, en: { name: "Unmanaged", slug: "st-free-en" } });
        await stock(inStock, "instock");
        await stock(out, "outofstock");

        const response = await client.get("/api/v1/products?stock_status=in_stock").header("Accept-Language", "en");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.sameMembers(names(response), ["In", "Unmanaged"]);

        const outResponse = await client.get("/api/v1/products?stock_status=out_of_stock").header("Accept-Language", "en");
        assert.deepEqual(names(outResponse), ["Out"]);
    });

    test("cards and the detail page carry a stock_status", async ({ client, assert }) => {
        const out = await createProduct({ fa: { name: "ناموجود", slug: "ss-out" }, en: { name: "Out", slug: "ss-out-en" } });
        await createProduct({ fa: { name: "آزاد", slug: "ss-free" }, en: { name: "Free", slug: "ss-free-en" } });
        await stock(out, "outofstock");

        const list = await client.get("/api/v1/products?sort=oldest").header("Accept-Language", "en");
        const byName = Object.fromEntries(
            list.body().data.map((row: { name: string; stock_status: string | null }) => [row.name, row.stock_status]),
        );
        assert.equal(byName.Out, "out_of_stock");
        assert.equal(byName.Free, "in_stock");

        const detail = await client.get("/api/v1/products/ss-out-en").header("Accept-Language", "en");
        detail.assertStatus(200);
        detail.assertAgainstApiSpec();
        assert.equal(detail.body().data.stock_status, "out_of_stock");
    });
});
