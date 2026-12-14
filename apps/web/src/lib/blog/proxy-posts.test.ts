import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, describe, test } from "node:test";

import { seoRoute } from "#/lib/content-page/seo-paths";

import {
    archivePath,
    blogSegments,
    clearPostIndex,
    forgetPostIndex,
    internalPostPath,
    isPostIndex,
    loadPostIndex,
    postIndexSignature,
    postIndexSignedBody,
    POST_INDEX_MAX_BYTES,
    postIndexTags,
    type PostIndex,
    resolvePostRequest,
} from "./proxy-posts";

const LOCALES = ["fa", "en"] as const;
const PERSIAN = "راهنمای-خرید";
const CATEGORY = "موبایل";
const INDEX: PostIndex = {
    posts: { "phone-guide": 7, [PERSIAN]: 12 },
    redirects: { "old-guide": 7, "gone-post": 99 },
    categories: { [CATEGORY]: { id: 3, pages: 2 }, laptops: { id: 4, pages: 1 } },
    category_redirects: { phones: 3 },
    tags: { iphone: { id: 5, pages: 3 } },
    blog_pages: 4,
};

function resolve(pathname: string, index: PostIndex | null = INDEX) {
    return resolvePostRequest({ pathname, locales: LOCALES, defaultLocale: "fa", index });
}

const enc = encodeURIComponent;

describe("blog path parsing", () => {
    test("only /blog and below, with or without a locale prefix", () => {
        assert.deepEqual(blogSegments("/blog", LOCALES, "fa"), { locale: "fa", parts: [] });
        assert.deepEqual(blogSegments("/en/blog/x/", LOCALES, "fa"), { locale: "en", parts: ["x"] });
        for (const path of ["/", "/blogs", "/pages/blog", "/en", "/xblog/a", "/en/x/blog/a"]) {
            assert.equal(blogSegments(path, LOCALES, "fa"), null, path);
        }
    });
});

