#!/usr/bin/env node
/**
 * "No request leaves raayti.com" (PLAN §1.5, §4 P1.10): opens a page in Chromium, scrolls it to the
 * bottom at a phone and a desktop width so lazy sections and fonts load, and fails when any request
 * goes to another origin. The runtime half of the guard; `apps/marketing/messages/fa.test.ts` greps
 * the source for stray absolute URLs, and lint bans the libraries that would fetch on their own.
 *
 *   node scripts/check-no-third-party.mjs [--url http://localhost:3003/] [--allow host1,host2] [--json]
 *
 * `--allow` names extra hosts that may be contacted (the enamad seal's host, once it is issued and
 * the CSP lists it, P7). `data:`, `blob:` and `about:` URLs never leave the page and pass.
 *
 * Needs a running server (`pnpm --filter @raayti/marketing start`, or a spin / staging URL) and
 * Playwright's Chromium (`@playwright/test`, a root devDependency). One browser at a time: never
 * next to a build or another Playwright run.
 *
 * Exit codes: 0 every request stayed on the origin, 1 a foreign request was made, 2 the page could
 * not be checked (server down, browser missing).
 */
import { chromium } from "@playwright/test";

const argv = process.argv.slice(2);
const option = (name) => {
    const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
    if (i === -1) return undefined;
    return argv[i].includes("=") ? argv[i].slice(argv[i].indexOf("=") + 1) : argv[i + 1];
};

const url = new URL(option("url") ?? process.env.BASE_URL ?? "http://localhost:3003/");
const allowed = new Set(
    String(option("allow") ?? "")
        .split(",")
        .map((h) => h.trim())
        .filter(Boolean),
);
const json = argv.includes("--json");

/** Widths the page is opened at: the phone (mobile-only images and fonts) and the desktop column. */
const VIEWPORTS = [
    { width: 390, height: 844, isMobile: true, hasTouch: true },
    { width: 1440, height: 900, isMobile: false, hasTouch: false },
];

/** Scrolls to the bottom in viewport steps, so `loading="lazy"` and in-view fetches fire. */
async function scrollThrough(page) {
    await page.evaluate(async () => {
        const step = Math.max(200, window.innerHeight * 0.8);
        for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
            window.scrollTo(0, y);
            await new Promise((resolve) => setTimeout(resolve, 120));
        }
        window.scrollTo(0, document.documentElement.scrollHeight);
    });
}

function isForeign(requestUrl) {
    if (!/^https?:/.test(requestUrl)) return false;
    const target = new URL(requestUrl);
    return target.origin !== url.origin && !allowed.has(target.hostname);
}

async function main() {
    let browser;
    try {
        browser = await chromium.launch();
    } catch (error) {
        console.error(`could not start Chromium (pnpm exec playwright install chromium): ${error.message}`);
        return 2;
    }
    const report = { url: url.href, requests: 0, foreign: [] };
    try {
        for (const viewport of VIEWPORTS) {
            const context = await browser.newContext({
                viewport: { width: viewport.width, height: viewport.height },
                isMobile: viewport.isMobile,
                hasTouch: viewport.hasTouch,
                serviceWorkers: "block",
            });
            const page = await context.newPage();
            page.on("request", (request) => {
                report.requests += 1;
                if (isForeign(request.url())) {
                    report.foreign.push({ width: viewport.width, type: request.resourceType(), url: request.url() });
                }
            });
            const response = await page.goto(url.href, { waitUntil: "load" }).catch((error) => {
                throw new Error(`could not open ${url.href}: ${error.message}`);
            });
            if (!response?.ok()) throw new Error(`${url.href} answered ${response?.status() ?? "nothing"}`);
            await scrollThrough(page);
            await page.waitForLoadState("networkidle");
            await context.close();
        }
    } catch (error) {
        console.error(error.message);
        await browser.close();
        return 2;
    }
    await browser.close();

    if (json) console.log(JSON.stringify(report, null, 2));
    else if (report.foreign.length === 0) console.log(`ok: ${report.requests} requests, all on ${url.origin}`);
    else {
        console.error(`${report.foreign.length} request(s) left ${url.origin}:`);
        for (const r of report.foreign) console.error(`  [${r.width}px ${r.type}] ${r.url}`);
    }
    return report.foreign.length === 0 ? 0 : 1;
}

process.exit(await main());
