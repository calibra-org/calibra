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
 * Elements inside the app that paint past it: each element's box is checked against the app's
 * unless a clipping ancestor (overflow other than visible) inside the app already contains it, the
 * case of the rows waiting above or pushed below the orders window. Hidden and empty boxes are skipped.
 */
async function spills(page: Page): Promise<string[]> {
    return page.evaluate(() => {
        const app = document.querySelector<HTMLElement>(".mk-hero-app")!;
        const bounds = app.getBoundingClientRect();
        const out: string[] = [];
        for (const el of app.querySelectorAll<HTMLElement | SVGElement>("*")) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            let clipped = false;
            for (let parent = el.parentElement; parent !== null && parent !== app; parent = parent.parentElement) {
                if (getComputedStyle(parent).overflow !== "visible") {
                    clipped = true;
                    break;
                }
            }
            if (clipped) continue;
            const inside =
                rect.left >= bounds.left - 0.5 &&
                rect.right <= bounds.right + 0.5 &&
                rect.top >= bounds.top - 0.5 &&
                rect.bottom <= bounds.bottom + 0.5;
            if (!inside) out.push(`${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""}`);
        }
        return out;
    });
}

/** Single-line labels (`truncate`) inside the frame that are cut short. */
async function truncated(page: Page): Promise<string[]> {
    return page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>(".mk-hero-app .truncate")]
            .filter((el) => el.offsetParent !== null && el.scrollWidth > el.clientWidth + 1)
            .map((el) => el.textContent ?? ""),
    );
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
        expect(frame.width).toBe(1200);
        expect(frame.height).toBe(720);
        expect(Math.round(frame.x + frame.width / 2)).toBe(720);

        const app = ".mk-hero-app";
        expect((await box(page, `${app} > :first-child`)).width).toBe(240);
        expect((await box(page, `${app} > :nth-child(2) > :first-child`)).height).toBe(52);
        expect((await box(page, ".hx-sheet")).width).toBe(380);

        const kpis = await page
            .locator(".mk-hero-app .text-kpi")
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

    test("each breakpoint keeps its fixed frame and never scrolls sideways", async ({ page }) => {
        for (const width of [1024, 1199, 1280]) {
            if (page.viewportSize()?.width !== 1440) break;
            await page.setViewportSize({ width, height: 900 });
            await openFinal(page);
            const frame = await box(page, ".mk-hero-frame");
            expect([frame.width, frame.height]).toEqual([1200, 720]);
            expect(await scrollsSideways(page)).toBe(false);
            /** The cropped sheet ends where the side dissolve starts, so all of it stays on screen. */
            const sheet = await box(page, ".hx-sheet");
            expect(sheet.width).toBe(380);
            expect(sheet.x).toBeGreaterThanOrEqual(48 + 280 - 1);
        }
        await page.setViewportSize({ width: 1440, height: 900 });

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
                .locator(".mk-hero-app .text-kpi")
                .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
            expect(new Set(tops).size).toBe(2);
            expect(await spills(page)).toEqual([]);
        } else {
            expect([frame.width, frame.height]).toEqual([1200, 720]);
        }
        expect(await truncated(page)).toEqual([]);
        expect(await scrollsSideways(page)).toBe(false);
    });

    test("under 1024 the story holds at S3: the sheet never opens", async ({ page }) => {
        test.skip((page.viewportSize()?.width ?? 0) >= 1024, "the full script runs from 1024 up");
        await openFinal(page);
        const opacity = await page.locator(".hx-scrim").evaluate((el) => getComputedStyle(el).opacity);
        expect(Number(opacity)).toBe(0);
        const kpi = page.locator(".mk-hero-app .text-kpi").first().locator("[data-v='after']");
        await expect(kpi).toHaveCSS("opacity", "1");
    });

    test("renders the calm dashboard without JavaScript, at the same place, with a working CTA", async ({ browser, page }) => {
        await openReady(page);
        const withJs = await box(page, ".mk-hero-frame");

        const context = await browser.newContext({
            javaScriptEnabled: false,
            viewport: page.viewportSize() ?? undefined,
            locale: "fa-IR",
        });
        const noJs = await context.newPage();
        await noJs.goto("/", { waitUntil: "load" });
        await noJs.waitForFunction(() => document.fonts.status === "loaded");
        await expect(noJs.locator("[data-hero]")).not.toHaveAttribute("data-step", /.+/);
        expect(await box(noJs, ".mk-hero-frame")).toEqual(withJs);
        /** The before figures show and the after ones wait; under reduced motion it is the final state. */
        const reduced = await noJs.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
        const before = noJs.locator(".mk-hero-app .text-kpi").first().locator("[data-v='before']");
        await expect(before).toHaveCSS("opacity", reduced ? "0" : "1");
        const cta = noJs.locator("main a[href='#start']").first();
        await expect(cta).toBeVisible();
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
