import type { Page } from "@playwright/test";

/**
 * Opens a page the way every check needs it: loaded, every web font settled
 * (`document.fonts.ready`), and the display face actually in use, so geometry and pixels are
 * measured on Estedad and Vazirmatn, not on their metric-matched fallbacks.
 */
export async function openReady(page: Page, path = "/"): Promise<void> {
    await page.goto(path, { waitUntil: "load" });
    await page.evaluate(async () => {
        await document.fonts.ready;
    });
    await page.waitForFunction(() =>
        [...document.fonts].some((face) => face.family.includes("Estedad") && face.status === "loaded"),
    );
}

/** Whether the run is the 390 touch phone (header 56px, nav in the popover sheet). */
export const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

/**
 * Renders every deferred band (`.mk-deferred`, `content-visibility: auto`) so full-page captures and
 * whole-page audits see the real layout instead of the bands' reserved placeholder boxes.
 */
export async function revealDeferred(page: Page): Promise<void> {
    await page.addStyleTag({ content: ".mk-deferred{content-visibility:visible!important}" });
}

/**
 * Walks the page top to bottom a viewport at a time, so every in-view script (DM card, chapter shots,
 * craft band, the map's fetch) starts, then waits out the longest script (≤ 5 s) and returns to the
 * top. Under reduced motion nothing plays and the walk only renders the bands.
 */
export async function walkPage(page: Page): Promise<void> {
    await revealDeferred(page);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    const step = page.viewportSize()?.height ?? 800;
    for (let y = 0; y < height; y += step) {
        await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
        await page.waitForTimeout(350);
    }
    await page.waitForTimeout(5_500);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
}

/** Hides the fixed header for a capture, so it never lands over the part being pinned. */
export const HIDE_HEADER = "body > header{visibility:hidden}";

/** A screenshot clip in viewport pixels. */
export interface Clip {
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * Scrolls the hero stage to the middle of the viewport and returns the part of it that is on screen.
 * From 768 to the 1296 crop band the stage is the true 1200×720 canvas, wider than the viewport and
 * cropped at the inline end; a locator capture would grab the off-screen remainder as blank canvas.
 * The clip is the stage's box intersected with the viewport, so a capture holds only the visible frame.
 */
export async function heroStageClip(page: Page): Promise<Clip> {
    const stage = page.locator(".mk-hero-stage");
    await stage.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    return stage.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const left = Math.max(0, Math.ceil(box.left));
        const top = Math.max(0, Math.ceil(box.top));
        const right = Math.min(document.documentElement.clientWidth, Math.floor(box.right));
        const bottom = Math.min(window.innerHeight, Math.floor(box.bottom));
        return { x: left, y: top, width: right - left, height: bottom - top };
    });
}
