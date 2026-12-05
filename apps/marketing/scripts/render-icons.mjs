#!/usr/bin/env node
/**
 * Renders the PNG icons from the logo slot's tile (PLAN P6.2), with Playwright's Chromium and no
 * server or image library:
 *
 * - `src/app/apple-icon.png`, 180×180: the tile full bleed (iOS rounds the corners itself).
 * - `public/brand/icon-512-maskable.png`, 512×512: full bleed, the glyph inside the maskable safe
 *   zone (the centre 80% circle), for the manifest.
 *
 *   node apps/marketing/scripts/render-icons.mjs
 *
 * The favicon is `src/app/icon.svg` itself. Rerun this after changing the tile, and replace all
 * three when the owner's logo lands (PLAN §6 #2). One browser at a time.
 */
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const APP = join(import.meta.dirname, "..");

/** Raayti purple (`--brand-purple`, hsl 251 100% 68%) and the lucide `box` glyph the tile carries. */
const PURPLE = "#7A5CFF";
const GLYPH = `<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>`;

/**
 * A square of `size` px filled with the tile colour and the glyph at `glyph` of its width, centred.
 * The glyph keeps the favicon's proportion (14 of 24 px) unless the safe zone asks for less.
 */
function svg(size, glyph) {
    const box = size * glyph;
    const offset = (size - box) / 2;
    const scale = box / 24;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="${PURPLE}"/><g transform="translate(${offset} ${offset}) scale(${scale})" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${GLYPH}</g></svg>`;
}

const ICONS = [
    { out: join(APP, "src", "app", "apple-icon.png"), size: 180, glyph: 14 / 24 },
    { out: join(APP, "public", "brand", "icon-512-maskable.png"), size: 512, glyph: 0.5 },
];

const browser = await chromium.launch();
try {
    for (const icon of ICONS) {
        const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size }, deviceScaleFactor: 1 });
        await page.setContent(`<!doctype html><style>*{margin:0}svg{display:block}</style>${svg(icon.size, icon.glyph)}`);
        const png = await page.locator("svg").screenshot({ type: "png", omitBackground: true });
        mkdirSync(dirname(icon.out), { recursive: true });
        writeFileSync(icon.out, png);
        console.log(`${relative(process.cwd(), icon.out)}  ${icon.size}×${icon.size}  ${(png.length / 1024).toFixed(1)} KB`);
        await page.close();
    }
} finally {
    await browser.close();
}
