import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { shellFixture } from "./fixtures";
import { canonicalKey, isCacheableList, MAX_CACHED_LIMIT, MAX_CACHED_PAGE } from "./keys";
import { boundaryLife, CATALOG_REVALIDATE_SECONDS, nextBoundary } from "./life";
import { isTenantSlug, isTenantTag, tagsFor, tenantRootTag, tenantTag } from "./tags";

const NOW = Date.parse("2026-11-30T12:00:00Z");
const at = (seconds: number) => new Date(NOW + seconds * 1000).toISOString();

describe("tags", () => {
    it("builds the exact strings the API sends", () => {
        assert.equal(tenantRootTag("electro"), "t:electro");
        assert.equal(tenantTag("electro", "catalog"), "t:electro:catalog");
        assert.equal(tenantTag("electro", "product", 812), "t:electro:product:812");
        assert.equal(tenantTag("electro", "reviews", 9), "t:electro:reviews:9");
        assert.equal(tenantTag("electro", "post", 7), "t:electro:post:7");
        assert.equal(tenantTag("electro", "postindex"), "t:electro:postindex");
    });

    it("puts the root tag first and drops duplicates", () => {
        assert.deepEqual(tagsFor("aurora", "t:aurora:catalog", "t:aurora:catalog", "t:aurora"), ["t:aurora", "t:aurora:catalog"]);
        assert.deepEqual(tagsFor("aurora"), ["t:aurora"]);
    });

    for (const [slug, ok] of [
        ["electro", true],
        ["a", true],
        ["my-shop-2", true],
        ["__shell__", true],
        ["-edge", false],
        ["edge-", false],
        ["UPPER", false],
        ["sp ace", false],
        ["x".repeat(41), false],
        ["", false],
        ["t:electro", false],
    ] as const) {
        it(`isTenantSlug(${JSON.stringify(slug)}) is ${ok}`, () => assert.equal(isTenantSlug(slug), ok));
    }

    for (const [tag, ok] of [
        ["t:electro", true],
        ["t:electro:catalog", true],
        ["t:electro:product:812", true],
        ["t:electro:reviews:31", true],
        ["t:electro:pages", true],
        ["t:electro:pagerefs", true],
        ["t:electro:sitemap", true],
        ["t:electro:posts", true],
        ["t:electro:postindex", true],
        ["t:electro:postrefs", true],
        ["t:electro:posttax", true],
        ["t:electro:post:42", true],
        ["t:electro:post", false],
        ["t:electro:post:0", false],
        ["t:electro:post:my-slug", false],
        ["t:electro:posts:1", false],
        ["t:electro:recs", true],
        ["t:electro:recs:812", true],
        ["t:electro:recs:abc", false],
        ["t:electro:page:42", true],
        ["t:electro:page", false],
        ["t:electro:page:0", false],
        ["t:electro:page:about", false],
        ["t:electro:pages:1", false],
        ["t:electro:reviews:abc_DEF-1", false],
        ["t:electro:made-up", false],
        ["t:electro:made-up:1", false],
        ["t:electro:product:0", false],
        ["t:electro:product", false],
        ["t:electro:catalog:1", false],
        ["t:electro:product:-1", false],
        ["t:aurora", false],
        ["t:aurora:catalog", false],
        ["t:electro2:catalog", false],
        ["t:electr:catalog", false],
        ["t:electro:", false],
        ["t:electro:Catalog", false],
        ["t:electro:catalog:x:y", false],
        [`t:electro:product:${"9".repeat(65)}`, false],
        ["t:electro:product:8 12", false],
        ["electro:catalog", false],
        ["t:electro:catalog\n", false],
        ["*", false],
    ] as const) {
        it(`isTenantTag("electro", ${JSON.stringify(tag)}) is ${ok}`, () => assert.equal(isTenantTag("electro", tag), ok));
    }

    it("refuses every tag for a slug that is not a slug", () => {
        assert.equal(isTenantTag("Electro", "t:Electro"), false);
        assert.equal(isTenantTag("", "t:"), false);
    });

    it("refuses tags longer than Next keeps (256)", () => {
        assert.equal(isTenantTag("a", `t:a:${"k".repeat(260)}`), false);
    });
});

describe("canonicalKey", () => {
    it("ignores key order and undefined / null fields", () => {
        const a = canonicalKey({ sort: "newest", limit: 12, category: "4", page: undefined, brand: null });
        const b = canonicalKey({ category: "4", limit: 12, sort: "newest" });
        assert.equal(a, b);
        assert.equal(a, '{"category":"4","limit":12,"sort":"newest"}');
    });

    it("keeps values distinct by type and array order", () => {
        assert.notEqual(canonicalKey({ limit: 12 }), canonicalKey({ limit: "12" }));
        assert.notEqual(canonicalKey({ ids: [1, 2] }), canonicalKey({ ids: [2, 1] }));
    });
});

