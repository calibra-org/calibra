import { expect, type Page, test } from "@playwright/test";

import { isPhone, openReady } from "./ready";

/**
 * The hero's ACCEPTANCE probes (PLAN §4 P2): the 1440×900 geometry (frame top, frame size, the admin
 * shell's true measures, the KPI figures, the order sheet, nothing spilling out of the frame), each
 * breakpoint's fixed treatment (§3.2: the crop from 768 up, the restyled phone frame under it, no
 * sideways scroll anywhere), and the no-JS render. `?hero=final` needs a build with
 * `NEXT_PUBLIC_HERO_TEST_HOOK=1` (or a dev server).
 */

/** Rounded bounding box of the first match. */
async function box(page: Page, selector: string) {
    const rect = await page.locator(selector).first().boundingBox();
    if (rect === null) throw new Error(`${selector} has no box`);
    return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
}

/** Opens `/?hero=final` and waits for the hook to put the hero into its held final state. */
async function openFinal(page: Page) {
    await openReady(page, "/?hero=final");
    await expect(page.locator("[data-hero]")).toHaveAttribute("data-step", "end");
}

/**
 * Elements inside the app that paint past it, or past a box that clips them. Every element is checked
 * against each clipping ancestor (overflow other than visible) on its way up, then against the app:
 * a card or the dashboard clipping a spill would hide the bug, not excuse it. Only the intentional
 * windows are exempt: the orders window (the rows waiting above it or pushed below it) and the
 * `truncate` leaves (their own probe is `truncated`). The dashboard's bottom edge is the fold under
 * the dissolve, so below it only the sides count. Hidden and empty boxes are skipped.
 */
async function spills(page: Page): Promise<string[]> {
    return page.evaluate(() => {
        const app = document.querySelector<HTMLElement>(".mk-hero-app")!;
        const name = (el: Element) => `${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""}`;
        const within = (outer: DOMRect, inner: DOMRect, vertical: boolean) =>
            inner.left >= outer.left - 0.5 &&
            inner.right <= outer.right + 0.5 &&
            (!vertical || (inner.top >= outer.top - 0.5 && inner.bottom <= outer.bottom + 0.5));
        const out: string[] = [];
        for (const el of app.querySelectorAll<HTMLElement | SVGElement>("*")) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            let vertical = true;
            let settled = false;
            for (let parent = el.parentElement; parent !== null && parent !== app; parent = parent.parentElement) {
                if (getComputedStyle(parent).overflow === "visible") continue;
                if (parent.matches(".hx-orders-window, .truncate")) {
                    settled = true;
                    break;
                }
                if (parent.classList.contains("hx-dashboard")) vertical = false;
                if (!within(parent.getBoundingClientRect(), rect, vertical)) {
                    out.push(`${name(el)} ⊄ ${name(parent)}`);
                    settled = true;
                    break;
                }
            }
            if (!settled && !within(app.getBoundingClientRect(), rect, vertical)) out.push(name(el));
        }
        return out;
    });
}

/**
 * Ancestors between an element and the frame's dissolve layer that carry a mask: the overlays that
 * sit on the crop line (the toast, the order sheet) must be outside the content's side fade.
 */
async function maskedAncestors(page: Page, selector: string): Promise<string[]> {
    return page
        .locator(selector)
        .first()
        .evaluate((el) => {
            const out: string[] = [];
            for (let node: Element | null = el; node !== null && !node.matches(".mk-hero-dissolve"); node = node.parentElement) {
                if (getComputedStyle(node).maskImage !== "none") out.push(node.getAttribute("class") ?? node.tagName);
            }
            return out;
        });
}

/** The page gutter at a width (tokens.css: 48, 28 under 1024, 16 under 768). */
function gutterAt(width: number) {
    if (width < 768) return 16;
    return width < 1024 ? 28 : 48;
}

/** Single-line labels (`truncate`) inside the frame that are cut short. */
async function truncated(page: Page): Promise<string[]> {
    return page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>(".mk-hero-app .truncate")]
            .filter((el) => el.offsetParent !== null && el.scrollWidth > el.clientWidth + 1)
            .map((el) => el.textContent ?? ""),
    );
}

/**
 * Visible order rows whose cells overlap each other or paint past the row (the stacked phone row
 * puts the number, the time and the status pill on one line), as `"<number>: <a> × <b>"` labels.
 */
