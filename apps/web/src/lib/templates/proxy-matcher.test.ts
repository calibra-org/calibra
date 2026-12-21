import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { RESERVED_SEGMENTS } from "./registry";

/**
 * The proxy's `config.matcher` must be a literal (Next reads it statically), so it is checked here
 * against the registry: every template tree prefix is matched without the static-file exclusion, or
 * `/<prefix>/<any shop>/fa/x.png` reaches that shop's tree with no host check (security review finding 3).
 */
const source = readFileSync(new URL("../../proxy.ts", import.meta.url), "utf8");
const start = source.indexOf("matcher: [");
const matcherBlock = source.slice(start, source.indexOf("],", start));

describe("proxy matcher", () => {
    for (const segment of RESERVED_SEGMENTS) {
        it(`runs the proxy for every /${segment} path, static extensions included`, () => {
            assert.ok(matcherBlock.includes(`"/${segment}"`), `missing "/${segment}"`);
            assert.ok(matcherBlock.includes(`"/${segment}/:path*"`), `missing "/${segment}/:path*"`);
        });
    }

    it("runs the proxy for exactly the shop's sitemap and robots file", () => {
        assert.ok(matcherBlock.includes(`"/sitemap.xml"`));
        assert.ok(matcherBlock.includes(`"/robots.txt"`));
    });

    it("runs the proxy for every blog and content page path, `.xml` included (the feed, and its English 404)", () => {
        for (const entry of ["/blog/:path*", "/:locale/blog/:path*", "/pages/:path*", "/:locale/pages/:path*"]) {
            assert.ok(matcherBlock.includes(`"${entry}"`), `missing "${entry}"`);
        }
    });

    it("runs the proxy for every payable-link path, malformed tokens that look like a file included", () => {
        for (const entry of ["/i/:path*", "/:locale/i/:path*"])
            assert.ok(matcherBlock.includes(`"${entry}"`), `missing "${entry}"`);
    });

    it("still lets real static files skip the proxy", () => {
        assert.match(matcherBlock, /png\|jpe\?g/);
    });
});