describe("post resolution", () => {
    test("the index and its pages in range pass; page 1 redirects to the index", () => {
        assert.deepEqual(resolve("/blog"), { kind: "pass" });
        assert.deepEqual(resolve("/en/blog"), { kind: "pass" });
        assert.deepEqual(resolve("/blog/page/4"), { kind: "pass" });
        assert.deepEqual(resolve("/blog/page/1"), { kind: "redirect", location: "/blog" });
        assert.deepEqual(resolve("/en/blog/page/1"), { kind: "redirect", location: "/en/blog" });
    });

    test("pages past the end, leading zeros, Persian digits and junk are 404 before any render", () => {
        for (const path of [
            "/blog/page/5",
            "/blog/page/02",
            "/blog/page/۲",
            "/blog/page/0",
            "/blog/page/x",
            "/blog/page",
            "/blog/page/2/3",
        ]) {
            assert.deepEqual(resolve(path), { kind: "not-found", locale: "fa" }, path);
        }
    });

    test("the current slug rewrites to the post id (Persian slugs encoded once)", () => {
        assert.deepEqual(resolve("/blog/phone-guide"), { kind: "rewrite", locale: "fa", path: "/blog/7", preview: false });
        assert.deepEqual(resolve(`/en/blog/${enc(PERSIAN)}`), {
            kind: "rewrite",
            locale: "en",
            path: "/blog/12",
            preview: false,
        });
    });

    test("an old slug or a live post's id redirects to the localized current slug", () => {
        assert.deepEqual(resolve("/blog/old-guide"), { kind: "redirect", location: "/blog/phone-guide" });
        assert.deepEqual(resolve("/en/blog/12"), { kind: "redirect", location: `/en/blog/${enc(PERSIAN)}` });
    });

    test("variants, reserved segments, unknown slugs and dead redirects are 404, never normalized", () => {
        for (const path of [
            "/blog/Phone-Guide",
            `/blog/${enc(PERSIAN).toLowerCase()}`,
            "/blog/%70hone-guide",
            "/blog/007",
            "/blog/۷",
            "/blog/gone-post",
            "/blog/99",
            "/blog/feed.xml",
            "/blog/author",
            "/blog/constructor",
            "/blog/phone-guide/extra",
            "/blog/category",
        ]) {
            assert.deepEqual(resolve(path), { kind: "not-found", locale: "fa" }, path);
        }
    });

    test("categories: current slug, old slug, id, pagination", () => {
        assert.deepEqual(resolve(`/blog/category/${enc(CATEGORY)}`), {
            kind: "rewrite",
            locale: "fa",
            path: "/blog/category/3",
            preview: false,
        });
        assert.deepEqual(resolve(`/blog/category/${enc(CATEGORY)}/page/2`), {
            kind: "rewrite",
            locale: "fa",
            path: "/blog/category/3/page/2",
            preview: false,
        });
        assert.deepEqual(resolve(`/blog/category/${enc(CATEGORY)}/page/1`), {
            kind: "redirect",
            location: archivePath("category", CATEGORY),
        });
        assert.deepEqual(resolve("/blog/category/phones/page/2"), {
            kind: "redirect",
            location: archivePath("category", CATEGORY, 2),
        });
        assert.deepEqual(resolve("/en/blog/category/4"), { kind: "redirect", location: "/en/blog/category/laptops" });
        for (const path of [
            `/blog/category/${enc(CATEGORY)}/page/3`,
            "/blog/category/phones/page/3",
            "/blog/category/laptops/page/02",
            "/blog/category/nope",
            "/blog/category/99",
            "/blog/category/laptops/x/2",
        ]) {
            assert.deepEqual(resolve(path), { kind: "not-found", locale: "fa" }, path);
        }
    });

    test("tags: current slug and id only (no history), pagination per tag", () => {
        assert.deepEqual(resolve("/blog/tag/iphone/page/3"), {
            kind: "rewrite",
            locale: "fa",
            path: "/blog/tag/5/page/3",
            preview: false,
        });
        assert.deepEqual(resolve("/blog/tag/5"), { kind: "redirect", location: "/blog/tag/iphone" });
        assert.deepEqual(resolve("/blog/tag/iphone/page/4"), { kind: "not-found", locale: "fa" });
        assert.deepEqual(resolve("/blog/tag/phones"), { kind: "not-found", locale: "fa" });
    });

    test("archive pagination: page 1 redirects, pages in range rewrite per locale, past the end and odd spellings are 404", () => {
        assert.deepEqual(resolve("/blog/tag/iphone/page/1"), { kind: "redirect", location: "/blog/tag/iphone" });
        assert.deepEqual(resolve("/en/blog/tag/iphone/page/1"), { kind: "redirect", location: "/en/blog/tag/iphone" });
        assert.deepEqual(resolve("/en/blog/tag/iphone/page/2"), {
            kind: "rewrite",
            locale: "en",
            path: "/blog/tag/5/page/2",
            preview: false,
        });
        assert.deepEqual(resolve("/en/blog/category/phones/page/2"), {
            kind: "redirect",
            location: `/en${archivePath("category", CATEGORY, 2)}`,
        });
        assert.deepEqual(resolve("/blog/tag/5/page/3"), { kind: "redirect", location: "/blog/tag/iphone/page/3" });
        for (const path of [
            "/blog/tag/5/page/4",
            "/blog/tag/iphone/page/0",
            "/blog/tag/iphone/page/۲",
            "/blog/tag/iphone/page/02",
            "/blog/tag/iphone/page",
            "/blog/tag/iphone/page/2/3",
            "/blog/category/laptops/page/2",
            "/blog/tag",
        ]) {
            assert.deepEqual(resolve(path), { kind: "not-found", locale: "fa" }, path);
        }
    });

    test("a preview passes to its own route without the index; a malformed id is a 404", () => {
        assert.deepEqual(resolve("/blog/_preview/12", null), {
            kind: "rewrite",
            locale: "fa",
            path: "/blog/preview/12",
            preview: true,
        });
        assert.deepEqual(resolve("/en/blog/_preview/12", null), {
            kind: "rewrite",
            locale: "en",
            path: "/blog/preview/12",
            preview: true,
        });
        for (const path of ["/blog/_preview/012", "/blog/_preview/x", "/blog/_preview", "/blog/_preview/1/2"]) {
            assert.deepEqual(resolve(path, null), { kind: "not-found", locale: "fa" }, path);
        }
    });

    test("without an index the request is unavailable, but a malformed one is still a 404", () => {
        assert.deepEqual(resolve("/blog/phone-guide", null), { kind: "unavailable" });
        assert.deepEqual(resolve("/blog/page/2", null), { kind: "unavailable" });
        assert.deepEqual(resolve("/blog/tag/iphone", null), { kind: "unavailable" });
        assert.deepEqual(resolve("/blog/page/02", null), { kind: "not-found", locale: "fa" });
        assert.deepEqual(resolve("/blog/%70hone", null), { kind: "not-found", locale: "fa" });
        assert.deepEqual(resolve("/blog", null), { kind: "pass" });
    });

    test("other paths pass through", () => {
        assert.deepEqual(resolve("/products"), { kind: "pass" });
        assert.deepEqual(resolve("/pages/blog"), { kind: "pass" });
    });

    test("internal paths", () => {
        assert.equal(internalPostPath({ kind: "rewrite", locale: "en", path: "/blog/7", preview: false }, "_r"), "/en/blog/7");
        assert.equal(internalPostPath({ kind: "not-found", locale: "fa" }, "_r"), "/fa/_r");
        assert.equal(internalPostPath({ kind: "pass" }, "_r"), null);
    });
});

