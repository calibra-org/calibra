import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import Product from "#models/product";
import { restampDriftedListingPrices } from "#services/catalog/listing_prices";
import { loadHonestDiscounts, PRICE_CAUSE } from "#services/recs/reference_price";
import { currentTrx } from "#services/tenant_context";
import { switchToAppRoleConnection } from "#tests/helpers/app_role";
import { createDeal } from "#tests/helpers/deals";
import { resetPhase05 } from "#tests/helpers/orders";
import { clearRecsFixtures, createShopProduct, ensureOtherTenant, inTenant, OTHER_TENANT_ID } from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

interface HistoryRow {
    regular_price: string;
    effective_price: string;
    cause: number;
}

async function history(productId: number): Promise<Array<{ regular: number; effective: number; cause: number }>> {
    const rows = (await db
        .connection("postgres_admin")
        .from("product_price_changes")
        .where("product_id", productId)
        .orderBy("changed_at", "asc")
        .select("regular_price", "effective_price", "cause")) as HistoryRow[];
    return rows.map((row) => ({
        regular: Number(row.regular_price),
        effective: Number(row.effective_price),
        cause: Number(row.cause),
    }));
}

test.group("Recs — price history (D23)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await clearRecsFixtures();
        await ensureOtherTenant();
    });

    test("a new product records one row, an unrelated edit none", async ({ assert }) => {
        const id = await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        assert.deepEqual(await history(id), [{ regular: 1_000_000, effective: 1_000_000, cause: PRICE_CAUSE.edit }]);

        await inTenant(TEST_TENANT_ID, async () => {
            const product = await Product.findOrFail(id);
            product.merge({ menuOrder: 5, featured: true });
            await product.save();
        });
        assert.lengthOf(await history(id), 1);
    });

    test("regular and sale price edits record the new regular and effective prices", async ({ assert }) => {
        const id = await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        await inTenant(TEST_TENANT_ID, async () => {
            const product = await Product.findOrFail(id);
            product.merge({ regularPrice: 1_200_000 });
            await product.save();
            product.merge({ salePrice: 900_000 });
            await product.save();
        });
        assert.deepEqual((await history(id)).slice(1), [
            { regular: 1_200_000, effective: 1_200_000, cause: PRICE_CAUSE.edit },
            { regular: 1_200_000, effective: 900_000, cause: PRICE_CAUSE.edit },
        ]);
    });

    test("a deal write records cause `deal`; a sale window that opens on the clock records `sale_window`", async ({ assert }) => {
        const dealt = await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        await inTenant(TEST_TENANT_ID, async () => {
            await createDeal({ id: dealt }, { dealPrice: 700_000 });
        });
        assert.deepEqual((await history(dealt)).at(-1), { regular: 1_000_000, effective: 700_000, cause: PRICE_CAUSE.deal });

        const timed = await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        await inTenant(TEST_TENANT_ID, async () => {
            const product = await Product.findOrFail(timed);
            product.merge({ salePrice: 800_000, saleStartsAt: DateTime.utc().plus({ hours: 1 }) });
            await product.save();
        });
        assert.lengthOf(await history(timed), 1, "a future sale changes no price yet");
        /** The window opens: move its start into the past without touching the price columns' trigger. */
        await db.connection("postgres_admin").rawQuery("ALTER TABLE products DISABLE TRIGGER products_current_price");
        try {
            await db
                .connection("postgres_admin")
                .from("products")
                .where("id", timed)
                .update({ sale_starts_at: DateTime.utc().minus({ minutes: 1 }).toSQL() });
        } finally {
            await db.connection("postgres_admin").rawQuery("ALTER TABLE products ENABLE TRIGGER products_current_price");
        }
        const before = await history(timed);
        await restampDriftedListingPrices();
        const after = await history(timed);
        assert.lengthOf(after, before.length + 1);
        assert.deepEqual(after.at(-1), { regular: 1_000_000, effective: 800_000, cause: PRICE_CAUSE.sale_window });
    });

    test("under the production role, a shop writes and reads only its own price history", async ({ assert }) => {
        const mine = await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        const theirs = await createShopProduct(OTHER_TENANT_ID, { regularPrice: 2_000_000 });
        const restore = await switchToAppRoleConnection();
        try {
            await inTenant(TEST_TENANT_ID, async () => {
                const product = await Product.findOrFail(mine);
                product.merge({ salePrice: 500_000 });
                await product.save();
            });
            const visible = await inTenant(TEST_TENANT_ID, async () =>
                currentTrx()
                    .from("product_price_changes")
                    .select("product_id")
                    .then((rows) => rows.map((row) => Number(row.product_id))),
            );
            assert.include(visible, mine);
            assert.notInclude(visible, theirs);
            const discounts = await inTenant(TEST_TENANT_ID, () => loadHonestDiscounts([mine, theirs]));
            assert.isTrue(discounts.has(mine));
            assert.isFalse(discounts.has(theirs), "another shop's product is invisible");
        } finally {
            await restore();
        }
        assert.equal((await history(mine)).at(-1)?.effective, 500_000);
    });

    test("loadHonestDiscounts measures a sale against the 30 days before it began", async ({ assert }) => {
        const id = await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        const admin = db.connection("postgres_admin");
        /** History: 1,000,000 → a 900,000 sale 20 days ago → back to 1,000,000 → today's 800,000 sale. */
        await admin.from("product_price_changes").where("product_id", id).delete();
        const at = (days: number) => DateTime.utc().minus({ days }).toSQL()!;
        await admin.table("product_price_changes").insert([
            {
                tenant_id: TEST_TENANT_ID,
                product_id: id,
                changed_at: at(90),
                regular_price: 1_000_000,
                effective_price: 1_000_000,
                cause: 0,
            },
            {
                tenant_id: TEST_TENANT_ID,
                product_id: id,
                changed_at: at(20),
                regular_price: 1_000_000,
                effective_price: 900_000,
                cause: 1,
            },
            {
                tenant_id: TEST_TENANT_ID,
                product_id: id,
                changed_at: at(15),
                regular_price: 1_000_000,
                effective_price: 1_000_000,
                cause: 1,
            },
        ]);
        await inTenant(TEST_TENANT_ID, async () => {
            const product = await Product.findOrFail(id);
            product.merge({ salePrice: 800_000 });
            await product.save();
        });
        const result = (await inTenant(TEST_TENANT_ID, () => loadHonestDiscounts([id]))).get(id)!;
        assert.equal(result.refPrice, 900_000);
        assert.closeTo(result.discount, 1 - 800_000 / 900_000, 1e-9);
        assert.isTrue(result.qualifies);
    });
});
