import { expect, type Page, test } from "@playwright/test";

import { capture } from "./audit";
import { HIDE_HEADER, heroStageClip, isPhone, openReady, revealDeferred } from "./ready";

/**
 * The RTL review checklist (PLAN §4 P10.6), the parts a machine can decide, in the three motion
 * projects. Each check that has a picture also captures it (`audit.ts`, `$MK_AUDIT_DIR`) for the
 * person who signs `docs/a11y-checklist.md`: arrows and toasts read right to left, the shot masks
 * fade on the left, the lit corners and the parked hero shine sit top right, floating cards hang off
 * the left, anchor jumps clear the header, no hover state on a touch phone, chart time runs left to
 * right, digits are Persian and Latin runs are isolated, and there is no carousel.
 */

const SHOTS = ".mk-shot-stage:not([data-variant='card'])";

/** Opens `/` with the bands rendered and every script on its held state (no timing in a check). */
async function openSettled(page: Page) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openReady(page);
    await revealDeferred(page);
}

/** Visible text outside isolated runs (`bdi`, `lang="en"`, `dir="ltr"`) that matches `pattern`. */
async function strayText(page: Page, pattern: RegExp): Promise<string[]> {
    return page.evaluate((source) => {
        const re = new RegExp(source);
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const found: string[] = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const parent = node.parentElement;
            if (!parent || !re.test(node.textContent ?? "")) continue;
            if (parent.closest("script, style, noscript, template, bdi, [lang='en'], [dir='ltr'], [hidden]")) continue;
            if (parent.closest("[aria-hidden='true']") && !parent.closest("[data-admin-mock], .mk-shot-stage")) continue;
            const style = getComputedStyle(parent);
            if (style.display === "none" || style.visibility === "hidden") continue;
            found.push(
                `${parent.tagName.toLowerCase()}.${String(parent.className).slice(0, 40)}: ${node.textContent?.trim().slice(0, 40)}`,
            );
        }
        return found;
    }, pattern.source);
}

