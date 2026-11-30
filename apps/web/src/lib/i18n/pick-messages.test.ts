import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { mergeMessages, pickMessages } from "#/lib/i18n/pick-messages";

const catalog = {
    errors: { generic: "Something went wrong" },
    cart: { title: "Cart" },
    bazaar: {
        common: { close: "Close" },
        home: { title: "Home", hero: { cta: "Shop now" } },
        shell: { search: "Search" },
    },
};

describe("pickMessages", () => {
    it("keeps only the named namespaces, nested as in the catalog", () => {
        assert.deepEqual(pickMessages(catalog, ["errors", "bazaar.home.hero"]), {
            errors: { generic: "Something went wrong" },
            bazaar: { home: { hero: { cta: "Shop now" } } },
        });
    });

    it("merges sibling and overlapping paths", () => {
        assert.deepEqual(pickMessages(catalog, ["bazaar.common", "bazaar.shell", "bazaar.home", "bazaar.home.hero"]), {
            bazaar: catalog.bazaar,
        });
    });

    it("skips paths the catalog does not have", () => {
        assert.deepEqual(pickMessages(catalog, ["composer", "bazaar.nope", "cart"]), { cart: { title: "Cart" } });
    });

    it("builds new nesting objects around the catalog's own strings", () => {
        const picked = pickMessages(catalog, ["bazaar.common"]);
        assert.notEqual(picked.bazaar, catalog.bazaar);
        assert.equal((picked.bazaar as { common: { close: string } }).common.close, "Close");
    });
});

describe("mergeMessages", () => {
    it("deep-merges the extra namespaces into the parent's", () => {
        const parent = pickMessages(catalog, ["errors", "bazaar.common"]);
        const page = pickMessages(catalog, ["cart", "bazaar.home.hero"]);
        assert.deepEqual(mergeMessages(parent, page), {
            errors: catalog.errors,
            cart: catalog.cart,
            bazaar: { common: catalog.bazaar.common, home: { hero: catalog.bazaar.home.hero } },
        });
    });

    it("lets the extra side win on a leaf", () => {
        assert.deepEqual(mergeMessages({ a: "1", b: { c: "2" } }, { b: { c: "3" } }), { a: "1", b: { c: "3" } });
    });
});
