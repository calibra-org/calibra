import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { test } from "@japa/runner";

import { isLazyTenantRequest } from "#middleware/tenant_context_middleware";
import { afterCommit, bustAfterCommit } from "#services/cache_invalidation";
import { isPubliclyVisibleQuantity, LOW_STOCK_PUBLIC_THRESHOLD, lowStockRemaining } from "#services/catalog/public_stock";
import { cacheOutcome } from "#services/request_stats";
import { runWithLazyTenant, TenantTrxNotOpenError } from "#services/tenant_context";

/** A stand-in transaction: records `after()` hooks and runs them on `commit()` (like Lucid). */
function fakeTrx() {
    const hooks: Record<string, Array<() => Promise<void>>> = { commit: [], rollback: [] };
    const trx = {
        isCompleted: false,
        after(event: "commit" | "rollback", handler: () => Promise<void>) {
            hooks[event]!.push(handler);
        },
        async commit() {
            trx.isCompleted = true;
            for (const hook of hooks.commit!) await hook();
        },
        async rollback() {
            trx.isCompleted = true;
            for (const hook of hooks.rollback!) await hook();
        },
    };
    return { trx, hooks, client: trx as unknown as TransactionClientContract };
}

test.group("Public stock", () => {
    const row = (stockQuantity: number, manageStock = true) => ({ stockQuantity, manageStock });

    test("only N left inside the public band, nothing outside it", ({ assert }) => {
        assert.equal(LOW_STOCK_PUBLIC_THRESHOLD, 5);
        assert.equal(lowStockRemaining([row(3)]), 3);
        assert.equal(lowStockRemaining([row(2), row(3)]), 5, "locations add up");
        assert.isNull(lowStockRemaining([row(6)]), "plenty stays private");
        assert.isNull(lowStockRemaining([row(0)]), "sold out is the stock status's job");
        assert.isNull(lowStockRemaining([row(2, false)]), "unmanaged stock has no count");
        assert.isNull(lowStockRemaining([row(2), row(1, false)]), "a partly unmanaged product has no count");
        assert.isNull(lowStockRemaining([]));
        assert.isNull(lowStockRemaining(undefined));
    });

    test("visible band boundaries", ({ assert }) => {
        assert.isFalse(isPubliclyVisibleQuantity(0));
        assert.isTrue(isPubliclyVisibleQuantity(1));
        assert.isTrue(isPubliclyVisibleQuantity(5));
        assert.isFalse(isPubliclyVisibleQuantity(6));
    });
});

test.group("Request stats", () => {
    test("cache outcome summarises a request's reads", ({ assert }) => {
        assert.equal(cacheOutcome({ cacheHits: 0, cacheMisses: 0 }), "none");
        assert.equal(cacheOutcome({ cacheHits: 3, cacheMisses: 0 }), "hit");
        assert.equal(cacheOutcome({ cacheHits: 3, cacheMisses: 1 }), "miss");
    });
});

test.group("Lazy tenant requests", () => {
    test("only anonymous GET/HEAD catalog reads run lazily", ({ assert }) => {
        for (const path of [
            "/api/v1/products",
            "/api/v1/products/facets",
            "/api/v1/products/some-slug",
            "/api/v1/products/12/variations",
            "/api/v1/categories",
            "/api/v1/categories/phones",
            "/api/v1/brands",
            "/api/v1/tags",
            "/api/v1/attributes",
            "/api/v1/attributes/3/terms",
            "/api/v1/currency",
            "/api/v1/collections/picks",
            "/api/v1/storefront/tenant",
            "/api/v1/storefront/design",
            "/api/v1/storefront/deals",
            "/api/v1/storefront/home-collections",
            "/api/v1/storefront/placements",
        ]) {
            assert.isTrue(isLazyTenantRequest("GET", path, undefined), path);
        }
        assert.isTrue(isLazyTenantRequest("HEAD", "/api/v1/products", undefined));
        assert.isFalse(isLazyTenantRequest("GET", "/api/v1/products", "Bearer x"), "signed in");
        assert.isFalse(isLazyTenantRequest("POST", "/api/v1/products/1/reviews", undefined));
        for (const path of [
            "/api/v1/products/1/reviews",
            "/api/v1/cart",
            "/api/v1/storefront/regions",
            "/api/v1/storefront/visits",
            "/api/v1/admin/products",
            "/api/v1/account/profile",
        ]) {
            assert.isFalse(isLazyTenantRequest("GET", path, undefined), path);
        }
    });

    test("the transaction opens once on demand, and never after close", async ({ assert }) => {
        let opened = 0;
        const { client } = fakeTrx();
        await runWithLazyTenant(
            1n,
            async () => {
                opened += 1;
                return client;
            },
            async (store) => {
                assert.isFalse(store.isOpen);
                assert.throws(() => store.trx, TenantTrxNotOpenError as never);
                const [a, b] = await Promise.all([store.ensure(), store.ensure()]);
                assert.strictEqual(a, b);
                assert.equal(opened, 1);
                assert.strictEqual(store.trx, client);
            },
        );

        await runWithLazyTenant(
            1n,
            async () => client,
            async (store) => {
                await store.close();
                await assert.rejects(() => store.ensure(), TenantTrxNotOpenError as never);
            },
        );
    });
});

test.group("bustAfterCommit", () => {
    test("with no transaction it deletes at once; with one it also defers a single coalesced delete", async ({ assert }) => {
        const { trx, hooks, client } = fakeTrx();
        await bustAfterCommit(["t1:a"], client);
        await bustAfterCommit(["t1:b", "t1:a"], client);
        assert.lengthOf(hooks.commit!, 1, "one commit hook per transaction");
        assert.lengthOf(hooks.rollback!, 1);
        await trx.commit();

        const second = fakeTrx();
        await bustAfterCommit([], second.client);
        assert.lengthOf(second.hooks.commit!, 0, "nothing to bust registers nothing");
    });

    test("afterCommit runs now and again after commit, and swallows errors", async ({ assert }) => {
        const { trx, client } = fakeTrx();
        let runs = 0;
        await afterCommit(async () => {
            runs += 1;
            if (runs === 2) throw new Error("boom");
        }, client);
        assert.equal(runs, 1);
        await trx.commit();
        assert.equal(runs, 2);
    });
});
