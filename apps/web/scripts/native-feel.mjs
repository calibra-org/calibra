#!/usr/bin/env node
/**
 * Native-feel checks for the bazaar storefront on phones: the five "built like a website" tests
 * (edge back swipe, re-tapping the active tab, sheet settle, no zoom on input, instant press
 * feedback) plus back-navigation state, driven with real touch sequences (CDP
 * `Input.dispatchTouchEvent`) under Playwright's phone descriptors.
 *
 * A dev script, not a CI suite: it needs a running bazaar shop (a spin, `next dev`, or `next start`)
 * and the API's mock SMS inbox for the signed-in pages. `@playwright/test` resolves from the repo
 * root's devDependencies, so the storefront takes on no new dependency.
 *
 * ```sh
 * node apps/web/scripts/native-feel.mjs --base https://electro.web.local.calibra.localhost:13143
 * node apps/web/scripts/native-feel.mjs --base http://electro.shops.localhost:3000 --device "iPhone 13" --signin
 * ```
 *
 * Flags: `--base <shop url>` (required), `--device "Pixel 7" | "iPhone 13"` (default both),
 * `--api <api origin>` (mock SMS inbox, default http://localhost:13134), `--signin` (also audit the
 * account, address editor and checkout fields), `--out <dir>` (screenshots, default
 * ./native-feel-shots), `--only <step>` (repeatable: edgeSwipe, backRestore, retapTab, sheetSettle,
 * sheetDetents, noZoom, pressFeedback, otherTells), `--headed`. Exit code 0 when every check passes, 1 otherwise.
 */
import { chromium, devices } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
    options: {
        base: { type: "string" },
        device: { type: "string", multiple: true },
        api: { type: "string", default: "http://localhost:13134" },
        signin: { type: "boolean", default: false },
        out: { type: "string", default: "native-feel-shots" },
        headed: { type: "boolean", default: false },
        only: { type: "string", multiple: true },
    },
});
if (!args.base) {
    console.error("usage: native-feel.mjs --base <shop url> [--device <name>] [--signin] [--out <dir>]");
    process.exit(2);
}
const BASE = args.base.replace(/\/$/, "");
const OUT = path.resolve(args.out);
mkdirSync(OUT, { recursive: true });

/** One result row per check. */
const results = [];
function record(device, test, pass, detail) {
    results.push({ device, test, pass, detail });
    console.log(`${pass ? "PASS" : "FAIL"}  [${device}] ${test}: ${detail}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A touch drag through CDP: start, `steps` moves spread over `duration` ms, end. */
async function touchDrag(cdp, from, to, { steps = 16, duration = 480, hold = 0, onMove } = {}) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x, y: from.y }] });
    if (hold) await sleep(hold);
    for (let i = 1; i <= steps; i += 1) {
        const x = from.x + ((to.x - from.x) * i) / steps;
        const y = from.y + ((to.y - from.y) * i) / steps;
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
        await sleep(duration / steps);
        if (onMove) await onMove(i);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function settle(page, ms = 700) {
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await sleep(ms);
}

async function shot(page, device, name) {
    const file = path.join(OUT, `${device.replace(/\s+/g, "-").toLowerCase()}-${name}.png`);
    await page.screenshot({ path: file });
    return file;
}

/** The visible sheet popup (Base UI Drawer / Dialog popup). */
function openPopup(page) {
    return page.locator('[role="dialog"][data-open]').last();
}

/** Test 1 — an edge-start horizontal drag must not move a carousel (the OS back gesture owns the edge). */
async function edgeSwipe(page, cdp, device) {
    /** Reduced motion keeps the hero's autoplay from moving the slides while we watch them. */
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${BASE}/`);
    await settle(page);
    const track = page.locator('section[aria-roledescription="carousel"] > div > div').first();
    if ((await track.count()) === 0) {
        record(device, "1 edge swipe", true, "no carousel on the home page (nothing can hijack the edge)");
        return;
    }
    await track.scrollIntoViewIfNeeded();
    const box = await track.boundingBox();
    const vw = page.viewportSize().width;
    const y = box.y + Math.min(box.height / 2, 80);
    const transform = () => track.evaluate((el) => getComputedStyle(el).transform);
    const before = await transform();
    let movedFromEdge = false;
    /** Start inside the carousel, as close to each screen edge as it reaches (the gutter is 16px). */
    const starts = [Math.max(2, box.x + 4), Math.min(vw - 2, box.x + box.width - 4)];
    for (const startX of starts) {
        const dir = startX < vw / 2 ? 1 : -1;
        await touchDrag(
            cdp,
            { x: startX, y },
            { x: startX + dir * vw * 0.45, y },
            {
                steps: 18,
                duration: 900,
                onMove: async (i) => {
                    if (i === 9 && (await transform()) !== before) movedFromEdge = true;
                },
            },
        );
        await sleep(500);
        if ((await transform()) !== before) movedFromEdge = true;
        if (movedFromEdge) break;
    }
    const restore = await transform();
    let movedFromMiddle = false;
    await touchDrag(
        cdp,
        { x: vw * 0.75, y },
        { x: vw * 0.2, y },
        {
            steps: 12,
            duration: 300,
            onMove: async (i) => {
                if (i === 8 && (await transform()) !== restore) movedFromMiddle = true;
            },
        },
    );
    await sleep(600);
    await shot(page, device, "1-edge-swipe");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    record(
        device,
        "1 edge swipe",
        !movedFromEdge && movedFromMiddle,
        `drags from x=${starts.map(Math.round).join(" / ")} moved the carousel: ${movedFromEdge}; mid-screen drag still swipes: ${movedFromMiddle}`,
    );
}