async function orderRowCollisions(page: Page): Promise<string[]> {
    return page.evaluate(() => {
        const out: string[] = [];
        for (const row of document.querySelectorAll<HTMLElement>(".mk-hero-app .hx-order")) {
            const bounds = row.getBoundingClientRect();
            if (bounds.width === 0 || bounds.height === 0) continue;
            const cells = [...row.querySelectorAll<HTMLElement>(":scope > *, :scope > .hx-order-customer > *")]
                .filter((el) => getComputedStyle(el).display !== "contents" && el.offsetParent !== null)
                .map((el) => ({
                    name: el.className.split(" ").find((c) => c.startsWith("hx-")) ?? el.tagName,
                    rect: el.getBoundingClientRect(),
                }))
                .filter(({ rect }) => rect.width > 0 && rect.height > 0);
            const label = row.querySelector(".hx-order-number")?.textContent ?? "?";
            for (const [i, a] of cells.entries()) {
                if (a.rect.left < bounds.left - 0.5 || a.rect.right > bounds.right + 0.5) out.push(`${label}: ${a.name} × row`);
                for (const b of cells.slice(i + 1)) {
                    const overlapX = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
                    const overlapY = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
                    if (overlapX > 0.5 && overlapY > 0.5) out.push(`${label}: ${a.name} × ${b.name}`);
                }
            }
        }
        return out;
    });
}

