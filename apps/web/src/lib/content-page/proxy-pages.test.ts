import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, describe, test } from "node:test";

import {
    cachedPageIndex,
    canonicalSegment,
    clearPageIndex,
    forgetPageIndex,
    INDEX_MAX_SHOPS,
    INDEX_STALE_MS,
    INDEX_TTL_MS,
    internalPagePath,
    pageIndexSignature,
    pageIndexSignedBody,
    isPageIndex,
    loadPageIndex,
    type PageIndex,
    pageSegment,
    rememberPageIndex,
    resolvePageRequest,
} from "./proxy-pages";

const LOCALES = ["fa", "en"] as const;
const PERSIAN = "درباره-ما";
const INDEX: PageIndex = {
    pages: [
        { id: 7, slug: "about" },
        { id: 123, slug: PERSIAN },
    ],
    redirects: { company: 7, "old-about": 7, hidden: 99 },
};

function resolve(pathname: string, options: { frame?: boolean; index?: PageIndex | null } = {}) {
    return resolvePageRequest({
        pathname,
        locales: LOCALES,
        defaultLocale: "fa",
        frame: options.frame ?? false,
        index: options.index === undefined ? INDEX : options.index,
    });
}

describe("page path parsing", () => {
    test("only /pages/{one segment}, with or without a locale prefix", () => {
        assert.deepEqual(pageSegment("/pages/about", LOCALES, "fa"), { locale: "fa", raw: "about" });
        assert.deepEqual(pageSegment("/en/pages/about", LOCALES, "fa"), { locale: "en", raw: "about" });
        assert.deepEqual(pageSegment("/pages/about/", LOCALES, "fa"), { locale: "fa", raw: "about" });
        for (const path of ["/pages", "/pages/", "/pages/a/b", "/products/x", "/", "/en", "/xpages/a", "/en/x/pages/a"]) {
            assert.equal(pageSegment(path, LOCALES, "fa"), null, path);
        }
    });

    test("a segment matches only in its one canonical encoding", () => {
        const encoded = encodeURIComponent(PERSIAN);
        assert.equal(canonicalSegment(encoded), PERSIAN);
        assert.equal(canonicalSegment("about"), "about");
        assert.equal(canonicalSegment(encoded.toLowerCase()), null);
        assert.equal(canonicalSegment("%61bout"), null);
        assert.equal(canonicalSegment("%E0%A4%A"), null);
        assert.equal(canonicalSegment("%2E%2E"), null);
    });
});

describe("page resolution", () => {
    test("the current slug rewrites to the page id (fa and en, Persian slugs encoded once)", () => {
        assert.deepEqual(resolve("/pages/about"), { kind: "rewrite", id: 7, locale: "fa" });
        assert.deepEqual(resolve("/en/pages/about"), { kind: "rewrite", id: 7, locale: "en" });
        assert.deepEqual(resolve(`/pages/${encodeURIComponent(PERSIAN)}`), { kind: "rewrite", id: 123, locale: "fa" });
    });

    test("an old slug or a known id redirects to the localized current slug", () => {
        assert.deepEqual(resolve("/pages/company"), { kind: "redirect", location: "/pages/about" });
        assert.deepEqual(resolve("/en/pages/old-about"), { kind: "redirect", location: "/en/pages/about" });
        assert.deepEqual(resolve("/pages/7"), { kind: "redirect", location: "/pages/about" });
        assert.deepEqual(resolve("/en/pages/123"), {
            kind: "redirect",
            location: `/en/pages/${encodeURIComponent(PERSIAN)}`,
        });
    });

    test("variants and unknown slugs are not found, never normalized to a match", () => {
        const variants = [
            "/pages/About",
            "/pages/ABOUT",
            "/pages/about--",
            "/pages/about.",
            "/pages/%61bout",
            `/pages/${encodeURIComponent(PERSIAN).toLowerCase()}`,
            "/pages/000123",
            "/pages/0007",
            "/pages/%DB%B1%DB%B2%DB%B3",
            "/pages/nope",
            "/pages/99",
            "/pages/hidden",
            "/pages/%E0%A4%A",
        ];
        for (const path of variants) assert.equal(resolve(path).kind, "not-found", path);
    });

    test("a redirect to a page that is not in the index is a 404", () => {
        assert.equal(resolve("/pages/hidden").kind, "not-found");
    });

    test("frame mode renders any id without the index; a slug resolves as usual", () => {
        assert.deepEqual(resolve("/pages/555", { frame: true, index: null }), { kind: "rewrite", id: 555, locale: "fa" });
        assert.deepEqual(resolve("/en/pages/7", { frame: true }), { kind: "rewrite", id: 7, locale: "en" });
        assert.deepEqual(resolve("/pages/about", { frame: true }), { kind: "rewrite", id: 7, locale: "fa" });
    });

    test("without an index the request is unavailable, but a variant is still a 404", () => {
        assert.deepEqual(resolve("/pages/about", { index: null }), { kind: "unavailable" });
        assert.equal(resolve("/pages/%61bout", { index: null }).kind, "not-found");
    });

    test("other paths pass through", () => {
        assert.deepEqual(resolve("/products"), { kind: "pass" });
        assert.deepEqual(resolve("/pages"), { kind: "pass" });
    });

    test("internal paths", () => {
        assert.equal(internalPagePath({ kind: "rewrite", id: 7, locale: "en" }, "_reserved"), "/en/pages/7");
        assert.equal(internalPagePath({ kind: "not-found", locale: "fa" }, "_reserved"), "/fa/_reserved");
        assert.equal(internalPagePath({ kind: "pass" }, "_reserved"), null);
    });
});

