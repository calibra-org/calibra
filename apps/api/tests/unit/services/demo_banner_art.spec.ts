import { test } from "@japa/runner";
import sharp from "sharp";

import { heroArt, hex, oklchToRgb, parseOklch, promoArt, themeFrom } from "#services/dev_demo_shop/banner_art";

async function photo(): Promise<Buffer> {
    return sharp({ create: { width: 400, height: 400, channels: 3, background: "#336699" } })
        .png()
        .toBuffer();
}

test.group("demo banner art", () => {
    test("parses OKLCH and converts to sRGB", ({ assert }) => {
        assert.deepEqual(parseOklch("oklch(60% 0.14 175)"), { l: 0.6, c: 0.14, h: 175 });
        assert.isNull(parseOklch("#ff0000"));
        assert.equal(hex(oklchToRgb({ l: 1, c: 0, h: 0 })), "#ffffff");
        assert.equal(hex(oklchToRgb({ l: 0, c: 0, h: 0 })), "#000000");
    });

    test("renders hero artwork at the placement sizes, with and without baked copy", async ({ assert }) => {
        const theme = themeFrom({ l: 0.6, c: 0.14, h: 175 });
        const copy = { headline: "حراج پاییزه", subline: "ارسال سریع", cta: "خرید" };
        const desktop = await sharp(await heroArt([await photo(), await photo()], theme, copy, "desktop")).metadata();
        assert.deepEqual([desktop.width, desktop.height], [1800, 500]);
        const mobile = await sharp(await heroArt([await photo()], theme, null, "mobile")).metadata();
        assert.deepEqual([mobile.width, mobile.height], [1200, 600]);
        const tile = await sharp(await promoArt(await photo(), theme, copy)).metadata();
        assert.deepEqual([tile.width, tile.height], [900, 450]);
    }).timeout(30_000);
});
