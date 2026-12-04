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
