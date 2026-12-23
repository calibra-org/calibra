/**
 * Builds the banners a new shop's home starts with, and the same ones for the signup preview.
 *
 *   node scripts/build-sample-banners.mjs [folder with <kind>/<1-9>*.png]
 *
 * `resources/samples/banners.json` lists nine per kind, in order: three heroes, two wide ones, four tiles
 * (edit copy, order and links by hand). A banner with a numbered picture in the folder is cut from
 * that picture; one without is composed from its product photo and its colour. Writes:
 * - `resources/samples/banners/<kind>/<n>[-phone].webp` (heroes have phone art too), published once for every shop like the photos;
 * - `resources/samples/banner-files.json`: every file's size, so the media rows need no probing;
 * - `apps/marketing/public/art/banners/<kind>/<n>.webp` and `apps/marketing/src/content/shop-banners.json`.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const api = path.resolve(import.meta.dirname, "..");
const samples = path.join(api, "resources/samples");
const marketing = path.resolve(api, "../marketing");
const source = process.argv[2];

/** What the storefront draws each slot at, twice over, and the width the preview needs. */
const SIZES = {
    hero: { width: 2172, height: 724, preview: 1200 },
    pair: { width: 1774, height: 591, preview: 640 },
    tile: { width: 1200, height: 600, preview: 400 },
};
/** A hero's phone art: the left two thirds of a picture, where the product stands. */
const PHONE = { width: 1200, height: 600 };

const rgb = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
const mix = (color, other, share) =>
    `rgb(${rgb(color)
        .map((c, i) => Math.round(c + (rgb(other)[i] - c) * share))
        .join()})`;

const svg = (width, height, body) =>
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`);

/** A product photo on a disc over the banner's colour, with wider pale rings behind it: a stand-in until the slot has a picture. */
async function compose({ color, photo }, { width, height }) {
    const size = Math.round(height * 0.84);
    const cx = Math.round(width * (width / height > 2.5 ? 0.25 : 0.26));
    const cy = Math.round(height / 2);
    const ring = (radius, share) =>
        `<circle cx="${cx}" cy="${cy}" r="${height * radius}" fill="${mix(color, "#ffffff", share)}"/>`;
    const ground = svg(
        width,
        height,
        `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0.25">
            <stop offset="0" stop-color="${mix(color, "#ffffff", 0.12)}"/><stop offset="0.6" stop-color="${color}"/><stop offset="1" stop-color="${mix(color, "#000000", 0.16)}"/>
        </linearGradient><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${height * 0.03}"/></filter></defs>
        <rect width="100%" height="100%" fill="url(#g)"/>${ring(0.86, 0.09)}${ring(0.64, 0.18)}
        <circle cx="${cx}" cy="${cy + height * 0.035}" r="${size / 2}" fill="${mix(color, "#000000", 0.5)}" opacity="0.55" filter="url(#s)"/>`,
    );
    const disc = await sharp(path.join(samples, "photos", `${photo}.webp`))
        .resize(size, size)
        .composite([
            { input: svg(size, size, `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2 - 1}"/>`), blend: "dest-in" },
        ])
        .png()
        .toBuffer();
    return sharp(ground)
        .composite([{ input: disc, left: cx - Math.round(size / 2), top: cy - Math.round(size / 2) }])
        .png()
        .toBuffer();
}

/** The picture whose name starts with the banner's number (`3.png`, `03-lighting-hero.png`), or `undefined`. */
async function picture(kind, number) {
    if (!source) return undefined;
    const names = await readdir(path.join(source, kind)).catch(() => []);
    const name = names.find((entry) => Number.parseInt(entry, 10) === number && /\.(png|jpe?g|webp)$/i.test(entry));
    return name && readFile(path.join(source, kind, name));
}

const banners = JSON.parse(await readFile(path.join(samples, "banners.json"), "utf8"));
const files = {};
const preview = {};
for (const [kind, list] of Object.entries(banners)) {
    await mkdir(path.join(samples, "banners", kind), { recursive: true });
    await mkdir(path.join(marketing, "public/art/banners", kind), { recursive: true });
    files[kind] = [];
    for (const [index, banner] of list.entries()) {
        const size = SIZES[banner.slot];
        const own = await picture(kind, index + 1);
        const art = own ?? (await compose(banner, size));
        const cut = sharp(art).resize(size.width, size.height, { fit: "cover" });
        const bytes = await cut.clone().webp({ quality: 84 }).toBuffer();
        await writeFile(path.join(samples, "banners", kind, `${index + 1}.webp`), bytes);
        const file = { width: size.width, height: size.height, size: bytes.length };
        if (banner.slot === "hero") {
            const phone = await sharp(own ?? (await compose(banner, PHONE)))
                .resize(PHONE.width, PHONE.height, { fit: "cover", position: "left" })
                .webp({ quality: 84 })
                .toBuffer();
            await writeFile(path.join(samples, "banners", kind, `${index + 1}-phone.webp`), phone);
            file.phone = { ...PHONE, size: phone.length };
        }
        files[kind].push(file);
        const small = await sharp(await cut.png().toBuffer())
            .resize({ width: size.preview })
            .webp({ quality: 72 })
            .toBuffer();
        await writeFile(path.join(marketing, "public/art/banners", kind, `${index + 1}.webp`), small);
    }
    preview[kind] = list.map(({ slot, title, subtitle }) => ({ slot, title, subtitle }));
}
await writeFile(path.join(samples, "banner-files.json"), `${JSON.stringify(files, null, 4)}\n`);
await writeFile(path.join(marketing, "src/content/shop-banners.json"), `${JSON.stringify(preview, null, 4)}\n`);