describe("isCacheableList", () => {
    it("caches plain lists", () => {
        assert.equal(isCacheableList({ category: "4", limit: 24, page: 2 }), true);
        assert.equal(isCacheableList({}), true);
        assert.equal(isCacheableList({ search: "  " }), true);
    });

    it("never caches search, price ranges, deep pages or oversized limits", () => {
        assert.equal(isCacheableList({ search: "phone" }), false);
        assert.equal(isCacheableList({ min_price: 0 }), false);
        assert.equal(isCacheableList({ max_price: 1000 }), false);
        assert.equal(isCacheableList({ page: MAX_CACHED_PAGE }), true);
        assert.equal(isCacheableList({ page: MAX_CACHED_PAGE + 1 }), false);
        assert.equal(isCacheableList({ page: 0 }), false);
        assert.equal(isCacheableList({ page: 1.5 }), false);
        assert.equal(isCacheableList({ limit: MAX_CACHED_LIMIT }), true);
        assert.equal(isCacheableList({ limit: MAX_CACHED_LIMIT + 1 }), false);
        assert.equal(isCacheableList({ limit: 0 }), false);
    });
});

describe("boundaryLife", () => {
    it("finds the earliest future boundary across sale and deal windows", () => {
        const windows = [
            { sale_ends_at: at(-10), sale_starts_at: at(900) },
            { deal: { starts_at: at(-60), ends_at: at(120) } },
            { sale_ends_at: "not a date" },
        ];
        assert.equal(nextBoundary(windows, NOW), NOW + 120_000);
        assert.equal(nextBoundary([{ sale_ends_at: at(-1) }, {}], NOW), null);
        assert.equal(nextBoundary([], NOW), null);
    });

    it("leaves the catalog profile alone when the boundary is past its window", () => {
        assert.equal(boundaryLife([{ sale_ends_at: at(CATALOG_REVALIDATE_SECONDS) }], NOW), null);
        assert.equal(boundaryLife([{ sale_ends_at: at(86_400) }], NOW), null);
        assert.equal(boundaryLife([{}], NOW), null);
    });

    it("caps revalidate and expire at the boundary so nothing stale outlives it", () => {
        assert.deepEqual(boundaryLife([{ sale_ends_at: at(CATALOG_REVALIDATE_SECONDS - 1) }], NOW), {
            stale: 60,
            revalidate: 299,
            expire: 299,
        });
        assert.deepEqual(boundaryLife([{ deal: { ends_at: at(45) } }], NOW), { stale: 45, revalidate: 45, expire: 45 });
    });

    it("keeps the client stale at Next's 30 s floor and the server lifetime at least 1 s", () => {
        assert.deepEqual(boundaryLife([{ sale_starts_at: at(5) }], NOW), { stale: 30, revalidate: 5, expire: 5 });
        assert.deepEqual(boundaryLife([{ sale_starts_at: new Date(NOW + 200).toISOString() }], NOW), {
            stale: 30,
            revalidate: 1,
            expire: 1,
        });
    });
});

describe("shellFixture", () => {
    const url = (path: string) => new URL(`http://shell.invalid/api/v1${path}`);

    it("answers lists with empty pages and details with not-found", () => {
        assert.deepEqual(shellFixture(url("/products?limit=4")), {
            data: [],
            meta: { page: 1, limit: 20, total: 0, lastPage: 0 },
        });
        assert.deepEqual(shellFixture(url("/categories")), { data: [] });
        assert.deepEqual(shellFixture(url("/products/12/reviews")), { data: [] });
        assert.equal(shellFixture(url("/products/some-slug")), null);
        assert.equal(shellFixture(url("/storefront/design")), null);
    });

    it("answers a batch with one empty page per list", () => {
        const body = shellFixture(new URL("http://shell.invalid/api/v1/products/batch?q=a%3D1&q=b%3D2&q=c%3D3")) as {
            data: unknown[];
        };
        assert.equal(body.data.length, 3);
    });

    it("answers the blog reads with an empty blog and its details with not-found", () => {
        assert.deepEqual(shellFixture(url("/storefront/posts?page=1")), {
            data: [],
            meta: { page: 1, per_page: 12, total: 0, last_page: 1 },
        });
        assert.deepEqual(shellFixture(url("/storefront/posts/categories")), { data: [] });
        assert.deepEqual((shellFixture(url("/storefront/posts/feed")) as { data: { items: unknown[] } }).data.items, []);
        assert.deepEqual((shellFixture(url("/storefront/posts/sitemap")) as { data: { entries: unknown[] } }).data.entries, []);
        for (const path of [
            "/storefront/posts/12",
            "/storefront/posts/categories/3",
            "/storefront/posts/tags/4",
            "/storefront/posts/preview?token=x",
        ]) {
            assert.equal(shellFixture(url(path)), null, path);
        }
    });
});