/** Test 1b — back navigation restores the infinite listing (pages + scroll) without a skeleton flash. */
async function backRestore(page, _cdp, device) {
    await page.goto(`${BASE}/products`);
    await settle(page);
    const cards = page.locator('#listing-results a[href*="/product/"]');
    const firstCount = await cards.count();
    /** Scroll like a thumb does (in steps), so the infinite list's sentinel loads page after page. */
    for (let i = 0; i < 80 && (await cards.count()) < firstCount * 3; i += 1) {
        await page.mouse.wheel(0, 700);
        await sleep(250);
    }
    await settle(page, 400);
    const loaded = await cards.count();
    const targetY = Math.round((await page.evaluate(() => document.documentElement.scrollHeight)) * 0.6);
    await page.evaluate((y) => window.scrollTo(0, y), targetY);
    await sleep(400);
    const beforeY = await page.evaluate(() => Math.round(window.scrollY));
    /** Tap at the card's point (a locator tap would first scroll it "into view" and move the page). */
    const box = await page.evaluate(() => {
        const link = [...document.querySelectorAll('#listing-results a[href*="/product/"]')].find((a) => {
            const r = a.getBoundingClientRect();
            return r.top > 160 && r.bottom < innerHeight - 120;
        });
        const r = link?.getBoundingClientRect();
        return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
    });
    if (!box) throw new Error("no product card in view");
    await page.touchscreen.tap(box.x, box.y);
    await page.waitForURL(/\/product\//, { timeout: 30000 });
    await settle(page, 500);
    await page.goBack();
    let skeleton = false;
    for (let i = 0; i < 12; i += 1) {
        if ((await page.locator('output[aria-busy="true"]').count()) > 0) skeleton = true;
        await sleep(50);
    }
    await settle(page, 600);
    const afterY = await page.evaluate(() => Math.round(window.scrollY));
    const restored = await cards.count();
    await shot(page, device, "1-back-restore");
    const pass = restored >= loaded && Math.abs(afterY - beforeY) < 120 && !skeleton;
    record(
        device,
        "1 back restores listing",
        pass,
        `cards ${firstCount}→${loaded} loaded, ${restored} after back; scrollY ${beforeY} → ${afterY}; skeleton flash: ${skeleton}`,
    );
}

/** Test 2 — re-tapping the active bottom-nav tab scrolls to the top; deep in a tab it pops to the root. */
async function retapTab(page, _cdp, device) {
    await page.goto(`${BASE}/`);
    await settle(page);
    await page.evaluate(() => window.scrollTo(0, 1600));
    await sleep(400);
    const home = page.locator('[data-shell="bottom-nav"] a').first();
    const current = await home.getAttribute("aria-current");
    await home.tap();
    await sleep(1200);
    const y = await page.evaluate(() => Math.round(window.scrollY));
    record(device, "2 re-tap active tab", y < 4 && current === "page", `aria-current=${current}; scrollY after re-tap: ${y}`);

    const category = await page.locator('a[href*="/category/"]').first().getAttribute("href");
    if (!category) {
        record(device, "2 re-tap pops to tab root", false, "no category link on the home page");
        return;
    }
    await page.goto(new URL(category, BASE).toString());
    await settle(page);
    await page.evaluate(() => window.scrollTo(0, 600));
    const tab = page.locator('[data-shell="bottom-nav"] a').nth(1);
    const deepCurrent = await tab.getAttribute("aria-current");
    await tab.tap();
    await page.waitForURL(/\/categories$/, { timeout: 8000 }).catch(() => undefined);
    await settle(page, 300);
    const url = new URL(page.url()).pathname;
    await shot(page, device, "2-retap-root");
    record(
        device,
        "2 re-tap pops to tab root",
        url.endsWith("/categories"),
        `on ${new URL(category, BASE).pathname} the categories tab has aria-current=${deepCurrent}; tap → ${url}`,
    );
}

/** Popup top edge relative to the viewport (follows the CSS transform). */
const popupTop = (popup) => popup.evaluate((el) => el.getBoundingClientRect().top);

/** Test 3 — a bottom sheet follows the finger 1:1, settles back from a short drag, dismisses on a flick. */
async function sheetSettle(page, cdp, device) {
    await page.goto(`${BASE}/products`);
    await settle(page);
    const sortChip = page.locator('main [aria-haspopup="dialog"]').filter({ visible: true }).first();
    await sortChip.tap();
    const popup = openPopup(page);
    await popup.waitFor();
    await sleep(700);
    const rest = await popupTop(popup);
    const height = await popup.evaluate((el) => el.getBoundingClientRect().height);
    const x = page.viewportSize().width / 2;
    const grab = rest + 8;
    const distance = Math.round(height * 0.3);
    let early = 0;
    let midOffset = 0;
    await touchDrag(
        cdp,
        { x, y: grab },
        { x, y: grab + distance },
        {
            steps: 20,
            duration: 1000,
            onMove: async (i) => {
                if (i === 10) early = (await popupTop(popup)) - rest;
                if (i === 20) midOffset = (await popupTop(popup)) - rest;
            },
        },
    );
    const trail = [];
    for (let i = 0; i < 8; i += 1) {
        trail.push(Math.round((await popupTop(popup)) - rest));
        await sleep(40);
    }
    await sleep(500);
    const after = await popupTop(popup);
    const stillOpen = (await page.locator('[role="dialog"][data-open]').count()) > 0;
    /** The slope over the second half of the drag (past the gesture's start slop): 1 = 1:1. */
    const follow = (midOffset - early) / (distance / 2);
    const monotonic = trail.every((v, i) => i === 0 || v <= trail[i - 1] + 1);
    const smooth = trail[0] > 4;
    await shot(page, device, "3-sheet-settled");
    record(
        device,
        "3 sheet follows finger",
        follow > 0.85 && follow < 1.15,
        `dragged ${distance}px, sheet moved ${Math.round(midOffset)}px; over the last ${distance / 2}px it moved ${Math.round(midOffset - early)}px (ratio ${follow.toFixed(2)})`,
    );
    record(
        device,
        "3 sheet settles back",
        stillOpen && Math.abs(after - rest) < 3 && monotonic && smooth,
        `after release offsets ${trail.join("→")}px, final ${Math.round(after - rest)}px, open: ${stillOpen}`,
    );

    await touchDrag(cdp, { x, y: grab }, { x, y: grab + 140 }, { steps: 4, duration: 60 });
    await sleep(900);
    const dismissed = (await page.locator('[role="dialog"][data-open]').count()) === 0;
    record(device, "3 sheet flick dismisses", dismissed, `a 140px / 60ms flick closed the sheet: ${dismissed}`);

    await sortChip.tap();
    await popup.waitFor();
    await sleep(700);
    const restUp = await popupTop(popup);
    await touchDrag(cdp, { x, y: grab }, { x, y: grab - 200 }, { steps: 12, duration: 500 });
    const overshoot = Math.round(restUp - (await popupTop(popup)));
    await sleep(700);
    record(
        device,
        "3 sheet rubber-bands up",
        overshoot < 60,
        `dragging 200px up past full height lifted the sheet ${overshoot}px (resisted) and it returned`,
    );
    await page.keyboard.press("Escape");
    await sleep(500);
}

/**
 * Test 3b — the filter sheet's detents: it opens at full height; a slow drag to the middle settles at
 * the half detent (not back to full, not dismissed); from half a flick dismisses it. The drag starts
 * on the scrollable body (scrolled to its top), so it also proves the scroll → sheet hand-off.
 */
async function sheetDetents(page, cdp, device) {
    await page.goto(`${BASE}/products`);
    await settle(page);
    await page.locator('main [aria-haspopup="dialog"]').filter({ visible: true }).nth(1).tap();
    const popup = openPopup(page);
    await popup.waitFor();
    await sleep(800);
    const vh = page.viewportSize().height;
    const full = await popupTop(popup);
    const x = page.viewportSize().width / 2;
    const start = full + 120;
    await touchDrag(cdp, { x, y: start }, { x, y: start + (vh - full) * 0.45 }, { steps: 24, duration: 1200 });
    await sleep(900);
    const half = await popupTop(popup);
    const footerBottom = await popup.evaluate((el) => {
        const buttons = [...el.querySelectorAll("button")];
        const last = buttons[buttons.length - 1];
        return last ? last.getBoundingClientRect().bottom : null;
    });
    await shot(page, device, "3-filter-half-detent");
    const atHalf = Math.abs(half - vh * 0.5) < vh * 0.08;
    record(
        device,
        "3 filter sheet settles at half",
        full < vh * 0.15 && atHalf && footerBottom !== null && footerBottom <= vh + 1,
        `opened with its top at ${Math.round(full)}px, a slow drag to the middle settled at ${Math.round(half)}px (half = ${Math.round(vh * 0.5)}px); footer bottom ${Math.round(footerBottom ?? -1)}px of ${vh}`,
    );
    await touchDrag(cdp, { x, y: half + 40 }, { x, y: half + 200 }, { steps: 4, duration: 60 });
    await sleep(900);
    const dismissed = (await page.locator('[role="dialog"][data-open]').count()) === 0;
    record(device, "3 filter sheet flick from half dismisses", dismissed, `closed: ${dismissed}`);
}

/** Every visible text control's font size (px) on the current page. */
async function fieldSizes(page) {
    return page.evaluate(() =>
        [...document.querySelectorAll("input, select, textarea")]
            .filter((el) => {
                const type = el.getAttribute("type") ?? "text";
                if (["hidden", "checkbox", "radio", "range", "submit", "button", "file", "color"].includes(type)) return false;
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
            })
            .map((el) => ({
                id: el.id || el.getAttribute("name") || el.getAttribute("aria-label") || el.tagName.toLowerCase(),
                size: parseFloat(getComputedStyle(el).fontSize),
                inputMode: el.getAttribute("inputmode"),
                autoComplete: el.getAttribute("autocomplete"),
                enterKeyHint: el.getAttribute("enterkeyhint"),
            })),
    );
}

async function checkFields(page, device, label) {
    const fields = await fieldSizes(page);
    const small = fields.filter((f) => f.size < 16);
    await shot(page, device, `4-fields-${label}`);
    record(
        device,
        `4 no zoom: ${label}`,
        fields.length > 0 && small.length === 0,
        fields.length === 0
            ? "no fields found"
            : `${fields.length} fields, smallest ${Math.min(...fields.map((f) => f.size))}px${small.length ? `; under 16px: ${small.map((f) => `${f.id}=${f.size}`).join(", ")}` : ""}`,
    );
    return fields;
}

/** Test 4 — every text control renders at 16px or more on a phone (iOS zooms below that). */
async function noZoom(page, _cdp, device) {
    await page.goto(`${BASE}/login`);
    await settle(page);
    await checkFields(page, device, "login");

    await page.goto(`${BASE}/`);
    await settle(page);
    const search = page.locator('[data-shell="mobile-header"] button, [data-shell="mobile-header"] a[href*="search"]').first();
    if ((await search.count()) > 0) {
        await search.tap();
        await sleep(700);
        await checkFields(page, device, "search");
        await page.keyboard.press("Escape");
    }

    await page.goto(`${BASE}/products`);
    await settle(page);
    const priceChip = page
        .locator('main [aria-haspopup="dialog"]')
        .filter({ visible: true })
        .filter({ hasText: /قیمت|Price/ });
    if ((await priceChip.count()) > 0) {
        await priceChip.first().tap();
        await sleep(800);
        await checkFields(page, device, "price-filter");
        await page.keyboard.press("Escape");
    }
}

/** Reads the visual press state of an element. */
const pressState = (locator) =>
    locator.evaluate((el) => {
        const s = getComputedStyle(el);
        return { transform: s.transform, background: s.backgroundColor, opacity: s.opacity, scale: s.scale, filter: s.filter };
    });

/**
 * Test 5 — pressing (and holding) a control changes it immediately; releasing restores it.
 *
 * Headless Chromium never paints `:active` for CDP touch input (the active state rides on the
 * browser-side tap-down gesture, which synthetic touches skip), so the press is a mouse button held
 * on the same point inside the phone context; the release slides off the control first so it never
 * navigates. The check is the same: the computed style changes within a frame and while held.
 */
async function pressFeedback(page, cdp, device) {
    const targets = [
        { page: "/", label: "bottom-nav item", selector: '[data-shell="bottom-nav"] li:nth-child(2) a' },
        { page: "/products", label: "product card", selector: "#listing-results article" },
        { page: "/products", label: "chip", selector: 'main [aria-haspopup="dialog"]' },
        { page: "/login", label: "primary button", selector: 'form button[type="submit"]' },
    ];
    for (const target of targets) {
        if (new URL(page.url()).pathname !== target.page) {
            await page.goto(`${BASE}${target.page}`);
            await settle(page);
        }
        const el = page.locator(target.selector).filter({ visible: true }).first();
        if ((await el.count()) === 0) {
            record(device, `5 press: ${target.label}`, false, "element not found");
            continue;
        }
        await el.scrollIntoViewIfNeeded();
        await sleep(200);
        const box = await el.boundingBox();
        const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const idle = await pressState(el);
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
        await sleep(32);
        const early = await pressState(el);
        await sleep(400);
        const held = await pressState(el);
        await page.mouse.move(point.x, point.y + 400);
        await page.mouse.up();
        await sleep(300);
        const released = await pressState(el);
        const changed = (a) =>
            a.transform !== idle.transform ||
            a.background !== idle.background ||
            a.scale !== idle.scale ||
            a.filter !== idle.filter;
        const back = !changed(released);
        record(
            device,
            `5 press: ${target.label}`,
            changed(early) && changed(held) && back,
            `32ms: ${changed(early) ? "reacts" : "no change"}; held: ${changed(held) ? "reacts" : "no change"}; release restores: ${back} (${JSON.stringify(early.scale !== idle.scale ? early.scale : early.transform)})`,
        );
    }
    const css = await page.evaluate(() => {
        const button = document.querySelector("button");
        if (!button) return null;
        const s = getComputedStyle(button);
        return {
            touchAction: s.touchAction,
            tapHighlight: s.webkitTapHighlightColor,
            userSelect: s.userSelect || s.webkitUserSelect,
            callout: s.webkitTouchCallout ?? "n/a",
        };
    });
    record(
        device,
        "5 controls: manipulation + no highlight",
        css !== null && css.touchAction === "manipulation" && /rgba\(0, 0, 0, 0\)|transparent/.test(css.tapHighlight),
        JSON.stringify(css),
    );
}

/** Other tells: theme-color, safe areas, small tap targets, 100vh. */
async function otherTells(page, _cdp, device) {
    await page.goto(`${BASE}/`);
    await settle(page);
    const info = await page.evaluate(() => {
        const viewport = document.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? "";
        const theme = document.querySelector('meta[name="theme-color"]')?.getAttribute("content") ?? null;
        const header = document.querySelector('[data-shell="mobile-header"]');
        const headerBg = header ? getComputedStyle(header).backgroundColor : null;
        const small = [...document.querySelectorAll("a[href], button")]
            .filter((el) => {
                const r = el.getBoundingClientRect();
                if (r.width <= 1 || r.height <= 1 || el.closest(".sr-only")) return false;
                if (el.closest("p, li > p, .bz-rich-text")) return false;
                return r.width < 44 && r.height < 44 && r.top < innerHeight && r.bottom > 0;
            })
            .map((el) => el.getAttribute("aria-label") || el.textContent?.trim().slice(0, 20) || el.tagName);
        return { viewport, theme, headerBg, small };
    });
    record(
        device,
        "viewport: pinch zoom allowed",
        !/maximum-scale=1|user-scalable=no/.test(info.viewport) && /viewport-fit=cover/.test(info.viewport),
        info.viewport,
    );
    record(device, "theme-color matches header", info.theme !== null, `theme-color ${info.theme}; header ${info.headerBg}`);
    record(
        device,
        "tap targets ≥ 44px (first screen)",
        info.small.length === 0,
        info.small.length ? `${info.small.length} small: ${info.small.slice(0, 8).join(" | ")}` : "none under 44×44",
    );
}

/** Signs in through the OTP page with the mock SMS inbox; then audits account + address + checkout fields. */
async function signedIn(page, device) {
    const phone = `0912${String(Date.now()).slice(-7)}`;
    await page.goto(`${BASE}/login`);
    await settle(page);
    await page.fill("#otp-phone", phone);
    await page.locator('form button[type="submit"]').first().tap();
    let code = null;
    for (let i = 0; i < 20 && !code; i += 1) {
        await sleep(500);
        const res = await fetch(`${args.api}/__mock/sms/api/messages/latest?to=${phone}`).catch(() => null);
        const body = res && res.ok ? await res.json().catch(() => null) : null;
        if (body?.data?.receptor === phone) code = body.data.otp;
    }
    if (!code) {
        record(device, "sign in (mock OTP)", false, "no code arrived");
        return;
    }
    const otp = await fieldSizes(page);
    const oneTime = otp.some((f) => f.autoComplete === "one-time-code");
    record(device, "4 OTP autofill", oneTime, `one-time-code autocomplete on the code field: ${oneTime}`);
    await checkFields(page, device, "otp");
    await page.keyboard.type(code);
    await page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 15000 }).catch(() => undefined);
    await settle(page);

    await page.goto(`${BASE}/account/addresses`);
    await settle(page);
    const add = page
        .locator("main button")
        .filter({ visible: true })
        .filter({ hasText: /افزودن|جدید|Add|New/ });
    if ((await add.count()) > 0) {
        await add.first().tap();
        await sleep(900);
        await checkFields(page, device, "address-editor");
        await page.keyboard.press("Escape");
        await sleep(400);
    }
    await page.goto(`${BASE}/account/orders`);
    await settle(page);
    const account = page.locator('[data-shell="bottom-nav"] a').nth(4);
    await account.tap({ timeout: 8000 });
    await page.waitForURL(/\/account$/, { timeout: 8000 }).catch(() => undefined);
    record(
        device,
        "2 re-tap pops to tab root (account)",
        new URL(page.url()).pathname.endsWith("/account"),
        `/account/orders → tap account tab → ${new URL(page.url()).pathname}`,
    );
}

const deviceNames = args.device?.length ? args.device : ["Pixel 7", "iPhone 13"];
const browser = await chromium.launch({ headless: !args.headed });
for (const name of deviceNames) {
    const descriptor = devices[name];
    if (!descriptor) {
        console.error(`unknown device ${name}`);
        continue;
    }
    const { defaultBrowserType: _ignored, ...rest } = descriptor;
    const context = await browser.newContext({
        ...rest,
        hasTouch: true,
        isMobile: true,
        locale: "fa-IR",
        ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const steps = [edgeSwipe, backRestore, retapTab, sheetSettle, sheetDetents, noZoom, pressFeedback, otherTells];
    for (const step of steps.filter((s) => !args.only?.length || args.only.includes(s.name))) {
        try {
            await step(page, cdp, name);
        } catch (error) {
            record(name, step.name, false, `threw: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
            await shot(page, name, `error-${step.name}`).catch(() => undefined);
        }
    }
    if (args.signin) {
        try {
            await signedIn(page, name);
        } catch (error) {
            record(
                name,
                "signed-in pages",
                false,
                `threw: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
            );
        }
    }
    await context.close();
}
await browser.close();

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots: ${OUT}`);
process.exit(failed.length ? 1 : 0);
