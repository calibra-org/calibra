/**
 * The storefront's one lab method for hydration INP (docs/performance-round-2.md, B0), shared by
 * `perf-measure.mjs` and `scripts/perf/runtime-web.mjs` so both report the same number.
 *
 * A shopper's first tap usually lands while the page is still hydrating, and that tap waits for
 * whatever long task is running. One tap at a fixed moment (first contentful paint, say) mostly
 * lands before the scripts have even arrived on a slow link and measures nothing; one tap after
 * the network is idle misses hydration. So the method taps a non-interactive point of the page
 * again and again, from first contentful paint until the page has loaded and stayed quiet, and
 * reports `web-vitals`' INP for the visit: with fewer than 50 interactions that is the slowest
 * tap, i.e. the worst wait a shopper tapping during hydration gets. The caller sets the device and
 * throttling (the round's profile is a Pixel 7 at 4× CPU, 150 ms RTT, 1.6 Mbps).
 *
 * Each result carries the `web-vitals` attribution of that slowest tap (input delay, processing,
 * presentation delay, and the long animation frames it overlapped with their scripts: LoAF), the
 * page's long animation frames until the end of the taps, and optionally a Chrome trace of the run
 * (`tracePath`, gzipped) to open in the Performance panel.
 *
 * The tapped point is the centre of the largest element in the first viewport with nothing
 * interactive at that point (a heading, text, a banner that is not a link), chosen once the first
 * paint is there, so a tap never follows a link. A run whose URL changed anyway is flagged
 * `navigated`, and one without such a point taps nothing; both should be discarded.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The `web-vitals` attribution build the storefront already ships (`apps/web/node_modules`). */
function attributionLibrary() {
    return readFileSync(path.join(import.meta.dirname, "../node_modules/web-vitals/dist/web-vitals.attribution.iife.js"), "utf8");
}

/** Init script: `web-vitals` INP with attribution, plus every long animation frame, into `window.__hyd`. */
export function hydrationInitScript() {
    return `${attributionLibrary()}
;(() => {
  const h = (window.__hyd = { inp: null, attribution: null, loafs: [] });
  const scripts = (e) => (e.scripts || []).map((s) => ({
    src: s.sourceURL ? s.sourceURL.replace(location.origin, "") : "",
    fn: s.sourceFunctionName || "",
    invoker: s.invoker || "",
    type: s.invokerType || "",
    duration: Math.round(s.duration),
    forcedLayout: Math.round(s.forcedStyleAndLayoutDuration || 0),
  }));
  webVitals.onINP((m) => {
    const a = m.attribution || {};
    h.inp = m.value;
    h.attribution = {
      target: a.interactionTarget || null,
      type: a.interactionType || null,
      time: a.interactionTime ?? null,
      loadState: a.loadState || null,
      inputDelay: Math.round(a.inputDelay ?? 0),
      processing: Math.round(a.processingDuration ?? 0),
      presentation: Math.round(a.presentationDelay ?? 0),
      loaf: (a.longAnimationFrameEntries || []).map((e) => ({
        start: Math.round(e.startTime), duration: Math.round(e.duration),
        blocking: Math.round(e.blockingDuration), scripts: scripts(e),
      })),
    };
  }, { reportAllChanges: true, durationThreshold: 0 });
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        h.loafs.push({ start: Math.round(e.startTime), duration: Math.round(e.duration), blocking: Math.round(e.blockingDuration), scripts: scripts(e) });
    }).observe({ type: "long-animation-frame", buffered: true });
  } catch {}
})();`;
}

/**
 * Picks a point on text in the first viewport where nothing interactive is stacked: not the
 * element, not an ancestor, and not a stretched link's overlay above it (`elementsFromPoint` lists
 * every box at the point). Text is preferred because a banner or an image may turn into a link once
 * its client code hydrates; the largest such text box wins. `null` when the viewport has none.
 */
