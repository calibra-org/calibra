import cache from "@adonisjs/cache/services/main";
import { test } from "@japa/runner";

import InventoryItem from "#models/inventory_item";
import Product from "#models/product";
import ProductVariationAttribute from "#models/product_variation_attribute";
import User from "#models/user";
import { createVariation } from "#tests/helpers/cart";
import { truncateAndCleanup } from "#tests/helpers/truncate";

import { createAdmin, createAttributeWithTerm, createBrand, createCategory, createProduct } from "../../catalog/helpers.js";

interface PickerRow {
    id: number;
    name: string;
    name_secondary: string | null;
    sku: string | null;
    price: number | null;
    price_max: number | null;
    stock_status: string;
    variation_count: number;
    brand: string | null;
    deleted: boolean;
    match: string | null;
    matched_variation: { id: number; sku: string | null } | null;
}

interface PickerBody {
    data: PickerRow[];
    meta: { page: number; limit: number; total: number; lastPage: number; mode: string; fuzzy: boolean };
}

const PICKER = "/api/v1/admin/products/picker";

async function withSku(product: Product, sku: string, gtin: string | null = null): Promise<Product> {
    product.sku = sku;
    product.gtin = gtin;
    await product.save();
    return product;
}

test.group("Admin product picker", (group) => {
    let admin: User;
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await cache.clear();
        admin = await createAdmin();
        return cleanup;
    });

    const search = (client: { get: (url: string) => any }, qs: Record<string, string | number | boolean>) =>
        client.get(PICKER).qs(qs).loginAs(admin).header("Accept-Language", "fa");

    test("requires an owner of the shop", async ({ client }) => {
        (await client.get(PICKER)).assertStatus(401);
        const shopper = await User.create({
            email: "shopper@picker.test",
            passwordHash: "Passw0rd1!",
            role: "customer",
            locale: "fa",
        });
        (await client.get(PICKER).loginAs(shopper)).assertStatus(401);
        (await client.get("/api/v1/admin/products/1/picker-variations").loginAs(shopper)).assertStatus(401);
    });

    test("finds a product however the Persian is typed", async ({ client, assert }) => {
        const pad = await createProduct({ fa: { name: "دسته بازی پلی استیشن ۵ سونی" }, en: { name: "Sony PS5 DualSense" } });
        await createProduct({ fa: { name: "کیف لپ تاپ" }, en: { name: "Laptop bag" } });

        for (const q of ["پلی استیشن", "پلي استيشن", "پلی‌استیشن", "استیشن 5", "dualsense"]) {
            const res = await search(client, { q });
            res.assertStatus(200);
            res.assertAgainstApiSpec();
            const body = res.body() as PickerBody;
            assert.deepEqual(
                body.data.map((row) => row.id),
                [Number(pad.id)],
                q,
            );
            assert.equal(body.meta.mode, "search");
            assert.isFalse(body.meta.fuzzy);
        }
        const res = await search(client, { q: "پلی استیشن" });
        const [row] = (res.body() as PickerBody).data;
        assert.equal(row!.name, "دسته بازی پلی استیشن ۵ سونی");
        assert.equal(row!.name_secondary, "Sony PS5 DualSense");
        assert.equal(row!.match, "name");
    });

    test("ranks an exact SKU first, then a code prefix, then names", async ({ client, assert }) => {
        const byName = await createProduct({ fa: { name: "کابل AB-100 اضافه" }, en: { name: "Cable" } });
        const prefix = await withSku(await createProduct({ fa: { name: "شارژر" }, en: { name: "Charger" } }), "AB-1001");
        const exact = await withSku(await createProduct({ fa: { name: "هدفون" }, en: { name: "Headphones" } }), "AB-100");

        const res = await search(client, { q: "ab-100" });
        res.assertStatus(200);
        const rows = (res.body() as PickerBody).data;
        assert.deepEqual(
            rows.map((row) => row.id),
            [Number(exact.id), Number(prefix.id), Number(byName.id)],
        );
        assert.deepEqual(
            rows.map((row) => row.match),
            ["code", "code", "name"],
        );
    });

    test("matches a GTIN and a version's SKU, and names the version", async ({ client, assert }) => {
        const product = await createProduct({ fa: { name: "گوشی" }, en: { name: "Phone" }, type: "variable" });
        await withSku(product, "PH-1", "6260000000017");
        const variation = await createVariation(product, 2_000_000);
        variation.sku = "PH-1-BLACK";
        await variation.save();

        const byGtin = (await search(client, { q: "۶۲۶۰۰۰۰۰۰۰۰۱۷" }).then((r: any) => r.body())) as PickerBody;
        assert.deepEqual(
            byGtin.data.map((row) => row.id),
            [Number(product.id)],
        );

        const res = await search(client, { q: "ph-1-black" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const [row] = (res.body() as PickerBody).data;
        assert.equal(row!.match, "variation");
        assert.deepEqual(row!.matched_variation, { id: Number(variation.id), sku: "PH-1-BLACK" });
        assert.equal(row!.variation_count, 1);
        assert.equal(row!.price, 2_000_000);
    });

    test("matches brand and category names", async ({ client, assert }) => {
        const product = await createProduct({ fa: { name: "اسپیکر" }, en: { name: "Speaker" } });
        const brand = await createBrand({ fa: { name: "شیائومی", slug: "xiaomi" }, en: { name: "Xiaomi", slug: "xiaomi" } });
        await product.related("brands").attach([String(brand.id)]);
        await createCategory({ fa: { name: "صوتی", slug: "audio" }, en: { name: "Audio", slug: "audio" }, products: [product] });

        const byBrand = (await search(client, { q: "xiaomi" }).then((r: any) => r.body())) as PickerBody;
        assert.deepEqual(
            byBrand.data.map((row) => row.id),
            [Number(product.id)],
        );
        assert.equal(byBrand.data[0]!.brand, "شیائومی");
        const mixed = (await search(client, { q: "اسپیکر صوتی" }).then((r: any) => r.body())) as PickerBody;
        assert.deepEqual(
            mixed.data.map((row) => row.id),
            [Number(product.id)],
        );
    });

    test("matches a word written in the other script, before any typo retry", async ({ client, assert }) => {
        const phone = await createProduct({ fa: { name: "گوشی موبایل اپل مدل iPhone 16" }, en: { name: "Apple iPhone 16" } });
        const casing = await createProduct({ fa: { name: "قاب آیفون شفاف" }, en: { name: "Clear case" } });
        await createProduct({ fa: { name: "آیکون لایت طرح GAME OVER" }, en: { name: "Icon light" } });

        const persian = await search(client, { q: "آیفون" });
        persian.assertStatus(200);
        persian.assertAgainstApiSpec();
        const body = persian.body() as PickerBody;
        assert.sameMembers(
            body.data.map((row) => row.id),
            [Number(phone.id), Number(casing.id)],
        );
        assert.isFalse(body.meta.fuzzy);

        const latin = (await search(client, { q: "iphone 16" }).then((r: any) => r.body())) as PickerBody;
        assert.deepEqual(
            latin.data.map((row) => row.id),
            [Number(phone.id)],
        );
        const typed = (await search(client, { q: "ایفون ۱۶" }).then((r: any) => r.body())) as PickerBody;
        assert.deepEqual(
            typed.data.map((row) => row.id),
            [Number(phone.id)],
        );
    });

    test("retries one typo away when nothing matches, and says so", async ({ client, assert }) => {
        const product = await createProduct({ fa: { name: "گوشی سامسونگ" }, en: { name: "Samsung Galaxy" } });
        await createProduct({ fa: { name: "کیف" }, en: { name: "Bag" } });

        for (const q of ["samsng", "smasung", "samsunk", "سامسونک"]) {
            const res = await search(client, { q });
            res.assertStatus(200);
            res.assertAgainstApiSpec();
            const body = res.body() as PickerBody;
            assert.deepEqual(
                body.data.map((row) => row.id),
                [Number(product.id)],
                q,
            );
            assert.isTrue(body.meta.fuzzy, q);
        }
        const none = (await search(client, { q: "xyz" }).then((r: any) => r.body())) as PickerBody;
        assert.lengthOf(none.data, 0);
        assert.isFalse(none.meta.fuzzy);
    });

    test("filters by status, stock and category (with sub-categories), and pages", async ({ client, assert }) => {
        const draft = await createProduct({ fa: { name: "محصول پیش‌نویس" }, en: { name: "Draft" }, status: "draft" });
        const soldOut = await createProduct({ fa: { name: "محصول ناموجود" }, en: { name: "Sold out" } });
        await InventoryItem.create({
            productId: soldOut.id,
            variationId: null,
            locationId: null,
            stockQuantity: 0,
            manageStock: true,
            backorders: "no",
            lowStockThreshold: null,
            stockStatus: "outofstock",
        });
        const inChild = await createProduct({ fa: { name: "محصول زیر دسته" }, en: { name: "Child" } });
        const parent = await createCategory({ fa: { name: "والد", slug: "parent" }, en: { name: "Parent", slug: "parent" } });
        await createCategory({
            fa: { name: "فرزند", slug: "child" },
            en: { name: "Child", slug: "child" },
            parentId: parent.id,
            products: [inChild],
        });

        const drafts = (await search(client, { q: "محصول", status: "draft" }).then((r: any) => r.body())) as PickerBody;
        assert.deepEqual(
            drafts.data.map((row) => row.id),
            [Number(draft.id)],
        );

        const inStock = (await search(client, { q: "محصول", in_stock: 1 }).then((r: any) => r.body())) as PickerBody;
        assert.notInclude(
            inStock.data.map((row) => row.id),
            Number(soldOut.id),
        );
        const all = (await search(client, { q: "محصول" }).then((r: any) => r.body())) as PickerBody;
        const soldOutRow = all.data.find((row) => row.id === Number(soldOut.id));
        assert.equal(soldOutRow?.stock_status, "out_of_stock");
        /** Ties go to published first (the draft is last), then in stock: the sold-out one follows the live one. */
        assert.deepEqual(
            all.data.map((row) => row.id),
            [Number(inChild.id), Number(soldOut.id), Number(draft.id)],
        );

        const inParent = (await search(client, { category: Number(parent.id) }).then((r: any) => r.body())) as PickerBody;
        assert.deepEqual(
            inParent.data.map((row) => row.id),
            [Number(inChild.id)],
        );

        const page2 = await search(client, { q: "محصول", limit: 1, page: 2 });
        page2.assertStatus(200);
        page2.assertAgainstApiSpec();
        const body = page2.body() as PickerBody;
        assert.lengthOf(body.data, 1);
        assert.deepInclude(body.meta, { page: 2, limit: 1, total: 3, lastPage: 3 });
        const past = (await search(client, { q: "محصول", limit: 1, page: 9 }).then((r: any) => r.body())) as PickerBody;
        assert.lengthOf(past.data, 0);
        assert.equal(past.meta.total, 3);

        (await search(client, { limit: 51 })).assertStatus(422);
    });

    test("suggests without a query and describes ids in order, trashed included", async ({ client, assert }) => {
        const first = await createProduct({ fa: { name: "اول" }, en: { name: "First" } });
        const second = await createProduct({ fa: { name: "دوم" }, en: { name: "Second" } });
        const gone = await createProduct({ fa: { name: "حذف شده" }, en: { name: "Gone" } });
        await Product.query().where("id", String(gone.id)).update({ deletedAt: new Date() });

        const suggest = await search(client, {});
        suggest.assertStatus(200);
        suggest.assertAgainstApiSpec();
        const suggested = suggest.body() as PickerBody;
        assert.equal(suggested.meta.mode, "suggest");
        assert.sameMembers(
            suggested.data.map((row) => row.id),
            [Number(first.id), Number(second.id)],
        );
        assert.isTrue(suggested.data.every((row) => row.match === null));

        const res = await search(client, { ids: `${second.id},${gone.id},999999,${first.id}` });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body() as PickerBody;
        assert.equal(body.meta.mode, "ids");
        assert.deepEqual(
            body.data.map((row) => [row.id, row.deleted]),
            [
                [Number(second.id), false],
                [Number(gone.id), true],
                [Number(first.id), false],
            ],
        );
    });

    test("lists a product's versions with their term labels", async ({ client, assert }) => {
        const product = await createProduct({ fa: { name: "تیشرت" }, en: { name: "T-shirt" }, type: "variable" });
        const { attribute, term } = await createAttributeWithTerm({
            code: "color",
            attrFa: "رنگ",
            attrEn: "Color",
            term: { fa: "مشکی", en: "Black", slug: "black" },
        });
        const variation = await createVariation(product, 500_000);
        await ProductVariationAttribute.create({ variationId: variation.id, attributeId: attribute.id, termId: term.id });

        const res = await client
            .get(`/api/v1/admin/products/${product.id}/picker-variations`)
            .loginAs(admin)
            .header("Accept-Language", "fa");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const [row] = (res.body() as { data: Array<{ id: number; label: string; price: number; stock_status: string }> }).data;
        assert.equal(row!.id, Number(variation.id));
        assert.equal(row!.label, "مشکی");
        assert.equal(row!.price, 500_000);
        assert.equal(row!.stock_status, "in_stock");

        (await client.get("/api/v1/admin/products/999999/picker-variations").loginAs(admin)).assertStatus(404);
    });
});
