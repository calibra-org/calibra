#!/usr/bin/env node
/**
 * Writes `public/brand` from `brand-shapes.mjs`: every SVG, a PNG of each (Playwright's Chromium, no
 * image library), `raayti-brand.zip` with all of them, and the site's own icons. Rerun after changing a
 * shape or colour; `src/content/brand-files.test.ts` fails while the SVGs are stale. The other apps
 * (admin, console, storefront, MCP server) and the emails get their copies here too, so the logo has one
 * source: `appFiles` lists them.
 *
 *   node apps/marketing/scripts/render-brand.mjs
 */
import { chromium } from "@playwright/test";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

import { appFiles, brandSvgs, favicon } from "./brand-shapes.mjs";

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

/** `/favicon.ico` for whatever asks for it by name: one 48px PNG in an ICO wrapper. */
await page.setViewportSize({ width: 48, height: 48 });
await page.setContent(`<style>*{margin:0}svg{display:block;width:48px;height:48px}</style>${favicon()}`);
const tab = await page.screenshot({ omitBackground: true });
const icoHeader = Buffer.alloc(22);
icoHeader.writeUInt16LE(1, 2);
icoHeader.writeUInt16LE(1, 4);
icoHeader.writeUInt8(48, 6);
icoHeader.writeUInt8(48, 7);
icoHeader.writeUInt16LE(1, 10);
icoHeader.writeUInt16LE(32, 12);
icoHeader.writeUInt32LE(tab.length, 14);
icoHeader.writeUInt32LE(22, 18);
const ico = Buffer.concat([icoHeader, tab]);
const APPS = join(import.meta.dirname, "..", "..");
for (const app of ["marketing", "admin", "platform"]) writeFileSync(join(APPS, app, "public", "favicon.ico"), ico);

/** The emails' logo: mail apps draw no SVG, so a PNG at twice its shown height (32px). */
const [, logoWidth, logoHeight] = brandSvgs()
    ["raayti-logo.svg"].match(/viewBox="0 0 (\d+) (\d+)"/)
    .map(Number);
const mail = { width: Math.round((64 * logoWidth) / logoHeight), height: 64 };
await page.setViewportSize(mail);
await page.setContent(
    `<style>*{margin:0}svg{display:block;width:${mail.width}px;height:${mail.height}px}</style>${brandSvgs()["raayti-logo.svg"]}`,
);
await page.screenshot({ path: join(OUT, "email-logo.png"), omitBackground: true });
await browser.close();

/** The other apps' copies. */
for (const [path, body] of Object.entries(appFiles())) {
    mkdirSync(dirname(join(APPS, path)), { recursive: true });
    writeFileSync(join(APPS, path), body);
}
for (const app of ["admin", "platform", "web"])
    copyFileSync(join(APP, "apple-icon.png"), join(APPS, app, "src/brand/apple-icon.png"));
writeFileSync(
    join(APPS, "mcp/src/http/brand_icon.ts"),
    `/** Raayti's icon for AI apps that list this server. Written by \`apps/marketing/scripts/render-brand.mjs\`; do not edit. */
export const ICON_SVG = ${JSON.stringify(favicon()).replaceAll('\\"', "'")};

/** The same, as \`/favicon.ico\`. */
export const FAVICON_ICO = "${ico.toString("base64")}";
`,
);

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
