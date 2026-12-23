import { test } from "@japa/runner";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

import { fillBlanks } from "#services/dev_demo_shop/demo_pages";
import { ownReviews, reviewTopic } from "#services/dev_demo_shop/own_reviews";
import { isCleanPhoto, looksLike, photoHash } from "#services/dev_demo_shop/photo_check";
import { SHOWCASE_SHOPS } from "#services/dev_demo_shop/showcase_shops";

const NOW = new Date("2026-12-23T00:00:00Z");

test.group("Sample shops · our own reviews", () => {
    test("a product always gets the same reviews, and never claims a purchase", ({ assert }) => {
        const first = ownReviews(1308, "decor", NOW);
        assert.deepEqual(first, ownReviews(1308, "decor", NOW));
        assert.isAtLeast(first.length, 3);
        assert.isTrue(first.every((review) => !review.isBuyer && review.body.length > 0 && review.createdAt! < NOW));
        assert.notDeepEqual(
            first.map((review) => review.body),
            ownReviews(1309, "decor", NOW).map((review) => review.body),
        );
    });

    test("the recommendation agrees with the stars", ({ assert }) => {
        for (let id = 1; id <= 200; id += 1)
            for (const { rating, recommended } of ownReviews(id, "shoes", NOW))
                assert.strictEqual(recommended, rating >= 4 ? true : rating <= 2 ? false : null);
    });

    test("smart watches are gadgets, other watches accessories, and a gold shop is all jewellery", ({ assert }) => {
        assert.equal(reviewTopic("smart-watch-or-wristband", "general"), "gadget");
        assert.equal(reviewTopic("men-watches", "general"), "accessory");
        assert.equal(reviewTopic("women-shoes", "gold-silver"), "jewellery");
    });
});

test.group("Sample shops · photos", (group) => {
    let dir = "";
    group.setup(async () => {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), "sample-photos-"));
        return () => fs.rm(dir, { recursive: true, force: true });
    });

    /** A photo with one dark block on `background`. */
    async function photo(name: string, background: string, block: { left: number; top: number }): Promise<string> {
        const file = path.join(dir, `${name}.png`);
        const item = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#335577" } })
            .png()
            .toBuffer();
        await sharp({ create: { width: 900, height: 900, channels: 3, background } })
            .composite([{ input: item, ...block }])
            .png()
            .toFile(file);
        return file;
    }

    test("one product on white is clean; a dark ground or an unreadable file is not", async ({ assert }) => {
        assert.isTrue(await isCleanPhoto(await photo("white", "#ffffff", { left: 250, top: 250 })));
        assert.isFalse(await isCleanPhoto(await photo("dark", "#222222", { left: 250, top: 250 })));
        assert.isFalse(await isCleanPhoto(path.join(dir, "missing.png")));
    });

    test("the same picture looks alike, a different one does not", async ({ assert }) => {
        const middle = await photoHash(await photo("a", "#ffffff", { left: 250, top: 250 }));
        const again = await photoHash(await photo("b", "#fefefe", { left: 250, top: 250 }));
        const corner = await photoHash(await photo("c", "#ffffff", { left: 0, top: 500 }));
        assert.isTrue(looksLike(middle!, again!));
        assert.isFalse(looksLike(middle!, corner!));
    });
});

test.group("Sample shops · pages", () => {
    test("every blank is filled wherever it sits, and an unknown one is refused", ({ assert }) => {
        const words = { "نام فروشگاه": "آوان" };
        assert.deepEqual(fillBlanks({ a: ["فروشگاه ⟦نام فروشگاه⟧", 1, null], b: { c: true } }, words), {
            a: ["فروشگاه آوان", 1, null],
            b: { c: true },
        });
        assert.throws(() => fillBlanks("⟦چیز دیگر⟧", words), /no words for the blank/);
    });

    test("each shop writes its own reviews and names every rejected product once", ({ assert }) => {
        for (const shop of Object.values(SHOWCASE_SHOPS)) {
            assert.isTrue(shop.ownReviews, shop.slug);
            assert.lengthOf(new Set(shop.rejected ?? []), (shop.rejected ?? []).length, shop.slug);
        }
    });
});