/** Whether the page scrolls sideways (the cropped frame must never widen it). */
const scrollsSideways = (page: Page) =>
    page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test.describe("hero", () => {
    test("1440×900 geometry: frame placement, the admin's true sizes, nothing spills", async ({ page }) => {
        test.skip(page.viewportSize()?.width !== 1440, "the geometry probe is a 1440×900 check");
        await openFinal(page);

        const frame = await box(page, ".mk-hero-frame");
        expect(frame.y).toBeLessThanOrEqual(600);
        /** About 120% of the 1344 column, capped 16px from each viewport edge: 1408 at 1440. */
        expect(frame.width).toBe(1408);
        expect(frame.height).toBe(820);
        expect(Math.round(frame.x + frame.width / 2)).toBe(720);

        const app = ".mk-hero-app";
        expect((await box(page, `${app} > :first-child`)).width).toBe(240);
        expect((await box(page, `${app} > :nth-child(2) > :first-child`)).height).toBe(52);
        expect((await box(page, ".hx-sheet")).width).toBe(380);

        const kpis = await page
            .locator(".mk-hero-app .hx-kpis .text-kpi")
            .evaluateAll((els) =>
                els.map((el) => ({ size: getComputedStyle(el).fontSize, numeric: getComputedStyle(el).fontVariantNumeric })),
            );
        expect(kpis).toHaveLength(4);
        for (const kpi of kpis) {
            expect(kpi.size).toBe("22px");
            expect(kpi.numeric).toContain("tabular-nums");
        }

        expect(await spills(page)).toEqual([]);
        expect(await truncated(page)).toEqual([]);
    });

    test("the crop band (1024–1296) keeps the fixed frame and puts the sheet on the crop line", async ({ page }) => {
        test.skip(page.viewportSize()?.width !== 1440, "the desktop project probes the crop band");
        for (const width of [1024, 1199, 1280, 1295, 1296, 1380]) {
            await test.step(`${width}px`, async () => {
                await page.setViewportSize({ width, height: 900 });
                await openFinal(page);
                const frame = await box(page, ".mk-hero-frame");
                /** 1200px under 1296; above it about 120% of the column, never closer than 16px to the viewport's edges. */
                expect([frame.width, frame.height]).toEqual([width < 1296 ? 1200 : Math.min(1344 * 1.2, width - 32), 820]);
                expect(await scrollsSideways(page)).toBe(false);
                const sheet = await box(page, ".hx-sheet");
                expect(sheet.width).toBe(380);
                expect(await maskedAncestors(page, ".hx-sheet")).toEqual([]);
                if (width <= 1280) {
                    /** Cropped: like the admin's Sheet, it meets the visible window's edge (the gutter line). */
                    expect(Math.abs(sheet.x - 48)).toBeLessThanOrEqual(1);
                } else if (width < 1296) {
                    /** A crop under the bezel: the sheet sits at the app's edge, inside the gutter line. */
                    expect(sheet.x).toBeGreaterThanOrEqual(47);
                } else {
                    /** From 1296 the frame is centred on the viewport, at least 16px in, and the sheet sits at its inline end. */
                    expect(frame.x).toBeGreaterThanOrEqual(16);
                    expect(Math.abs(frame.x + frame.width / 2 - width / 2)).toBeLessThanOrEqual(1);
                    expect(sheet.x).toBeGreaterThanOrEqual(frame.x);
                }
                expect(await truncated(page)).toEqual([]);
            });
        }
    });

    test("S1's toast lands inside the visible window across the crop", async ({ page }) => {
        test.skip(page.viewportSize()?.width !== 1440, "the desktop project probes the crop band");
        for (const width of [768, 1024, 1199, 1280]) {
            await test.step(`${width}px`, async () => {
                await page.setViewportSize({ width, height: 900 });
                await openReady(page);
                /** Holds S1 (the toast in, S3b's exit not yet), whatever the run's motion setting would show. */
                await page.locator("[data-hero]").evaluate((el) => {
                    (el as HTMLElement).style.setProperty("--s1", "1");
                    (el as HTMLElement).style.setProperty("--s3b", "0");
                });
                await expect(page.locator(".hx-toast")).toHaveCSS("opacity", "1");
                await expect(page.locator(".hx-toast")).toHaveCSS("translate", /^0px( 0px)?$|^none$/);
                const toast = await box(page, ".hx-toast");
                const gutter = gutterAt(width);
                expect(toast.x).toBeGreaterThanOrEqual(gutter + 16 - 1);
                expect(toast.x + toast.width).toBeLessThanOrEqual(width - gutter);
                expect(await maskedAncestors(page, ".hx-toast")).toEqual([]);
            });
        }
    });

    test("each review width keeps its fixed frame and never scrolls sideways", async ({ page }) => {
        await openFinal(page);
        const frame = await box(page, ".mk-hero-frame");
        const width = page.viewportSize()!.width;
        if (isPhone(page)) {
            expect(frame.width).toBe(width - 32);
            expect(frame.height).toBe(520);
            await expect(page.locator(".mk-hero-app > :first-child")).toBeHidden();
            await expect(page.locator(".hx-sheet")).toBeHidden();
            await expect(page.locator(".hx-orders-head")).toBeHidden();
            /** KPIs two by two. */
            const tops = await page
                .locator(".mk-hero-app .hx-kpis .text-kpi")
                .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
            expect(new Set(tops).size).toBe(2);
            expect(await spills(page)).toEqual([]);
            expect(await orderRowCollisions(page)).toEqual([]);
        } else {
            expect([frame.width, frame.height]).toEqual([width < 1296 ? 1200 : Math.min(1344 * 1.2, width - 32), 820]);
        }
        expect(await truncated(page)).toEqual([]);
        expect(await scrollsSideways(page)).toBe(false);
    });

    test("the stacked order rows fit a 320px phone", async ({ page }) => {
        test.skip(!isPhone(page), "the phone project probes the narrowest phone");
        await page.setViewportSize({ width: 320, height: 568 });
        await openFinal(page);
        const frame = await box(page, ".mk-hero-frame");
        expect(frame.width).toBe(288);
        expect(await spills(page)).toEqual([]);
        expect(await truncated(page)).toEqual([]);
        expect(await orderRowCollisions(page)).toEqual([]);
        expect(await scrollsSideways(page)).toBe(false);
    });

    test("under 1024 the story holds at S3: the sheet never opens", async ({ page }) => {
        test.skip((page.viewportSize()?.width ?? 0) >= 1024, "the full script runs from 1024 up");
        await openFinal(page);
        const opacity = await page.locator(".hx-scrim").evaluate((el) => getComputedStyle(el).opacity);
        expect(Number(opacity)).toBe(0);
        const kpi = page.locator(".mk-hero-app .hx-kpis .text-kpi").first().locator("[data-v='after']");
        await expect(kpi).toHaveCSS("opacity", "1");
    });

    test("renders the calm dashboard without JavaScript, at the same place, with a working CTA", async ({
        browser,
        page,
    }, testInfo) => {
        await openReady(page);
        const withJs = await box(page, ".mk-hero-frame");

        /** A hand-made context inherits nothing from the project, so its reduced-motion setting is passed on. */
        const reducedMotion = testInfo.project.use.reducedMotion ?? "no-preference";
        const context = await browser.newContext({
            javaScriptEnabled: false,
            viewport: page.viewportSize() ?? undefined,
            locale: "fa-IR",
            reducedMotion,
        });
        const noJs = await context.newPage();
        await noJs.goto("/", { waitUntil: "load" });
        await noJs.waitForFunction(() => document.fonts.status === "loaded");
        await expect(noJs.locator("[data-hero]")).not.toHaveAttribute("data-step", /.+/);
        expect(await box(noJs, ".mk-hero-frame")).toEqual(withJs);
        /** The before figures show and the after ones wait; under reduced motion it is the final state. */
        const reduced = await noJs.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
        expect(reduced).toBe(reducedMotion === "reduce");
        const before = noJs.locator(".mk-hero-app .hx-kpis .text-kpi").first().locator("[data-v='before']");
        await expect(before).toHaveCSS("opacity", reduced ? "0" : "1");
        const cta = noJs.locator("main a[data-ref='hero']");
        await expect(cta).toBeVisible();
        /** Without the dialog island the CTA is a plain jump to the inline form. */
        await expect(cta).toHaveAttribute("href", "/#start");
        await expect(noJs.locator("#start form")).toHaveCount(1);
        await context.close();
    });

    test("the hero settles without layout shift", async ({ page }) => {
        await page.addInitScript(() => {
            (window as unknown as { __cls: number }).__cls = 0;
            new PerformanceObserver((list) => {
                for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
                    if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value;
                }
            }).observe({ type: "layout-shift", buffered: true });
        });
        await openReady(page);
        await page.waitForTimeout(500);
        const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
        expect(cls).toBeLessThanOrEqual(0.02);
    });
});
