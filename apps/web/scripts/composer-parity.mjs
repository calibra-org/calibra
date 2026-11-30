#!/usr/bin/env node
/**
 * Composer parity gate: the bazaar home rendered from its default composition must look exactly like
 * the hand-written home it replaced. Capture full-page screenshots of a shop's home at 390px and
 * 1440px on the base branch, capture again on the composer branch (no design published), then
 * compare: the images must be the same size and match pixel for pixel, allowing only resampling
 * noise (a pixel counts as different when a channel moves by more than 24, and at most 0.1% of the
 * pixels may). Countdown timers (`[role=timer]`) are masked, the carousel's
 * autoplay is given the same settle time in both runs.
 *
 * ```sh
 * node apps/web/scripts/composer-parity.mjs capture --base http://electro.shops.localhost:3000 --out /tmp/parity/before
 * node apps/web/scripts/composer-parity.mjs capture --base http://electro.shops.localhost:3000 --out /tmp/parity/after
 * node apps/web/scripts/composer-parity.mjs compare /tmp/parity/before /tmp/parity/after
 * ```
 *
 * The comparison decodes both PNGs in a headless page (canvas `getImageData`), so the script needs
 * nothing beyond `@playwright/test` (resolved from the repo root). Exit code 1 on any difference.
 */
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const { values: args, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        base: { type: "string" },
        out: { type: "string", default: "composer-parity" },
        path: { type: "string", default: "/" },
        settle: { type: "string", default: "2500" },
    },
});

const VIEWPORTS = [
    { name: "phone", width: 390, height: 844 },
    { name: "desktop", width: 1440, height: 900 },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function capture() {
    if (!args.base) {
        console.error("usage: composer-parity.mjs capture --base <shop url> [--out <dir>] [--path /]");
        process.exit(2);
    }
    const out = path.resolve(args.out);
    mkdirSync(out, { recursive: true });
    const browser = await chromium.launch();
    try {
        for (const viewport of VIEWPORTS) {
            const context = await browser.newContext({
                viewport: { width: viewport.width, height: viewport.height },
                ignoreHTTPSErrors: true,
                reducedMotion: "reduce",
            });
            const page = await context.newPage();
            /** A fake clock: carousels' autoplay and countdowns only move when the script says so. */
            await page.clock.install({ time: new Date("2026-01-01T09:00:00Z") });
            await page.goto(`${args.base.replace(/\/$/, "")}${args.path}`, { waitUntil: "networkidle" });
            await page.evaluate(async () => {
                /** Scroll through once so lazy images load, then back to the top. */
                for (let y = 0; y < document.body.scrollHeight; y += 600) {
                    window.scrollTo(0, y);
                    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
                }
                window.scrollTo(0, 0);
            });
            await page.waitForLoadState("networkidle").catch(() => undefined);
            await page.clock.runFor(Number(args.settle));
            await sleep(500);
            const file = path.join(out, `${viewport.name}.png`);
            await page.screenshot({ path: file, fullPage: true, animations: "disabled", mask: [page.locator("[role=timer]")] });
            console.log(`captured ${file}`);
            await context.close();
        }
    } finally {
        await browser.close();
    }
}

async function compare() {
    const [before, after] = positionals.slice(1);
    if (!before || !after) {
        console.error("usage: composer-parity.mjs compare <before dir> <after dir>");
        process.exit(2);
    }
    const browser = await chromium.launch();
    const page = await browser.newPage();
    let failed = false;
    try {
        for (const viewport of VIEWPORTS) {
            const a = readFileSync(path.join(before, `${viewport.name}.png`)).toString("base64");
            const b = readFileSync(path.join(after, `${viewport.name}.png`)).toString("base64");
            const result = await page.evaluate(
                async ([left, right]) => {
                    const load = (src) =>
                        new Promise((resolve, reject) => {
                            const img = new Image();
                            img.onload = () => resolve(img);
                            img.onerror = reject;
                            img.src = `data:image/png;base64,${src}`;
                        });
                    const [x, y] = await Promise.all([load(left), load(right)]);
                    if (x.width !== y.width || x.height !== y.height) {
                        return { size: [`${x.width}x${x.height}`, `${y.width}x${y.height}`], diff: -1 };
                    }
                    const pixels = (img) => {
                        const canvas = document.createElement("canvas");
                        canvas.width = img.width;
                        canvas.height = img.height;
                        const ctx = canvas.getContext("2d");
                        ctx.drawImage(img, 0, 0);
                        return ctx.getImageData(0, 0, img.width, img.height).data;
                    };
                    const p = pixels(x);
                    const q = pixels(y);
                    let diff = 0;
                    let firstRow = -1;
                    for (let i = 0; i < p.length; i += 4) {
                        const delta = Math.max(
                            Math.abs(p[i] - q[i]),
                            Math.abs(p[i + 1] - q[i + 1]),
                            Math.abs(p[i + 2] - q[i + 2]),
                        );
                        if (delta > 24) {
                            diff += 1;
                            if (firstRow < 0) firstRow = Math.floor(i / 4 / x.width);
                        }
                    }
                    return { size: [`${x.width}x${x.height}`], diff, firstRow, total: x.width * x.height };
                },
                [a, b],
            );
            const ok = result.diff >= 0 && result.diff <= result.total * 0.001;
            if (!ok) failed = true;
            console.log(
                `${ok ? "PASS" : "FAIL"}  ${viewport.name}: ${result.size.join(" vs ")}` +
                    (result.diff > 0 ? `, ${result.diff} differing pixels (first at row ${result.firstRow})` : ""),
            );
        }
    } finally {
        await browser.close();
    }
    process.exit(failed ? 1 : 0);
}

const command = positionals[0];
if (command === "capture") await capture();
else if (command === "compare") await compare();
else {
    console.error("usage: composer-parity.mjs capture|compare …");
    process.exit(2);
}
