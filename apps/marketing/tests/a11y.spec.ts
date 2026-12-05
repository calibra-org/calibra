import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test, type TestInfo } from "@playwright/test";

import { isPhone, openReady, walkPage } from "./ready";

/**
 * The automated accessibility pass (PLAN §4 P10.3): axe-core with the WCAG 2.2 A/AA rules and its
 * best-practice set, zero violations, in every project. The home page is audited after a full walk
 * (every deferred band rendered, every in-view script held on its final state), then with the lead
 * dialog open and, on a phone, with the menu sheet open. The content and result pages are audited
 * as served. What a machine cannot judge (screen-reader reading order, 200% zoom, forced colours) is
 * the person-run half in `docs/a11y-checklist.md`.
 */

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];

/** Runs axe on the page (or one part of it) and fails with a readable list of what it found. */
async function expectNoViolations(page: Page, testInfo: TestInfo, include?: string) {
    let builder = new AxeBuilder({ page }).withTags(TAGS);
    if (include) builder = builder.include(include);
    const { violations } = await builder.analyze();
    const summary = violations.map((v) => ({
        rule: v.id,
        impact: v.impact,
        help: v.help,
        targets: v.nodes.slice(0, 6).map((n) => n.target.join(" ")),
        count: v.nodes.length,
    }));
    if (summary.length > 0) {
        await testInfo.attach("axe-violations.json", { body: JSON.stringify(summary, null, 2), contentType: "application/json" });
    }
    expect(summary, "axe violations").toEqual([]);
}

test.describe("accessibility (axe)", () => {
    test("the home page, every band rendered and settled", async ({ page }, testInfo) => {
        test.setTimeout(90_000);
        await openReady(page, "/?hero=final");
        await walkPage(page);
        await expectNoViolations(page, testInfo);
    });

    test("the lead dialog, open", async ({ page }, testInfo) => {
        await openReady(page);
        await page.locator("header a[data-ref=header]").click();
        await expect(page.locator(".mk-lead-dialog")).toHaveJSProperty("open", true);
        await expectNoViolations(page, testInfo, ".mk-lead-dialog");
    });

    test("the phone menu sheet, open", async ({ page }, testInfo) => {
        test.skip(!isPhone(page), "the sheet exists under 768 only");
        await openReady(page);
        await page.locator("button[popovertarget]").click();
        await expect(page.locator("#mk-menu")).toBeVisible();
        await expectNoViolations(page, testInfo, "#mk-menu");
    });

    for (const path of [
        "/start",
        "/start?s=ok",
        "/start?s=invalid",
        "/start?s=down",
        "/contact",
        "/privacy",
        "/terms",
        "/no-such-page",
    ]) {
        test(`${path}`, async ({ page }, testInfo) => {
            await page.goto(path, { waitUntil: "load" });
            await page.evaluate(async () => {
                await document.fonts.ready;
            });
            await expectNoViolations(page, testInfo);
        });
    }
});
