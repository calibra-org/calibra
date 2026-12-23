import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { SHOP_KINDS } from "#/lib/signup/flow";

import { previewKinds } from "./shop-kinds";
import packs from "./shop-kinds.json";

const ROOT = path.join(import.meta.dirname, "../..");
const API_PACKS = path.join(ROOT, "../api/resources/samples/packs.json");

describe("the kinds of shop the sign-up offers", () => {
    it("are the API's sample packs, in one order, with the same labels", () => {
        const api = JSON.parse(readFileSync(API_PACKS, "utf8")) as { kinds: { key: string; label: string }[] };
        expect(packs.map((pack) => pack.key)).toEqual([...SHOP_KINDS]);
        expect(api.kinds.map((kind) => kind.key)).toEqual([...SHOP_KINDS]);
        expect(packs.map((pack) => pack.label)).toEqual(api.kinds.map((kind) => kind.label));
    });

    it("each wear a full sample shop, every picture in public/", () => {
        for (const kind of previewKinds()) {
            expect(kind.categories.length, kind.key).toBeGreaterThanOrEqual(3);
            expect(kind.deals.length, kind.key).toBeGreaterThanOrEqual(6);
            expect(kind.offers.length, kind.key).toBeGreaterThanOrEqual(3);
            expect(kind.tiles).toHaveLength(4);
            expect(kind.pair).toHaveLength(2);
            const pictures = [
                "hero",
                ...kind.tiles.map((_, index) => `tile-${index + 1}`),
                ...kind.pair.map((_, index) => `pair-${index + 1}`),
                ...kind.deals.map((_, index) => `deal-${index + 1}`),
                ...kind.offers.flatMap((offer, card) => offer.off.map((_, index) => `offer-${card + 1}-${index + 1}`)),
            ];
            for (const name of pictures)
                expect(existsSync(path.join(ROOT, "public/art/shops", kind.key, `${name}.webp`)), `${kind.key}/${name}`).toBe(
                    true,
                );
        }
    });

    it("print every price and discount in Persian digits", () => {
        for (const { price, was, off, name } of previewKinds().flatMap((kind) => kind.deals)) {
            expect(price, name).toMatch(/^[۰-۹٬]+$/);
            expect(was, name).toMatch(/^[۰-۹٬]+$/);
            expect(off, name).toMatch(/^٪[۰-۹]+$/);
        }
    });
});
