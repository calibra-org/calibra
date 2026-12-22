#!/usr/bin/env node
/**
 * Writes `public/brand` from `brand-shapes.mjs`: every SVG, a PNG of each (Playwright's Chromium, no
 * image library), `raayti-brand.zip` with all of them, and the site's own icons. Rerun after changing a
 * shape or colour; `src/content/brand-files.test.ts` fails while the SVGs are stale.
 *
 *   node apps/marketing/scripts/render-brand.mjs
 */
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

import { brandSvgs, favicon } from "./brand-shapes.mjs";

const OUT = join(import.meta.dirname, "..", "public", "brand");
/** The PNGs' longer side. */
const PNG_WIDTH = 2048;
const ICON_WIDTH = 1024;

mkdirSync(OUT, { recursive: true });
const svgs = Object.entries(brandSvgs());
for (const [name, svg] of svgs) writeFileSync(join(OUT, name), svg);

const shared = svgs.filter(([name]) => name.startsWith("raayti-"));
const files = shared.map(([name]) => name);
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, svg] of shared) {
    const [, w, h] = svg.match(/viewBox="0 0 (\d+) (\d+)"/).map(Number);
    const width = /mark(?:-black|-white|-on-dark)?\.svg$|icon/.test(name) && !name.includes("word") ? ICON_WIDTH : PNG_WIDTH;
    const height = Math.round((width * h) / w);
    await page.setViewportSize({ width, height });
    await page.setContent(`<style>*{margin:0}svg{display:block;width:${width}px;height:${height}px}</style>${svg}`);
    const png = name.replace(".svg", ".png");
    await page.screenshot({ path: join(OUT, png), omitBackground: true });
    files.push(png);
}
/** The site's own icons: the tab's SVG, the touch icon and the manifest's maskable (mark inside the safe circle). */
const APP = join(import.meta.dirname, "..", "src", "app");
writeFileSync(join(APP, "icon.svg"), favicon());
for (const [out, size, share] of [
    [join(APP, "apple-icon.png"), 180, 0.72],
    [join(OUT, "icon-512-maskable.png"), 512, 0.56],
]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${favicon(0, share)}`);
    await page.screenshot({ path: out });
}
await browser.close();

/** A plain ZIP with a fixed date, so the same files always make the same bytes. */
function zip(names) {
    /** 2026-12-22, in DOS format. */
    const DATE = ((2026 - 1980) << 9) | (12 << 5) | 22;
    const parts = [];
    const directory = [];
    let offset = 0;
    for (const name of names) {
        const data = readFileSync(join(OUT, name));
        const packed = deflateRawSync(data, { level: 9 });
        /** Version, flags, deflate, time, date, checksum, sizes, name length, no extra field. */
        const common = Buffer.alloc(26);
        common.writeUInt16LE(20, 0);
        common.writeUInt16LE(8, 4);
        common.writeUInt16LE(DATE, 8);
        common.writeUInt32LE(crc32(data), 10);
        common.writeUInt32LE(packed.length, 14);
        common.writeUInt32LE(data.length, 18);
        common.writeUInt16LE(name.length, 22);
        const tail = Buffer.alloc(14);
        tail.writeUInt32LE(offset, 10);
        directory.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), common, tail, Buffer.from(name));
        const local = [Buffer.from("PK\x03\x04", "latin1"), common, Buffer.from(name), packed];
        parts.push(...local);
        offset += local.reduce((sum, part) => sum + part.length, 0);
    }
    const end = Buffer.alloc(22);
    end.write("PK\x05\x06", 0, "latin1");
    end.writeUInt16LE(names.length, 8);
    end.writeUInt16LE(names.length, 10);
    end.writeUInt32LE(
        directory.reduce((sum, part) => sum + part.length, 0),
        12,
    );
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...parts, ...directory, end]);
}

writeFileSync(join(OUT, "raayti-brand.zip"), zip(files.sort()));
