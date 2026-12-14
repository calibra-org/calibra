import { test } from "@japa/runner";

import { CacheTags } from "#services/cache_keys";
import { signRevalidateBody, verifyRevalidateSignature } from "#services/storefront_revalidate/signature";
import {
    isValidShopSlug,
    kindTag,
    shopTag,
    type StorefrontTagKind,
    storefrontKindsByTenant,
    wireTags,
} from "#services/storefront_revalidate/tags";
import { TenantCoalescer } from "#services/tenant_coalescer";

/** The receiver's acceptance rule for a tag of `slug` (performance.md §8.5). */
function receiverAccepts(slug: string, tag: string): boolean {
    if (tag === `t:${slug}`) return true;
    return new RegExp(`^t:${slug}:[a-z-]+(:[A-Za-z0-9_-]{1,64})?$`).test(tag);
}

test.group("Storefront revalidation — API tag → storefront tag mapping", () => {
    test("maps each public API tag to its storefront kinds, grouped by tenant", ({ assert }) => {
        const map = storefrontKindsByTenant([
            CacheTags.catalogProducts(4),
            CacheTags.catalogProduct(4, 812),
            CacheTags.catalogReviews(4, 812),
            CacheTags.catalogCategories(4),
            CacheTags.catalogTaxonomy(4),
            CacheTags.shippingZones(4),
            CacheTags.currency(4),
            CacheTags.storefrontTenant(4),
            CacheTags.storefrontDesign(4),
            CacheTags.merchandisingCollections(4),
            CacheTags.merchandisingDeals(4),
        ]);
        assert.deepEqual([...map.keys()], ["4"]);
        assert.sameMembers(
            [...map.get("4")!],
            [
                "catalog",
                "collections",
                "product:812",
                "reviews:812",
                "categories",
                "taxonomy",
                "shipping",
                "tenant",
                "design",
                "deals",
            ],
        );
    });

    test("maps the content page tags: index, one page, embedded refs, the sitemap", ({ assert }) => {
        const map = storefrontKindsByTenant([
            CacheTags.storefrontPageIndex(4),
            CacheTags.storefrontPage(4, 17),
            CacheTags.storefrontPageRefs(4),
            CacheTags.storefrontSitemap(4),
        ]);
        assert.sameMembers([...map.get("4")!], ["pages", "page:17", "pagerefs", "sitemap"]);
        const tags = wireTags("electro", { purge: false, kinds: map.get("4")! }, 100);
        assert.deepEqual(tags, ["t:electro:page:17", "t:electro:pagerefs", "t:electro:pages", "t:electro:sitemap"]);
        for (const tag of tags) assert.isTrue(receiverAccepts("electro", tag), tag);
    });

    test("maps the blog tags: index, one post, the lists, embedded refs, the taxonomy", ({ assert }) => {
        const map = storefrontKindsByTenant([
            CacheTags.storefrontPostIndex(4),
            CacheTags.storefrontPost(4, 23),
            CacheTags.storefrontPosts(4),
            CacheTags.storefrontPostRefs(4),
            CacheTags.storefrontPostTaxonomy(4),
        ]);
        assert.sameMembers([...map.get("4")!], ["postindex", "post:23", "posts", "postrefs", "posttax"]);
        const tags = wireTags("electro", { purge: false, kinds: map.get("4")! }, 100);
        assert.deepEqual(tags, [
            "t:electro:post:23",
            "t:electro:postindex",
            "t:electro:postrefs",
            "t:electro:posts",
            "t:electro:posttax",
        ]);
        for (const tag of tags) assert.isTrue(receiverAccepts("electro", tag), tag);
        for (const tag of tags) assert.isFalse(receiverAccepts("aurora", tag), tag);
    });

    test("never mixes tenants: each API tag lands under its own tenant id", ({ assert }) => {
        const map = storefrontKindsByTenant([CacheTags.catalogProduct(4, 1), CacheTags.catalogProduct(5, 2)]);
        assert.deepEqual([...map.get("4")!], ["product:1"]);
        assert.deepEqual([...map.get("5")!], ["product:2"]);
    });

    test("admin-only and tenant-less tags reach no shop", ({ assert }) => {
        const map = storefrontKindsByTenant([
            CacheTags.adminReports(4),
            CacheTags.adminCustomers(4),
            CacheTags.adminCustomer(4, 9),
            CacheTags.regionalProvinces(4),
            CacheTags.settingsGroup("general", 4),
            CacheTags.tenants,
            "global:catalog:products",
        ]);
        assert.equal(map.size, 0);
    });
});

