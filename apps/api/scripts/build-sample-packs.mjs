/**
 * Builds the sample products a new shop starts with, and the sign-up's list of kinds.
 *
 *   node scripts/build-sample-packs.mjs <folder with <kind>/<slug>.jpg squares>
 *
 * Reads `resources/samples/packs.json` (kinds, categories, products: edit it by hand) and writes:
 * - `resources/samples/photos/<kind>/<slug>[-thumbnail|-medium|-large].webp`: the media pipeline's four
 *   files (`#services/media_variants`), so seeding a shop uploads bytes and never runs sharp;
 * - `resources/samples/photos.json`: every file's size, so the media rows need no probing;
 * - `apps/marketing/src/content/shop-kinds.json`: each kind's key and label.
 *
 * Without a folder only the marketing file is rewritten (after a label change).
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

const { kinds } = JSON.parse(await readFile(path.join(samples, "packs.json"), "utf8"));
const products = kinds.flatMap((kind) => kind.categories.flatMap((category) => category.products));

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
    }
    await writeFile(path.join(samples, "photos.json"), `${JSON.stringify(photos, null, 4)}\n`);
}

const labels = kinds.map(({ key, label }) => ({ key, label }));
await writeFile(path.join(marketing, "src/content/shop-kinds.json"), `${JSON.stringify(labels, null, 4)}\n`);
