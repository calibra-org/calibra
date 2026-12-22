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
        "/brand",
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

test.describe("accessibility (structure)", () => {
    test("one h1 per page, and the hero's story is read once", async ({ page }) => {
        for (const path of ["/", "/start", "/contact", "/privacy", "/terms", "/no-such-page"]) {
            await page.goto(path, { waitUntil: "load" });
            await expect(page.locator("h1"), path).toHaveCount(1);
        }
        await openReady(page);
        /** The sidebar is a real, clickable nav; the page views and the story's overlays are hidden from AT. */
        await expect(page.locator(".mk-hero-frame .hx-main")).toHaveAttribute("aria-hidden", "true");
        const summaries = await page
            .locator("section[aria-labelledby='hero-title'] .sr-only")
            .evaluateAll((els) => els.filter((el) => !el.closest("[aria-hidden='true']")).length);
        expect(summaries, "one screen-reader summary of the hero story, outside the hidden frame").toBe(1);
    });

    test("every Tab stop on the home page shows a visible focus ring", async ({ page }) => {
        test.setTimeout(90_000);
        await openReady(page);
        /** The ring's end state is what counts: a transition would make either read land on its start value. */
        await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important}" });
        const seen = new Set<string>();
        const bare: string[] = [];
        for (let i = 0; i < 120; i++) {
            await page.keyboard.press("Tab");
            const stop = await page.evaluate(() => {
                const el = document.activeElement as HTMLElement | null;
                if (!el || el === document.body) return null;
                /** The alpha of a computed colour (`rgb()`, `rgba()`, `oklch(… / a)`, `color(… / a)`, `transparent`). */
                const alpha = (colour: string) => {
                    if (colour === "transparent") return 0;
                    const slash = /\/\s*([\d.]+)(%?)\s*\)/.exec(colour);
                    if (slash) return Number(slash[1]) / (slash[2] ? 100 : 1);
                    const rgba = /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(colour);
                    return rgba ? Number(rgba[1]) : 1;
                };
                /** Whether a computed `box-shadow` list paints anything: a layer with colour and a blur or a spread. */
                const paints = (shadow: string) =>
                    shadow !== "none" &&
                    shadow.split(/,(?![^(]*\))/).some((layer) => {
                        const colour =
                            /(?:rgba?|oklch|oklab|lab|lch|color|hsla?)\([^)]*\)|transparent/.exec(layer)?.[0] ?? "rgb(0 0 0)";
                        const lengths =
                            layer
                                .replace(colour, "")
                                .match(/-?[\d.]+px/g)
                                ?.map(parseFloat) ?? [];
                        const [, , blur = 0, spread = 0] = lengths;
                        return alpha(colour) > 0 && (blur > 0 || spread > 0);
                    });
                const read = () => {
                    const style = getComputedStyle(el);
                    return {
                        outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
                        outlineVisible:
                            style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2 && alpha(style.outlineColor) > 0,
                        shadow: style.boxShadow,
                    };
                };
                const focused = read();
                /** The same element at rest, then focused again so the walk carries on from it. */
                el.blur();
                const rest = read();
                el.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
                const outlineRing = focused.outlineVisible && focused.outline !== rest.outline;
                const haloRing = focused.shadow !== rest.shadow && paints(focused.shadow);
                const path = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}[${(el.textContent ?? el.getAttribute("aria-label") ?? "").trim().slice(0, 24)}]`;
                return {
                    path,
                    ring: outlineRing || haloRing,
                    refocused: document.activeElement === el && el.matches(":focus-visible"),
                    key: `${path}@${Math.round(el.getBoundingClientRect().top + window.scrollY)}`,
                };
            });
            if (stop === null || seen.has(stop.key)) break;
            expect(stop.refocused, `${stop.path} takes focus back, still :focus-visible`).toBe(true);
            seen.add(stop.key);
            if (!stop.ring) bare.push(stop.path);
        }
        expect(seen.size, "the walk reached the footer").toBeGreaterThan(10);
        expect(bare, "Tab stops whose focus shows no new 2px outline or painted halo").toEqual([]);
    });
});
