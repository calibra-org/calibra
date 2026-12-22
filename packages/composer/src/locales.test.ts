import { describe, expect, it } from "vitest";

import { SHOP_IS_MULTILINGUAL, SHOP_LOCALES, shopLocale, shopPathPrefix } from "./locales";

describe("shop languages", () => {
    it("serves every shop in Persian only", () => {
        expect(SHOP_LOCALES).toEqual(["fa"]);
        expect(SHOP_IS_MULTILINGUAL).toBe(false);
    });

    it("sends someone who asks for another language to the main one", () => {
        for (const asked of ["en", "fa", "", null, undefined]) {
            expect(shopLocale(asked)).toBe("fa");
            expect(shopPathPrefix(asked)).toBe("");
        }
    });
});
