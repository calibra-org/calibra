import cache from "@adonisjs/cache/services/main";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import SettingsService from "#services/settings_service";
import { createTaxableProduct } from "#tests/helpers/cart";
import { createDeal } from "#tests/helpers/deals";
import { runInTestTenant } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

async function setDealsFallback(value: boolean): Promise<void> {
    await runInTestTenant(() => new SettingsService().set("merchandising", "deals_fallback", value, "boolean"));
}

test.group("Storefront deals", (group) => {
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await cache.clear();
        return cleanup;
    });

    test("product payloads carry the live deal; the deal price beats the sale price", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000, salePrice: 900_000 });
        await createDeal(product, { dealPrice: 700_000, quantityCap: 50, quantitySold: 36, perOrderLimit: 2 });

        const list = await client.get("/api/v1/products");
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        const row = list.body().data.find((p: { id: number }) => p.id === Number(product.id));
        assert.equal(row.effective_price, 700_000);
        assert.isTrue(row.on_sale);
        assert.deepInclude(row.deal, { price: 700_000, quantity_cap: 50, sold_percent: 72, remaining: 14, per_order_limit: 2 });

        const detail = await client.get(`/api/v1/products/${product.id}`);
        detail.assertStatus(200);
        detail.assertAgainstApiSpec();
        assert.equal(detail.body().data.deal.price, 700_000);
    });

    test("a sold-out deal goes back to the normal price and drops out of deal=live", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        await createDeal(product, { dealPrice: 700_000, quantityCap: 5, quantitySold: 5 });
        const list = await client.get("/api/v1/products").qs({ deal: "live" });
        list.assertStatus(200);
        assert.lengthOf(list.body().data, 0);
        const detail = await client.get(`/api/v1/products/${product.id}`);
        assert.isNull(detail.body().data.deal);
        assert.equal(detail.body().data.effective_price, 1_000_000);
    });

    test("deal=live keeps the admin order; deal_ending and discount sort; min_discount filters", async ({ client, assert }) => {
        const a = await createTaxableProduct({ regularPrice: 1_000_000 });
        const b = await createTaxableProduct({ regularPrice: 1_000_000 });
        const c = await createTaxableProduct({ regularPrice: 1_000_000, salePrice: 950_000 });
        await createDeal(a, { dealPrice: 900_000, position: 1, endsAt: DateTime.utc().plus({ hours: 2 }) });
        await createDeal(b, { dealPrice: 500_000, position: 0, endsAt: DateTime.utc().plus({ hours: 5 }) });

        const live = await client.get("/api/v1/products").qs({ deal: "live" });
        live.assertAgainstApiSpec();
        assert.deepEqual(
            live.body().data.map((p: { id: number }) => p.id),
            [Number(b.id), Number(a.id)],
        );
        const ending = await client.get("/api/v1/products").qs({ deal: "live", sort: "deal_ending" });
        assert.equal(ending.body().data[0].id, Number(a.id));

        const biggest = await client.get("/api/v1/products").qs({ sort: "discount" });
        assert.deepEqual(
            biggest
                .body()
                .data.slice(0, 3)
                .map((p: { id: number }) => p.id),
            [Number(b.id), Number(a.id), Number(c.id)],
        );
        const discounted = await client.get("/api/v1/products").qs({ min_discount: 20 });
        assert.deepEqual(
            discounted.body().data.map((p: { id: number }) => p.id),
            [Number(b.id)],
        );
    });

    test("deals block: curated when a deal is live, with category tabs and the soonest end", async ({ client, assert }) => {
        const a = await createTaxableProduct({ regularPrice: 1_000_000 });
        await createTaxableProduct({ regularPrice: 1_000_000, salePrice: 800_000 });
        const endsAt = DateTime.utc().plus({ hours: 3 }).startOf("second");
        await createDeal(a, { dealPrice: 600_000, endsAt });

        const response = await client.get("/api/v1/storefront/deals");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.equal(data.source, "curated");
        assert.equal(data.total, 1);
        assert.deepEqual(
            data.products.map((p: { id: number }) => p.id),
            [Number(a.id)],
        );
        assert.equal(Date.parse(data.ends_at), endsAt.toMillis());
    });

    test("deals block: falls back to on-sale products, or nothing when the fallback is off", async ({ client, assert }) => {
        const onSale = await createTaxableProduct({ regularPrice: 1_000_000, salePrice: 800_000 });
        await createDeal(onSale, { startsAt: DateTime.utc().plus({ days: 1 }), endsAt: DateTime.utc().plus({ days: 2 }) });

        const automatic = await client.get("/api/v1/storefront/deals");
        automatic.assertAgainstApiSpec();
        assert.equal(automatic.body().data.source, "automatic");
        assert.deepEqual(
            automatic.body().data.products.map((p: { id: number }) => p.id),
            [Number(onSale.id)],
        );

        await setDealsFallback(false);
        const none = await client.get("/api/v1/storefront/deals");
        none.assertStatus(200);
        none.assertAgainstApiSpec();
        assert.equal(none.body().data.source, "none");
        assert.isFalse(none.body().data.fallback_enabled);
        assert.lengthOf(none.body().data.products, 0);
    });

    test("deals block cache: a warm hit is reused, a deal write busts it", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const cold = await client.get("/api/v1/storefront/deals");
        assert.equal(cold.body().data.source, "none");
        await createDeal(product);
        const warm = await client.get("/api/v1/storefront/deals");
        assert.equal(warm.body().data.source, "none", "served from the cache until something invalidates it");
        const { CacheInvalidation } = await import("#services/cache_invalidation");
        const { TEST_TENANT_ID } = await import("#tests/helpers/tenant");
        await CacheInvalidation.dealsChanged(TEST_TENANT_ID, [product.id]);
        const fresh = await client.get("/api/v1/storefront/deals");
        fresh.assertAgainstApiSpec();
        assert.equal(fresh.body().data.source, "curated");
    });
});