test.group("Storefront revalidation — wire tags", () => {
    test("every tag carries the shop slug and passes the receiver's namespace guard", ({ assert }) => {
        const kinds = new Set<StorefrontTagKind>(["catalog", "product:812", "reviews:3", "collections", "tenant"]);
        const tags = wireTags("electro", { purge: false, kinds }, 100);
        assert.deepEqual(tags, [
            "t:electro:catalog",
            "t:electro:collections",
            "t:electro:product:812",
            "t:electro:reviews:3",
            "t:electro:tenant",
        ]);
        for (const tag of tags) assert.isTrue(receiverAccepts("electro", tag), tag);
        for (const tag of tags) assert.isFalse(receiverAccepts("aurora", tag), `${tag} must not pass for another shop`);
    });

    test("a purge sends only the bare shop tag", ({ assert }) => {
        assert.deepEqual(wireTags("electro", { purge: true, kinds: new Set(["catalog"]) }, 100), ["t:electro"]);
    });

    test("too many tags collapse to a shop purge", ({ assert }) => {
        const kinds = new Set<StorefrontTagKind>(Array.from({ length: 101 }, (_, i) => `product:${i + 1}` as const));
        assert.deepEqual(wireTags("electro", { purge: false, kinds }, 100), ["t:electro"]);
        kinds.delete("product:1");
        assert.lengthOf(wireTags("electro", { purge: false, kinds }, 100), 100);
    });

    test("refuses slugs and kinds the receiver would reject", ({ assert }) => {
        assert.isTrue(isValidShopSlug("cache-tenant-b"));
        for (const slug of ["", "a", "-x", "x-", "UPPER", "a:b", "a/b", "x".repeat(41)]) {
            assert.isFalse(isValidShopSlug(slug), slug);
            assert.throws(() => shopTag(slug));
        }
        assert.throws(() => kindTag("electro", "catalog:a:b" as StorefrontTagKind));
        assert.throws(() => kindTag("electro", "Catalog" as StorefrontTagKind));
    });
});

test.group("Storefront revalidation — signature", () => {
    const secret = "s3cret-for-tests";
    const body = JSON.stringify({ id: "abc", tenant_slug: "electro", tags: ["t:electro:catalog"] });

    test("signs t + '.' + body and verifies inside the window", ({ assert }) => {
        const header = signRevalidateBody(body, secret, 1_700_000_000);
        assert.match(header, /^t=1700000000,v1=[0-9a-f]{64}$/);
        assert.isTrue(verifyRevalidateSignature(body, header, secret, 1_700_000_000));
        assert.isTrue(verifyRevalidateSignature(body, header, secret, 1_700_000_300));
    });

    test("rejects a stale or future timestamp, a changed body, a wrong secret and junk", ({ assert }) => {
        const header = signRevalidateBody(body, secret, 1_700_000_000);
        assert.isFalse(verifyRevalidateSignature(body, header, secret, 1_700_000_301));
        assert.isFalse(verifyRevalidateSignature(body, header, secret, 1_699_999_699));
        assert.isFalse(verifyRevalidateSignature(body.replace("electro", "aurora"), header, secret, 1_700_000_000));
        assert.isFalse(verifyRevalidateSignature(body, header, "other-secret", 1_700_000_000));
        assert.isFalse(verifyRevalidateSignature(body, header.replace(/t=\d+/, "t=1700000001"), secret, 1_700_000_000));
        for (const junk of [null, "", "v1=abc", "t=abc,v1=", "t=1700000000"]) {
            assert.isFalse(verifyRevalidateSignature(body, junk, secret, 1_700_000_000));
        }
    });
});

test.group("TenantCoalescer", () => {
    function make(windowMs = 20) {
        const flushed: Array<{ tenant: string; values: number[] }> = [];
        const coalescer = new TenantCoalescer<Set<number>>({
            name: "test",
            windowMs: () => windowMs,
            empty: () => new Set(),
            merge: (into, next) => {
                for (const v of next) into.add(v);
                return into;
            },
            flush: async (tenant, values) => {
                flushed.push({ tenant, values: [...values].sort() });
            },
        });
        return { coalescer, flushed };
    }

    test("merges a burst for one tenant into a single flush after the window", async ({ assert }) => {
        const { coalescer, flushed } = make();
        coalescer.add(4, new Set([1]));
        coalescer.add("4", new Set([2]));
        coalescer.add(4n, new Set([1, 3]));
        assert.lengthOf(flushed, 0);
        await new Promise((resolve) => setTimeout(resolve, 60));
        assert.deepEqual(flushed, [{ tenant: "4", values: [1, 2, 3] }]);
    });

    test("keeps tenants apart and drains on demand", async ({ assert }) => {
        const { coalescer, flushed } = make(10_000);
        coalescer.add(4, new Set([1]));
        coalescer.add(5, new Set([2]));
        assert.sameMembers(coalescer.pendingTenants(), ["4", "5"]);
        await coalescer.drain();
        assert.sameDeepMembers(flushed, [
            { tenant: "4", values: [1] },
            { tenant: "5", values: [2] },
        ]);
        assert.lengthOf(coalescer.pendingTenants(), 0);
    });

    test("a failing flush is logged, never thrown", async ({ assert }) => {
        const coalescer = new TenantCoalescer<number>({
            name: "test",
            windowMs: () => 10_000,
            empty: () => 0,
            merge: (a, b) => a + b,
            flush: async () => {
                throw new Error("boom");
            },
        });
        coalescer.add(1, 1);
        await coalescer.drain();
        assert.lengthOf(coalescer.pendingTenants(), 0);
    });
});