describe("posts index cache", () => {
    beforeEach(() => {
        clearPostIndex();
        delete (globalThis as { __raaytiCacheLedger?: unknown }).__raaytiCacheLedger;
    });

    test("is its own cache, busted by postindex (not pages)", async () => {
        let calls = 0;
        const up = async () => {
            calls += 1;
            return INDEX;
        };
        await loadPostIndex("electro", up, 0);
        await loadPostIndex("electro", up, 10);
        assert.equal(calls, 1);
        assert.deepEqual(postIndexTags("electro"), ["t:electro", "t:electro:postindex"]);
        (globalThis as { __raaytiCacheLedger?: unknown }).__raaytiCacheLedger = {
            expiredAt: (tags: string[]) => (tags.includes("t:electro:postindex") ? 20 : 0),
        };
        await loadPostIndex("electro", up, 30);
        assert.equal(calls, 2);
        forgetPostIndex("electro");
        await loadPostIndex("electro", up, 40);
        assert.equal(calls, 3);
    });

    test("is bounded by bytes: big indexes push the least recently used shops out", async () => {
        const slugs = 30_000;
        const big: PostIndex = {
            ...INDEX,
            posts: Object.fromEntries(Array.from({ length: slugs }, (_, i) => [`${PERSIAN}-${"ی".repeat(80)}-${i}`, i + 1])),
        };
        const perShop = new TextEncoder().encode(JSON.stringify(big)).byteLength;
        const fits = Math.floor(POST_INDEX_MAX_BYTES / perShop);
        assert.ok(fits >= 2 && fits < 20, `each big index is ${perShop} bytes`);
        let calls = 0;
        const up = async () => {
            calls += 1;
            return big;
        };
        for (let i = 0; i <= fits; i += 1) await loadPostIndex(`shop-${i}`, up, 0);
        assert.equal(calls, fits + 1);
        await loadPostIndex(`shop-${fits}`, up, 1);
        assert.equal(calls, fits + 1, "the newest shop stayed");
        await loadPostIndex("shop-0", up, 1);
        assert.equal(calls, fits + 2, "the oldest shop was dropped");
    });

    test("the index shape is checked", () => {
        assert.ok(isPostIndex(INDEX));
        assert.ok(!isPostIndex({ ...INDEX, posts: { a: "1" } }));
        assert.ok(!isPostIndex({ ...INDEX, tags: { a: { id: 1 } } }));
        assert.ok(!isPostIndex({ ...INDEX, blog_pages: 0 }));
        assert.ok(!isPostIndex(null));
    });
});

describe("posts index signature", () => {
    test("is the API's HMAC-SHA256 over t + '.' + 'posts-index|' + ref, and absent without a secret", async () => {
        const secret = "shared-secret-for-the-index-0123456789";
        const header = await postIndexSignature("electro", 1_796_000_000, secret);
        const expected = createHmac("sha256", secret).update("1796000000.posts-index|electro").digest("hex");
        assert.equal(header, `t=1796000000,v1=${expected}`);
        assert.equal(postIndexSignedBody("electro"), "posts-index|electro");
        assert.equal(await postIndexSignature("electro", 1_796_000_000, ""), null);
    });
});

describe("blog feed routing", () => {
    test("only the Persian /blog/feed.xml goes to the feed handler; no post can take its slug", () => {
        assert.equal(seoRoute("/blog/feed.xml"), "feed");
        for (const path of ["/en/blog/feed.xml", "/blog/feed", "/blog/feed.xml/", "/blog/page/feed.xml"]) {
            assert.equal(seoRoute(path), null, path);
        }
        assert.deepEqual(resolve("/en/blog/feed.xml"), { kind: "not-found", locale: "en" });
    });
});
