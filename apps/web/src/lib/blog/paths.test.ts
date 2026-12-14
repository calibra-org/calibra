import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { localizedPath } from "#/lib/content-page/seo";
import { encodedHref } from "#/lib/routes";

import { archiveHref, blogIndexHref } from "./paths";
import { archiveLocalizedPath, blogPath } from "./seo";

describe("blog paths", () => {
    test("the index and its later pages", () => {
        assert.equal(blogIndexHref(), "/blog");
        assert.equal(blogIndexHref(1), "/blog");
        assert.equal(blogIndexHref(3), "/blog/page/3");
    });

    test("an archive keeps a Persian slug readable in a link, and its page 1 is the archive itself", () => {
        assert.equal(archiveHref("category", "موبایل"), "/blog/category/موبایل");
        assert.equal(archiveHref("category", "موبایل", 1), "/blog/category/موبایل");
        assert.equal(archiveHref("tag", "a b", 2), "/blog/tag/a%20b/page/2");
    });

    test("a canonical or a redirect spells the same path percent-encoded, with the locale prefix", () => {
        assert.equal(encodedHref(archiveHref("category", "موبایل")), `/blog/category/${encodeURIComponent("موبایل")}`);
        assert.equal(archiveLocalizedPath("tag", "موبایل", 2, "en"), `/en/blog/tag/${encodeURIComponent("موبایل")}/page/2`);
        assert.equal(blogPath(2, "fa"), "/blog/page/2");
    });

    test("the default locale has no prefix", () => {
        assert.equal(localizedPath("/blog", "fa"), "/blog");
        assert.equal(localizedPath("/blog", "en"), "/en/blog");
        assert.equal(localizedPath("/blog", "fa", "en"), "/fa/blog");
    });
});
