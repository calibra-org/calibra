import { expect, type Page, test, type TestInfo } from "@playwright/test";

import { isPhone, openReady, revealDeferred } from "./ready";

/**
 * Visual baselines (`@visual`, PLAN §4 P10.2), one per section in its final state plus the chrome and
 * the overlays, at every project; the hero's timeline frames are in `motion.spec.ts`. The committed
 * baselines come from CI's Linux image (`marketing-visual` workflow); a laptop compares against its own
 * git-ignored set (see `playwright.config.ts`). Max diff ratio 0.1% (the config's `toHaveScreenshot`).
 *
 * Final states without timing: the sections are opened under `prefers-reduced-motion: reduce`, which
 * renders every in-view script's held state at once (the same CSS the played script ends on), so a
 * baseline never depends on how fast the runner scrolled. The hero is pinned through `?hero=final`
 * in the motion projects (control reads «پخش دوباره») and as served in the reduced ones (control
 * hidden). The deferred bands are rendered and the fixed header hidden, so a section's capture is the
 * section alone, full width, with `FRAME_MARGIN` above and below.
 */

const SECTIONS = [
    { name: "rails", selector: "section[aria-labelledby='rails-title']" },
    { name: "manifesto", selector: "section[aria-labelledby='manifesto-title']" },
    { name: "dm", selector: "section[aria-labelledby='dm-title']" },
    { name: "ch-build", selector: "section[aria-labelledby='ch-build-title']" },
    { name: "ch-sell", selector: "section[aria-labelledby='ch-sell-title']" },
    { name: "ch-ship", selector: "section[aria-labelledby='ch-ship-title']" },
    { name: "ch-know", selector: "section[aria-labelledby='ch-know-title']" },
    { name: "craft", selector: "section[aria-labelledby='craft-title']" },
    { name: "continuity", selector: "section[aria-labelledby='continuity-title']" },
    { name: "faq", selector: "section[aria-labelledby='faq-title']" },
    { name: "final", selector: "section[aria-labelledby='final-title']" },
] as const;

/**
 * The margin a section's capture keeps above and below its box. Glyphs and controls may sit on the
 * box edge (the display heading's ascenders rise past its line box; the rails' last logo row and the
 * final form card end on the bottom edge), so a capture cut at the box would slice them and miss a
 * regression in them.
 */
const FRAME_MARGIN = 32;

/** Whether the run is a reduced-motion project. */
const isReduced = (testInfo: TestInfo) => testInfo.project.use.reducedMotion === "reduce";

/** Opens `/` with every script on its final state, every band rendered and the header out of the way. */
async function openSettled(page: Page) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openReady(page);
    await revealDeferred(page);
    await page.addStyleTag({ content: "body > header{visibility:hidden}" });
}

test.describe("chrome @visual", () => {
    test("header", async ({ page }) => {
        await openReady(page);
        await expect(page.locator("body > header")).toHaveScreenshot("header.png");
    });

    test("footer", async ({ page }) => {
        await openReady(page);
        const footer = page.locator("body > footer");
        await footer.scrollIntoViewIfNeeded();
        await expect(footer).toHaveScreenshot("footer.png");
    });
});

test.describe("hero @visual", () => {
    test("final state", async ({ page }, testInfo) => {
        if (isReduced(testInfo)) {
            await openReady(page);
        } else {
            await openReady(page, "/?hero=final");
            await expect(page.locator("[data-hero]")).toHaveAttribute("data-step", "end");
        }
        await page.mouse.move(4, 4);
        await expect(page.locator("section[aria-labelledby='hero-title']")).toHaveScreenshot("hero-final.png");
    });
});

test.describe("sections @visual", () => {
    for (const section of SECTIONS) {
        test(section.name, async ({ page }, testInfo) => {
            test.skip(isReduced(testInfo), "the motion projects already pin the reduced-motion final state");
            await openSettled(page);
            const band = page.locator(section.selector);
            await band.scrollIntoViewIfNeeded();
            const clip = await band.evaluate((el, margin) => {
                const box = el.getBoundingClientRect();
                const top = Math.max(0, Math.floor(box.top + window.scrollY - margin));
                const bottom = Math.ceil(box.bottom + window.scrollY + margin);
                return { x: 0, y: top, width: document.documentElement.clientWidth, height: bottom - top };
            }, FRAME_MARGIN);
            await expect(page).toHaveScreenshot(`section-${section.name}.png`, { fullPage: true, clip, timeout: 15_000 });
        });
    }
});

test.describe("overlays @visual", () => {
    test("lead dialog", async ({ page }) => {
        await openReady(page);
        await page.locator("header a[data-ref=header]").click();
        await expect(page.locator(".mk-lead-dialog")).toHaveJSProperty("open", true);
        await page.waitForTimeout(400);
        await expect(page).toHaveScreenshot("overlay-lead-dialog.png");
    });

    test("phone menu", async ({ page }) => {
        test.skip(!isPhone(page), "the sheet exists under 768 only");
        await openReady(page);
        await page.locator("button[popovertarget]").click();
        await expect(page.locator("#mk-menu")).toBeVisible();
        await page.waitForTimeout(400);
        await expect(page).toHaveScreenshot("overlay-phone-menu.png");
    });
});

test.describe("pages @visual", () => {
    for (const [name, path] of [
        ["start-ok", "/start?s=ok&m=0912****567"],
        ["start-down", "/start?s=down"],
        ["not-found", "/no-such-page"],
    ] as const) {
        test(name, async ({ page }, testInfo) => {
            test.skip(isReduced(testInfo), "static pages: the motion projects cover them");
            await openReady(page, path);
            await expect(page).toHaveScreenshot(`page-${name}.png`);
        });
    }
});
