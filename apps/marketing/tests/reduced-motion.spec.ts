import { expect, type Page, test } from "@playwright/test";

import { capture } from "./audit";
import { openReady, revealDeferred } from "./ready";

/**
 * The reduced-motion audit (PLAN §4 P10.4) against the §3.5 motion table, one test and one capture
 * per effect, in the two reduced-motion projects (390 and 1440). Each asserts the table's
 * "Reduced motion / Save-Data" column: at rest, final state, off, or instant; the capture is the
 * evidence a person checks against the table (`docs/a11y-checklist.md`).
 */

/** Animations still running on the page (or under one element), with a non-zero duration. */
async function running(page: Page, selector?: string): Promise<string[]> {
    return page.evaluate((scope) => {
        const root = scope ? document.querySelector(scope) : null;
        const all = root ? root.getAnimations({ subtree: true }) : document.getAnimations();
        return all
            .filter((a) => a.playState === "running")
            .filter((a) => Number(a.effect?.getComputedTiming().duration ?? 0) > 0)
            .map((a) => {
                const target = (a.effect as KeyframeEffect | null)?.target as Element | null;
                const name =
                    "animationName" in a
                        ? String(a.animationName)
                        : "transitionProperty" in a
                          ? String(a.transitionProperty)
                          : "waapi";
                return `${target?.className ?? "?"}: ${name}`;
            });
    }, selector);
}

/** Centres an element in the viewport (twice: the first jump renders the deferred bands above it). */
async function centre(page: Page, selector: string) {
    const el = page.locator(selector).first();
    await el.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForTimeout(300);
    await el.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForTimeout(300);
}

test.describe("reduced-motion audit", () => {
    test.skip(({ reducedMotion }) => reducedMotion !== "reduce", "the reduced-motion projects only");

    test("H1, sub and actions: at rest from the first frame", async ({ page }, testInfo) => {
        await openReady(page);
        for (const selector of ["#hero-title", ".mk-hero-sub", ".mk-hero-actions"]) {
            await expect(page.locator(selector)).toHaveCSS("opacity", "1");
        }
        expect(await running(page, "section[aria-labelledby='hero-title']")).toEqual([]);
        await capture(page, testInfo, "rm-01-hero-copy");
    });

    test("hero frame E1–E4: visible, shine parked", async ({ page }, testInfo) => {
        await openReady(page);
        await expect(page.locator(".mk-hero-frame")).toHaveCSS("opacity", "1");
        await expect(page.locator(".mk-hero-shine")).toHaveCSS("animation-name", "none");
        expect(await running(page, ".mk-hero-stage")).toEqual([]);
        await capture(page.locator(".mk-hero-stage"), testInfo, "rm-02-hero-frame");
    });

    test("hero S1–S6: final state, control hidden, no director", async ({ page }, testInfo) => {
        const chunks: string[] = [];
        page.on("request", (r) => chunks.push(r.url()));
        await openReady(page);
        await page.waitForTimeout(2_000);
        await expect(page.locator("[data-hero]")).not.toHaveAttribute("data-step", /.+/);
        await expect(page.locator("[data-hero-control]")).toHaveCSS("visibility", "hidden");
        const kpi = page.locator(".mk-hero-app .text-kpi").first().locator("[data-v='after']");
        await expect(kpi).toHaveCSS("opacity", "1");
        expect(chunks.filter((url) => /director/i.test(url))).toEqual([]);
        await capture(page.locator(".mk-hero-stage"), testInfo, "rm-03-hero-story");
    });

    test("hero scroll shine: off", async ({ page }, testInfo) => {
        await openReady(page);
        await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }));
        await page.waitForTimeout(300);
        await expect(page.locator(".mk-hero-shine")).toHaveCSS("animation-name", "none");
        await capture(page, testInfo, "rm-04-hero-scrolled");
    });

    for (const band of [
        { name: "rm-05-dm", selector: "section[aria-labelledby='dm-title'] [data-script]" },
        { name: "rm-06-ch-sell", selector: "#payment-shipping [data-script]" },
        { name: "rm-07-ch-ship", selector: "section[aria-labelledby='ch-ship-title'] [data-script]" },
        { name: "rm-08-craft", selector: "section[aria-labelledby='craft-title']" },
        { name: "rm-09-continuity", selector: "section[aria-labelledby='continuity-title']" },
    ]) {
        test(`in-view scripts: ${band.name.slice(6)} shows its final state with no script`, async ({ page }, testInfo) => {
            await openReady(page);
            await revealDeferred(page);
            await centre(page, band.selector);
            await expect(page.locator(`${band.selector}[data-seen], ${band.selector} [data-seen]`)).toHaveCount(0);
            expect(await running(page, band.selector)).toEqual([]);
            await capture(page, testInfo, band.name);
        });
    }

    test("Composer reorder: the final order, no FLIP", async ({ page }, testInfo) => {
        await openReady(page);
        await revealDeferred(page);
        await centre(page, "#features [data-script]");
        const composer = page.locator("#features");
        const best = Number(await composer.locator(".cmp-best").evaluate((el) => getComputedStyle(el).order));
        const deals = Number(await composer.locator(".cmp-deals").evaluate((el) => getComputedStyle(el).order));
        expect(best).toBeLessThan(deals);
        expect(await running(page, "#features")).toEqual([]);
        await capture(page, testInfo, "rm-10-composer");
    });

    test("map fill: filled, tooltip shown", async ({ page }, testInfo) => {
        await openReady(page);
        await revealDeferred(page);
        const map = "section[aria-labelledby='ch-know-title']";
        await centre(page, `${map} [data-script]`);
        await expect(page.locator(`${map} .map-canvas path`)).toHaveCount(31);
        /** Under 768 the tooltip drops out of the card by design (`map.css`); from 768 up it is held open. */
        if ((page.viewportSize()?.width ?? 0) >= 768) await expect(page.locator(`${map} .map-tip`)).toBeVisible();
        await expect(page.locator(`${map} .map-tip`)).toHaveCSS("opacity", "1");
        await page.waitForTimeout(200);
        expect(await running(page, map)).toEqual([]);
        await capture(page, testInfo, "rm-11-map");
    });

    test("dialog, menu and FAQ: instant or fade only", async ({ page }, testInfo) => {
        await openReady(page);
        await page.locator("header a[data-ref=header]").click();
        await expect(page.locator(".mk-lead-dialog")).toHaveJSProperty("open", true);
        const moving = await page.evaluate(
            () =>
                document
                    .querySelector(".mk-lead-dialog")!
                    .getAnimations({ subtree: true })
                    .filter((a) => a instanceof CSSTransition && /transform|translate|scale/.test(a.transitionProperty)).length,
        );
        expect(moving, "the dialog never slides under reduced motion").toBe(0);
        await capture(page, testInfo, "rm-12-dialog");
        await page.keyboard.press("Escape");

        const faq = page.locator("section[aria-labelledby='faq-title'] details").first();
        await revealDeferred(page);
        await centre(page, "section[aria-labelledby='faq-title']");
        await faq.locator("summary").click();
        await expect(faq).toHaveJSProperty("open", true);
        expect(await running(page, "section[aria-labelledby='faq-title']")).toEqual([]);
        await capture(page, testInfo, "rm-13-faq-open");
    });

    test("nothing keeps moving once the page has been walked", async ({ page }) => {
        await openReady(page);
        await revealDeferred(page);
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        for (let y = 0; y < height; y += 700) {
            await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
            await page.waitForTimeout(150);
        }
        await page.waitForTimeout(600);
        expect(await running(page)).toEqual([]);
    });
});
