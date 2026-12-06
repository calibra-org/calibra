import { afterEach, describe, expect, it } from "vitest";

import { setActiveShop } from "#/lib/queries/api-client";

import { shopStorageKey } from "./shop-storage";

/** Shop-specific browser storage never carries one shop's ids into another on the shared origin. */
describe("shopStorageKey", () => {
    afterEach(() => setActiveShop(null));

    it("scopes the key to the shop on screen", () => {
        setActiveShop("aurora");
        expect(shopStorageKey("raayti.admin.link-recents")).toBe("raayti.admin.link-recents:aurora");
        setActiveShop("mehr");
        expect(shopStorageKey("raayti.admin.link-recents")).toBe("raayti.admin.link-recents:mehr");
    });

    it("keeps the bare key outside a shop, or for an explicit shop", () => {
        expect(shopStorageKey("k")).toBe("k");
        expect(shopStorageKey("k", "kasra")).toBe("k:kasra");
    });
});
