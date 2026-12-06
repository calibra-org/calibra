import { describe, expect, it, vi } from "vitest";

import { carryPath, prefixShop, prefixShopHref, SHOP_TOP_SEGMENTS, stripShop } from "./shop-paths";

/** The shop prefix the navigation wrappers add to shop-relative links (`docs/multi-workspace.md` §5.2.4). */
describe("prefixShop", () => {
    it.each([
        ["/orders", "/aurora/orders"],
        ["/orders/12?tab=items", "/aurora/orders/12?tab=items"],
        ["/", "/aurora"],
        ["/?welcome=1", "/aurora?welcome=1"],
        ["/#top", "/aurora#top"],
    ])("puts the shop in front of %s", (path, expected) => {
        expect(prefixShop("aurora", path)).toBe(expected);
    });

    it.each([
        "/login",
        "/login?next=%2Forders",
        "/shops",
        "/shops/new",
        "/account",
        "/invite",
        "/dev/ds",
        "/api/admin/x",
        "/en/orders",
    ])("leaves the account or reserved path %s alone", (path) => {
        expect(prefixShop("aurora", path)).toBe(path);
    });

    it.each(["?sheets=deals.detail~4", "orders", "//evil.example/x", "https://raayti.com/x"])(
        "leaves the non-absolute href %s alone",
        (path) => {
            expect(prefixShop("aurora", path)).toBe(path);
        },
    );

    it("leaves every path alone without a shop", () => {
        expect(prefixShop(null, "/orders")).toBe("/orders");
        expect(prefixShop(undefined, "/orders")).toBe("/orders");
    });

    it("never double-prefixes, and reports the call site", () => {
        const report = vi.fn();
        expect(prefixShop("aurora", "/aurora/orders", report)).toBe("/aurora/orders");
        expect(prefixShop("aurora", "/aurora", report)).toBe("/aurora");
        expect(report).toHaveBeenCalledTimes(2);
    });

    it("always prefixes for a shop named like a page, where the path cannot be told apart", () => {
        expect(SHOP_TOP_SEGMENTS.has("orders")).toBe(true);
        expect(prefixShop("orders", "/orders")).toBe("/orders/orders");
    });

    it("does not mistake another shop sharing a prefix for this one", () => {
        expect(prefixShop("mehr", "/mehrabad/x")).toBe("/mehr/mehrabad/x");
    });
});

describe("prefixShopHref", () => {
    it("prefixes the pathname of an object href and keeps the rest", () => {
        expect(prefixShopHref("aurora", { pathname: "/orders", query: { tab: "open" } })).toEqual({
            pathname: "/aurora/orders",
            query: { tab: "open" },
        });
    });

    it("leaves an object href without a pathname alone", () => {
        const href: { pathname?: string | null; query: { sheets: string } } = { query: { sheets: "x" } };
        expect(prefixShopHref("aurora", href)).toBe(href);
    });
});

describe("stripShop", () => {
    it.each([
        ["/aurora/orders", "/orders"],
        ["/aurora", "/"],
        ["/mehr/orders", "/mehr/orders"],
        ["/aurorax/orders", "/aurorax/orders"],
    ])("%s → %s", (pathname, expected) => {
        expect(stripShop("aurora", pathname)).toBe(expected);
    });
});

describe("carryPath", () => {
    it.each([
        ["/orders", "/orders"],
        ["/orders?filter[]=status:eq:open", "/orders"],
        ["/settings/team/", "/settings/team"],
        ["/orders/12", "/dashboard"],
        ["/products/873", "/dashboard"],
        ["/", "/dashboard"],
        ["/nonsense", "/dashboard"],
    ])("carries %s as %s into another shop", (path, expected) => {
        expect(carryPath(path)).toBe(expected);
    });
});
