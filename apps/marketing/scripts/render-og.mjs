#!/usr/bin/env node
/**
 * Renders the share card (PLAN P6.4): opens the dev-only `/og-preview` page in Chromium, waits for
 * the fonts and the hero's entrance animations, screenshots its 1200×630 card to
 * `public/og/home.png`, and writes the PNG's content hash into `src/content/og-image.ts`, which
 * versions the card's URL (`/og/home.png?v=<hash>`): Telegram and Bale cache a preview per URL.
 *
 *   pnpm --filter @raayti/marketing dev                    # in another terminal: the page is dev-only
 *   node apps/marketing/scripts/render-og.mjs [--url http://localhost:3003/og-preview]
 *
 * Developer-run, never part of `next build`. A real browser shapes the Persian (Satori cannot, see
 * analysis 09 §6.3). No image library: Playwright's PNG is written as it is, and if it is over the
 * 200 KB budget the script fails and the card's layout or art is simplified (or the owner
 * re-exports the art); `sharp` is not added for this. One browser at a time: never next to a build
 * or another Playwright run.
 *
 * Exit codes: 0 written and inside budget, 1 written but over budget or the wrong size, 2 the page
 * could not be rendered (server down, browser missing).
 */
import { chromium } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const argv = process.argv.slice(2);
const option = (name) => {
    const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
    if (i === -1) return undefined;
    return argv[i].includes("=") ? argv[i].slice(argv[i].indexOf("=") + 1) : argv[i + 1];
};

const APP = join(import.meta.dirname, "..");
const OUT = join(APP, "public", "og", "home.png");
const MANIFEST = join(APP, "src", "content", "og-image.ts");
const url = option("url") ?? "http://localhost:3003/og-preview";
const SIZE = { width: 1200, height: 630 };
const MAX_BYTES = 200 * 1024;

/** A PNG's pixel size, from its IHDR chunk. */
function pngSize(buffer) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

let png;
const browser = await chromium.launch().catch((error) => {
    console.error(`render-og: no Chromium (${error.message.split("\n")[0]})`);
    process.exit(2);
});
try {
    const page = await browser.newPage({ viewport: SIZE, deviceScaleFactor: 1, reducedMotion: "no-preference" });
    const response = await page.goto(url, { waitUntil: "load" }).catch(() => null);
    if (!response?.ok()) {
        console.error(`render-og: ${url} did not answer 200 (is \`next dev\` running? the page 404s in production)`);
        process.exit(2);
    }
    const card = page.locator("[data-og-card]");
    await card.waitFor();
    /** `next dev`'s own badge floats over every page; it is not part of the card. */
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
    });
    png = await card.screenshot({ type: "png", animations: "disabled" });
} finally {
    await browser.close();
}

const size = pngSize(png);
const version = createHash("sha256").update(png).digest("hex").slice(0, 12);

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, png);
writeFileSync(
    MANIFEST,
    `/**
 * The share card, \`public/og/home.png\`. Written by \`scripts/render-og.mjs\`; do not edit by hand.
 * \`version\` is the first 12 hex digits of the PNG's sha256, \`src/lib/metadata.test.ts\` checks it and
 * the size against the file.
 */
export const ogImage = {
    path: "/og/home.png",
    version: "${version}",
    width: ${size.width},
    height: ${size.height},
} as const;
`,
);

const kb = (png.length / 1024).toFixed(1);
console.log(`${relative(process.cwd(), OUT)}  ${size.width}×${size.height}  ${kb} KB  v=${version}`);

if (size.width !== SIZE.width || size.height !== SIZE.height) {
    console.error(`render-og: expected ${SIZE.width}×${SIZE.height}`);
    process.exit(1);
}
if (png.length > MAX_BYTES) {
    console.error(`render-og: ${kb} KB is over the 200 KB budget`);
    process.exit(1);
}