function pickTapPoint() {
    const interactive =
        "a,button,input,select,textarea,label,summary,img,picture,svg,[role=button],[role=link],[role=tab],[tabindex],[contenteditable],[data-href]";
    const w = innerWidth;
    const h = innerHeight;
    const free = (x, y) => {
        const stack = document.elementsFromPoint(x, y);
        return stack.length > 0 && !stack.some((el) => el.matches(interactive) || el.closest(interactive));
    };
    const candidates = [];
    for (const el of document.querySelectorAll("body *")) {
        if (el.closest(interactive)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 24 || r.height < 12 || r.top < 0 || r.left < 0 || r.bottom > h || r.right > w) continue;
        const text = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
        candidates.push({ text, area: r.width * r.height, x: r.left + r.width / 2, y: r.top + r.height / 2 });
    }
    /** Text first, then any other box; larger first. */
    candidates.sort((a, b) => Number(b.text) - Number(a.text) || b.area - a.area);
    const c = candidates.find((c) => free(c.x, c.y));
    return c ? { x: Math.round(c.x), y: Math.round(c.y) } : null;
}

/** Whether the point is still free of anything interactive (hydration can turn a box into a link). */
function pointIsFree({ x, y }) {
    const interactive =
        "a,button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[tabindex],[contenteditable],[data-href]";
    const stack = document.elementsFromPoint(x, y);
    return stack.length > 0 && !stack.some((el) => el.matches(interactive) || el.closest(interactive));
}

/**
 * One visit with taps during hydration. `page` is a fresh page whose context ran
 * {@link hydrationInitScript} and whose throttling is already applied.
 *
 * @param {import("@playwright/test").Page} page
 * @param {{ url: string, touch?: boolean, intervalMs?: number, settleMs?: number, browser?: import("@playwright/test").Browser, tracePath?: string }} options
 */
export async function measureHydrationInp(page, { url, touch = true, intervalMs = 100, settleMs = 1500, browser, tracePath }) {
    if (tracePath && browser) await browser.startTracing(page, { screenshots: false });
    let loadedAt = null;
    const startUrl = new URL(url);
    await page.goto(url, { waitUntil: "commit", timeout: 120_000 });
    page.waitForLoadState("load", { timeout: 120_000 })
        .then(() => {
            loadedAt = Date.now();
        })
        .catch(() => {
            loadedAt = Date.now();
        });
    await page
        .waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0, null, {
            timeout: 60_000,
            polling: 16,
        })
        .catch(() => undefined);
    let point = null;
    const started = Date.now();
    let taps = 0;
    for (;;) {
        /**
         * Re-checked before every tap (a cheap task between taps), and re-picked once it turned
         * interactive or while the first paint had no free point yet.
         */
        if (point === null || !(await page.evaluate(pointIsFree, point).catch(() => false)))
            point = await page.evaluate(pickTapPoint).catch(() => null);
        if (point === null) {
            if ((loadedAt !== null && Date.now() - loadedAt >= settleMs) || Date.now() - started > 60_000) break;
            await sleep(intervalMs);
            continue;
        }
        if (touch) await page.touchscreen.tap(point.x, point.y).catch(() => undefined);
        else await page.mouse.click(point.x, point.y).catch(() => undefined);
        taps += 1;
        if (loadedAt !== null && Date.now() - loadedAt >= settleMs) break;
        if (Date.now() - started > 60_000) break;
        await sleep(intervalMs);
    }
    /** A hidden page makes `web-vitals` report the final INP. */
    await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await sleep(100);
    const result = await page.evaluate(() => window.__hyd ?? null);
    const now = new URL(page.url());
    if (tracePath && browser) {
        const trace = await browser.stopTracing();
        rmSync(tracePath, { force: true });
        writeFileSync(tracePath, gzipSync(trace));
    }
    const loafs = result?.loafs ?? [];
    return {
        inp: result?.inp ?? null,
        attribution: result?.attribution ?? null,
        taps,
        point,
        navigated: now.pathname !== startUrl.pathname,
        loafCount: loafs.length,
        loafMaxMs: loafs.reduce((m, e) => Math.max(m, e.duration), 0),
        loafBlockingMs: loafs.reduce((s, e) => s + e.blocking, 0),
        topScripts: topScripts(loafs),
    };
}

/** The scripts that blocked longest across the visit's long animation frames, summed per source. */
export function topScripts(loafs, limit = 8) {
    const by = new Map();
    for (const frame of loafs)
        for (const s of frame.scripts) {
            const key = `${s.src || "(inline)"} ${s.fn || s.invoker}`;
            by.set(key, (by.get(key) ?? 0) + s.duration);
        }
    return [...by.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([script, ms]) => ({ script, ms }));
}
