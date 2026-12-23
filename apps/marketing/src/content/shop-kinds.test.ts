import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { SHOP_KINDS } from "#/lib/signup/flow";

import { previewKinds } from "./shop-kinds";
import packs from "./shop-kinds.json";

const ROOT = path.join(import.meta.dirname, "../..");
const API_PACKS = path.join(ROOT, "../api/resources/samples/packs.json");

interface ApiProduct {
    name: string;
    price_toman: number;
    sale_price_toman?: number;
    featured?: boolean;
}

describe("the kinds of shop the sign-up offers", () => {
    it("are the preview's packs and the API's sample packs, in one order", () => {
        const api = JSON.parse(readFileSync(API_PACKS, "utf8")) as { kinds: { key: string; label: string }[] };
        expect(packs.map((pack) => pack.key)).toEqual([...SHOP_KINDS]);
        expect(api.kinds.map((kind) => kind.key)).toEqual([...SHOP_KINDS]);
        expect(packs.map((pack) => pack.label)).toEqual(api.kinds.map((kind) => kind.label));
    });

    it("preview products the seeded shop really has, at the same prices", () => {
        const api = JSON.parse(readFileSync(API_PACKS, "utf8")) as {
            kinds: { key: string; categories: { products: ApiProduct[] }[] }[];
        };
        for (const pack of packs) {
            const seeded = api.kinds.find((kind) => kind.key === pack.key)!.categories.flatMap((entry) => entry.products);
            for (const product of pack.products) {
                const match = seeded.find((entry) => entry.name === product.name);
                expect(match, `${pack.key}: ${product.name}`).toBeDefined();
                expect(match!.price_toman).toBe(product.price_toman);
            }
        }
    });

    it("have two categories, six products and nine banners each, every picture in public/", () => {
        for (const kind of previewKinds()) {
            expect(kind.categories).toHaveLength(2);
            expect(kind.products).toHaveLength(6);
            expect(kind.banners.map((banner) => banner.slot).join()).toBe("hero,hero,hero,pair,pair,tile,tile,tile,tile");
            for (const file of [...kind.products.map((product) => product.photo), ...kind.banners.map((banner) => banner.art)])
                expect(existsSync(path.join(ROOT, "public", file)), file).toBe(true);
        }
    });

    it("print prices in Persian digits, with the discount only on a product on sale", () => {
        const [bag, , shoes] = previewKinds()[0]!.products;
        expect(bag).toMatchObject({ price: "۱٬۹۸۰٬۰۰۰", was: "۲٬۴۵۰٬۰۰۰", off: "٪۱۹" });
        expect(shoes).toEqual({
            name: "کفش رسمی مردانه مشکی",
            photo: "/art/samples/fashion/black-shoes.webp",
            price: "۳٬۶۵۰٬۰۰۰",
        });
    });
});
