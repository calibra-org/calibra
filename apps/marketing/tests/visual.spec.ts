import { expect, test } from "@playwright/test";

import { openReady } from "./ready";

/**
 * Visual baselines (`@visual`), generated in CI's Linux image only (`marketing-visual` workflow);
 * locally run with `--grep-invert @visual`. P1 pins the chrome: the header and the footer at each
 * width. Later phases add one baseline per section and the hero timeline (PLAN §4 P10).
 */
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
