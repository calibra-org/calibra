import { describe, expect, it } from "vitest";

import { mergeMessages, pickMessages } from "./messages";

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
        expect(pickMessages(catalog, ["errors", "bazaar.home.hero"])).toEqual({
            errors: { generic: "Something went wrong" },
            bazaar: { home: { hero: { cta: "Shop now" } } },
        });
    });

    it("merges sibling and overlapping paths", () => {
        expect(pickMessages(catalog, ["bazaar.common", "bazaar.shell", "bazaar.home", "bazaar.home.hero"])).toEqual({
            bazaar: catalog.bazaar,
        });
    });

    it("skips paths the catalog does not have", () => {
        expect(pickMessages(catalog, ["composer", "bazaar.nope", "cart"])).toEqual({ cart: { title: "Cart" } });
    });

    it("builds new nesting objects around the catalog's own strings", () => {
        const picked = pickMessages(catalog, ["bazaar.common"]);
        expect(picked.bazaar).not.toBe(catalog.bazaar);
        expect((picked.bazaar as { common: { close: string } }).common.close).toBe("Close");
    });
});

describe("mergeMessages", () => {
    it("deep-merges the extra namespaces into the parent's", () => {
        const parent = pickMessages(catalog, ["errors", "bazaar.common"]);
        const page = pickMessages(catalog, ["cart", "bazaar.home.hero"]);
        expect(mergeMessages(parent, page)).toEqual({
            errors: catalog.errors,
            cart: catalog.cart,
            bazaar: { common: catalog.bazaar.common, home: { hero: catalog.bazaar.home.hero } },
        });
    });

    it("lets the extra side win on a leaf", () => {
        expect(mergeMessages({ a: "1", b: { c: "2" } }, { b: { c: "3" } })).toEqual({ a: "1", b: { c: "3" } });
    });
});