test.describe("RTL checklist", () => {
    test.skip(({ reducedMotion }) => reducedMotion === "reduce", "the motion projects only (reduced motion has the same layout)");

    test("the document is rtl and every directional icon is mirrored", async ({ page }, testInfo) => {
        await openSettled(page);
        await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
        const icons = await page.locator("[data-rtl-flip]").evaluateAll((els) =>
            els.map((el) => ({
                cls: el.getAttribute("class"),
                transform: getComputedStyle(el).transform,
                scale: getComputedStyle(el).scale,
            })),
        );
        expect(icons.length).toBeGreaterThan(0);
        for (const icon of icons) {
            const mirrored = icon.transform.startsWith("matrix(-1") || icon.scale.startsWith("-1");
            expect(mirrored, `${icon.cls} is mirrored (${icon.transform} / ${icon.scale})`).toBe(true);
        }
        const physical = await page
            .locator("svg.lucide-arrow-left, svg.lucide-arrow-right, svg.lucide-chevron-left, svg.lucide-chevron-right")
            .evaluateAll(
                (els) => els.filter((el) => !el.hasAttribute("data-rtl-flip") && !el.closest("[data-admin-mock]")).length,
            );
        expect(physical, "a sideways arrow outside the product mocks goes through ArrowEnd/ChevronEnd").toBe(0);
        await capture(page.locator(".mk-hero-actions"), testInfo, "rtl-01-hero-actions-arrow");
    });

    test("the hero's toast and order sheet enter from the left (the inline end)", async ({ page }, testInfo) => {
        await openReady(page, "/?hero=final");
        await expect(page.locator("[data-hero]")).toHaveAttribute("data-step", "end");
        const dir = await page.locator("[data-hero]").evaluate((el) => getComputedStyle(el).getPropertyValue("--mk-dir").trim());
        expect(dir).toBe("-1");
        /**
         * The entrance (E1–E4) and the last beat's transitions finish before anything is measured or
         * captured (the scroll shine runs on a view timeline and never "finishes").
         */
        await expect(page.locator(".mk-hero-frame")).toHaveCSS("opacity", "1");
        await expect(page.locator(".mk-hero-app")).toHaveCSS("opacity", "1", { timeout: 5_000 });
        await page.waitForFunction(() =>
            document
                .querySelector(".mk-hero-stage")!
                .getAnimations({ subtree: true })
                .every(
                    (animation) =>
                        animation.playState !== "running" ||
                        !(animation.timeline instanceof DocumentTimeline) ||
                        animation.effect?.getTiming().iterations === Infinity,
                ),
        );
        if (!isPhone(page)) {
            /**
             * Where the pieces actually sit, against the part of the frame on screen (at 768–1295 the
             * frame is cropped at the inline end): the toast's resting place is in its left half (the
             * toast has left by the hold, so its box is read for position only), and, where the full
             * story runs (1024 up; under it the story holds after S3 with the sheet parked), the open
             * order sheet lies inside the frame, in its left half.
             */
            const geometry = await page.evaluate(() => {
                const frame = document.querySelector(".mk-hero-frame")!.getBoundingClientRect();
                const left = Math.max(0, frame.left);
                const right = Math.min(document.documentElement.clientWidth, frame.right);
                const sheet = document.querySelector(".hx-sheet")!.getBoundingClientRect();
                const toast = document.querySelector(".hx-toast")!.getBoundingClientRect();
                return {
                    left,
                    middle: (left + right) / 2,
                    sheet: { left: sheet.left, centre: sheet.left + sheet.width / 2 },
                    toast: toast.left + toast.width / 2,
                };
            });
            expect(geometry.toast, "the toast sits in the frame's left half").toBeLessThan(geometry.middle);
            if ((page.viewportSize()?.width ?? 0) >= 1024) {
                expect(geometry.sheet.left, "the order sheet is open inside the frame").toBeGreaterThanOrEqual(geometry.left);
                expect(geometry.sheet.centre, "the order sheet sits in the frame's left half").toBeLessThan(geometry.middle);
            }
        }
        const clip = await heroStageClip(page);
        await capture(page, testInfo, "rtl-02-hero-final", { clip, style: HIDE_HEADER });
    });

    test("shot masks fade on the left, at 1440, 1024 and 768", async ({ page }, testInfo) => {
        test.skip(isPhone(page), "under 768 a shot is one focal card with a bottom fade only");
        for (const width of [1440, 1024, 768]) {
            await page.setViewportSize({ width, height: width === 768 ? 1024 : 900 });
            await openSettled(page);
            const masks = await page.locator(`${SHOTS}[data-fade='both'] .mk-shot-mask`).evaluateAll((els) =>
                els.map((el) => ({
                    dir: getComputedStyle(el).getPropertyValue("--mk-dir").trim(),
                    mask: getComputedStyle(el).maskImage,
                })),
            );
            for (const m of masks) {
                expect(m.dir, `--mk-dir at ${width}`).toBe("-1");
                expect(m.mask, `the side fade runs toward the left at ${width}`).toMatch(/-90deg|to left|270deg/);
            }
            const stage = page.locator("#features .mk-shot-stage");
            await stage.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
            await page.waitForTimeout(300);
            await capture(page, testInfo, `rtl-03-mask-${width}`);
        }
    });

    test("lit corners and the parked hero shine sit top right", async ({ page }, testInfo) => {
        await openSettled(page);
        const edges = await page
            .locator(".mk-shot-edge")
            .evaluateAll((els) => els.map((el) => getComputedStyle(el).getPropertyValue("--edge-x").trim()));
        expect(edges.length).toBeGreaterThan(0);
        expect(new Set(edges)).toEqual(new Set(["100%"]));
        const shine = await page
            .locator(".mk-hero-shine")
            .evaluate((el) => getComputedStyle(el).getPropertyValue("--mk-dir").trim());
        expect(shine, "--mx = 50% − dir × 50% = 100% (the right edge)").toBe("-1");
        const clip = await heroStageClip(page);
        await capture(page, testInfo, "rtl-04-hero-shine", { clip, style: HIDE_HEADER });
    });

    test("floating cards hang off the left edge of their shot", async ({ page }, testInfo) => {
        test.skip((page.viewportSize()?.width ?? 0) < 1024, "the floating cards overlap the shot from 1024 up");
        await openSettled(page);
        const floats = page.locator(".mk-shot-float");
        const count = await floats.count();
        expect(count).toBeGreaterThan(0);
        for (let i = 0; i < count; i++) {
            const float = floats.nth(i);
            await float.scrollIntoViewIfNeeded();
            const [card, stage] = await float.evaluate((el) => {
                const s = el.closest(".mk-shot-stage")!.getBoundingClientRect();
                const c = el.getBoundingClientRect();
                return [
                    { left: c.left, right: c.right },
                    { left: s.left, right: s.right },
                ];
            });
            expect(card.left, "the card passes the column's left (inline-end) edge").toBeLessThan(stage.left);
            expect(card.right).toBeLessThan(stage.right);
            await capture(page, testInfo, `rtl-05-float-${i + 1}`);
        }
    });

    test("an anchor jump lands its heading clear of the header", async ({ page }, testInfo) => {
        await openSettled(page);
        if (isPhone(page)) {
            await page.locator("button[popovertarget]").click();
            await page.locator("#mk-menu a[href='/#features']").click();
        } else {
            await page.locator("header nav:visible a[href='/#features']").click();
        }
        await page.waitForTimeout(800);
        const header = await page.locator("body > header").evaluate((el) => el.getBoundingClientRect().bottom);
        const heading = await page.locator("#ch-build-title").evaluate((el) => el.getBoundingClientRect().top);
        expect(heading).toBeGreaterThanOrEqual(header);
        await capture(page, testInfo, "rtl-06-anchor-features");
    });

    test("a touch phone gets no hover state: every :hover rule sits behind (hover: hover)", async ({ page }) => {
        test.skip(!isPhone(page), "the touch project only");
        await openReady(page);
        expect(await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches)).toBe(false);
        const unguarded = await page.evaluate(() => {
            const bad: string[] = [];
            const visit = (rules: CSSRuleList, guarded: boolean) => {
                for (const rule of Array.from(rules)) {
                    if (rule instanceof CSSMediaRule) {
                        visit(rule.cssRules, guarded || /hover:\s*hover/.test(rule.conditionText));
                    } else if (rule instanceof CSSStyleRule) {
                        if (rule.selectorText.includes(":hover") && !guarded) bad.push(rule.selectorText);
                        if (rule.cssRules.length > 0) visit(rule.cssRules, guarded);
                    } else if ("cssRules" in rule) {
                        visit((rule as CSSGroupingRule).cssRules, guarded);
                    }
                }
            };
            for (const sheet of Array.from(document.styleSheets)) visit(sheet.cssRules, false);
            return bad;
        });
        expect(unguarded).toEqual([]);
    });

    test("chart time runs left to right inside the product mocks", async ({ page }) => {
        await openSettled(page);
        const lines = await page.locator("[data-admin-mock] svg polyline").evaluateAll((els) =>
            els.map((el) => {
                const points = (el.getAttribute("points") ?? "")
                    .trim()
                    .split(/\s+/)
                    .map((p) => Number(p.split(",")[0]));
                const svg = el.closest("svg")!;
                return { first: points[0], last: points[points.length - 1], transform: getComputedStyle(svg).transform };
            }),
        );
        expect(lines.length).toBeGreaterThan(0);
        for (const line of lines) {
            expect(line.last, "today is the rightmost point").toBeGreaterThan(line.first);
            expect(line.transform.startsWith("matrix(-1")).toBe(false);
        }
    });

    test("digits are Persian and Latin runs are isolated in bdi", async ({ page }) => {
        await openSettled(page);
        expect(await strayText(page, /[0-9]/), "ASCII digits outside an isolated run").toEqual([]);
        expect(await strayText(page, /[A-Za-z]/), "Latin outside bdi / lang=en / dir=ltr").toEqual([]);
    });

    test("there is no carousel", async ({ page }) => {
        await openSettled(page);
        await expect(page.locator("[aria-roledescription='carousel'], [aria-roledescription='slide']")).toHaveCount(0);
        const snapping = await page.evaluate(
            () =>
                Array.from(document.querySelectorAll<HTMLElement>("body *")).filter((el) => {
                    const style = getComputedStyle(el);
                    return (
                        /x|inline|both/.test(style.scrollSnapType) ||
                        (/(auto|scroll)/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1)
                    );
                }).length,
        );
        expect(snapping, "no sideways scroller or snap strip").toBe(0);
    });
});