describe("page index cache", () => {
    beforeEach(() => {
        clearPageIndex();
        delete (globalThis as { __calibraCacheLedger?: unknown }).__calibraCacheLedger;
    });

    test("fresh for a minute, then refetched; a stale copy serves through an outage", async () => {
        rememberPageIndex("electro", INDEX, 0);
        assert.equal(cachedPageIndex("electro", INDEX_TTL_MS)?.fresh, true);
        assert.equal(cachedPageIndex("electro", INDEX_TTL_MS + 1)?.fresh, false);
        let calls = 0;
        const down = async () => {
            calls += 1;
            return null;
        };
        assert.deepEqual(await loadPageIndex("electro", down, INDEX_TTL_MS + 1), INDEX);
        assert.equal(calls, 1);
        assert.equal(await loadPageIndex("electro", down, INDEX_STALE_MS + 1), null);
    });

    test("a fresh entry costs no fetch; a fetched index is remembered", async () => {
        let calls = 0;
        const up = async () => {
            calls += 1;
            return INDEX;
        };
        await loadPageIndex("electro", up, 0);
        await loadPageIndex("electro", up, 1_000);
        assert.equal(calls, 1);
    });

    test("a bust in the shared ledger, or a local forget, drops the entry", () => {
        rememberPageIndex("electro", INDEX, 0);
        rememberPageIndex("aurora", INDEX, 0);
        (globalThis as { __calibraCacheLedger?: unknown }).__calibraCacheLedger = {
            expiredAt: (tags: string[]) => (tags.includes("t:electro:pages") ? 10 : 0),
        };
        assert.equal(cachedPageIndex("electro", 20), undefined);
        assert.ok(cachedPageIndex("aurora", 20));
        forgetPageIndex("aurora");
        assert.equal(cachedPageIndex("aurora", 20), undefined);
    });

    test("bounded per shop", () => {
        for (let i = 0; i <= INDEX_MAX_SHOPS; i += 1) rememberPageIndex(`s${i}`, INDEX, 0);
        assert.equal(cachedPageIndex("s0", 0), undefined);
        assert.ok(cachedPageIndex(`s${INDEX_MAX_SHOPS}`, 0));
    });

    test("the index shape is checked", () => {
        assert.ok(isPageIndex(INDEX));
        assert.ok(!isPageIndex({ pages: [{ id: "1", slug: "x" }], redirects: {} }));
        assert.ok(!isPageIndex({ pages: [], redirects: { a: "1" } }));
        assert.ok(!isPageIndex(null));
    });
});

describe("page index signature", () => {
    test("is the API's HMAC-SHA256 over t + '.' + 'pages-index|' + ref, and absent without a secret", async () => {
        const secret = "shared-secret-for-the-index-0123456789";
        const header = await pageIndexSignature("electro", 1_796_000_000, secret);
        const expected = createHmac("sha256", secret)
            .update(`1796000000.${pageIndexSignedBody("electro")}`)
            .digest("hex");
        assert.equal(header, `t=1796000000,v1=${expected}`);
        assert.equal(pageIndexSignedBody("electro"), "pages-index|electro");
        assert.equal(await pageIndexSignature("electro", 1_796_000_000, ""), null);
        assert.equal(await pageIndexSignature("electro", 1_796_000_000, "   "), null);
    });
});
