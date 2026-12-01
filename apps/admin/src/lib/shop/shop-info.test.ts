import { describe, expect, it } from "vitest";

import { storefrontHomeUrl } from "./shop-info";

describe("storefrontHomeUrl", () => {
    it.each([
        ["https://volta.ir", "https://volta.ir/"],
        ["https://volta.ir/", "https://volta.ir/"],
        ["https://electro.web.local.calibra.localhost:13143", "https://electro.web.local.calibra.localhost:13143/"],
        ["http://electro.shops.localhost:13002/some/path?x=1", "http://electro.shops.localhost:13002/"],
    ])("opens the storefront home for %s", (input, expected) => {
        expect(storefrontHomeUrl(input)).toBe(expected);
    });

    it.each([null, undefined, "", "volta.ir", "/", "javascript:alert(1)", "ftp://volta.ir"])("refuses %s", (input) => {
        expect(storefrontHomeUrl(input)).toBeNull();
    });
});
