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
