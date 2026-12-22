/**
 * Builds the sample products a new shop starts with, and the matching pictures of the signup page.
 *
 *   node scripts/build-sample-packs.mjs <folder with <kind>/<slug>.jpg squares>
 *
 * Reads `resources/samples/packs.json` (kinds, categories, products: edit it by hand) and writes:
 * - `resources/samples/photos/<kind>/<slug>[-thumbnail|-medium|-large].webp`: the media pipeline's four
 *   files (`#services/media_variants`), so seeding a shop uploads bytes and never runs sharp;
 * - `resources/samples/photos.json`: every file's size, so the media rows need no probing;
 * - `apps/marketing/public/art/samples/<kind>/<slug>.webp` and `apps/marketing/src/content/shop-kinds.json`:
 *   the signup preview shows the products the shop will really have (a marketing test pins the two).
 *
 * Without a folder only the marketing JSON is rewritten (after a name or price change).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const api = path.resolve(import.meta.dirname, "..");
const samples = path.join(api, "resources/samples");
const marketing = path.resolve(api, "../marketing");
const source = process.argv[2];

const VARIANTS = [
    ["", 1200, 86],
    ["-large", 1024, 80],
    ["-medium", 300, 80],
    ["-thumbnail", 150, 80],
];
const PREVIEW = 320;

const { kinds } = JSON.parse(await readFile(path.join(samples, "packs.json"), "utf8"));
const products = kinds.flatMap((kind) => kind.categories.flatMap((category) => category.products));

const preview = kinds.map((kind) => ({
    key: kind.key,
    label: kind.label,
    categories: kind.categories.map((category) => category.name),
    products: kind.categories
        .flatMap((category) => category.products)
        .filter((product) => product.featured)
        .slice(0, 4)
        .map(({ name, photo, price_toman, sale_price_toman }) => ({ name, photo, price_toman, sale_price_toman })),
}));
const previewed = new Set(preview.flatMap((kind) => kind.products.map((product) => product.photo)));

if (source) {
    const photos = {};
    for (const photo of [...new Set(products.map((product) => product.photo))].sort()) {
        const input = sharp(await readFile(path.join(source, `${photo}.jpg`)));
        await mkdir(path.join(samples, "photos", path.dirname(photo)), { recursive: true });
        photos[photo] = {};
        for (const [suffix, size, quality] of VARIANTS) {
            const bytes = await input.clone().resize(size, size).webp({ quality }).toBuffer();
            await writeFile(path.join(samples, "photos", `${photo}${suffix}.webp`), bytes);
            photos[photo][suffix.slice(1) || "original"] = { width: size, height: size, size: bytes.length };
        }
        if (!previewed.has(photo)) continue;
        const file = path.join(marketing, "public/art/samples", `${photo}.webp`);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, await input.clone().resize(PREVIEW, PREVIEW).webp({ quality: 74 }).toBuffer());
    }
    await writeFile(path.join(samples, "photos.json"), `${JSON.stringify(photos, null, 4)}\n`);
}

await writeFile(path.join(marketing, "src/content/shop-kinds.json"), `${JSON.stringify(preview, null, 4)}\n`);
