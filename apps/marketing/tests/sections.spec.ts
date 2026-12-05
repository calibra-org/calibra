import { expect, type Locator, type Page, test } from "@playwright/test";

import { isPhone, openReady } from "./ready";

/**
 * P4a probes (PLAN §4 P4 ACCEPTANCE): the integrations strip, the DM section's script and the chapter
 * shell. The DM card plays once, ≤ 4.5 s after it is in view, and ends on «سفارش #۱۰۴۸ ثبت شد»;
 * reduced motion shows that state at once; on a phone the heading comes before the shot.
 */

const DM = "section[aria-labelledby='dm-title']";

/**
 * Centres a stage in the viewport twice: the first jump renders the deferred bands above it
 * (`content-visibility: auto`), whose real heights move it; the second lands it where a reader
 * scrolling down would see it.
 */
async function centre(page: Page, locator: Locator): Promise<void> {
    await locator.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForTimeout(300);
    await locator.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
}
const DM_STAGE = `${DM} [data-script]`;

test.describe("integrations strip", () => {
    test("shows eight same-origin SVG logos with Persian alt text and reserved boxes", async ({ page, baseURL }) => {
        await openReady(page);
        const logos = page.locator("section[aria-labelledby='rails-title'] img");
        await expect(logos).toHaveCount(8);
        for (const logo of await logos.all()) {
            const alt = (await logo.getAttribute("alt")) ?? "";
            expect(alt).toMatch(/[؀-ۿ]|SMS\.ir/);
            expect(new URL((await logo.getAttribute("src"))!, baseURL).origin).toBe(new URL(baseURL!).origin);
            expect(Number(await logo.getAttribute("width"))).toBeGreaterThan(0);
            expect(Number(await logo.getAttribute("height"))).toBeGreaterThan(0);
        }
    });
});

test.describe("DM section", () => {
    test("plays once in view and ends on the order the hero received within 4.5 s", async ({ page }, info) => {
        test.skip(info.project.name.includes("reduced"), "covered by the reduced-motion test");
        await openReady(page);
        const stage = page.locator(DM_STAGE);
        await expect(stage).not.toHaveAttribute("data-seen", /./);
        await stage.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        const started = Date.now();
        await expect(stage).toHaveAttribute("data-step", "done", { timeout: 6000 });
        expect(Date.now() - started).toBeLessThan(4500);
        await expect(stage.locator(".sf-sheet")).toContainText("سفارش #۱۰۴۸ ثبت شد");
        await expect.poll(() => stage.locator(".sf-sheet").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    });

    test("shows the final state at once under reduced motion, with no script", async ({ browser }) => {
        const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        await openReady(page);
        const stage = page.locator(DM_STAGE);
        await stage.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await page.waitForTimeout(500);
        await expect(stage).not.toHaveAttribute("data-seen", /./);
        expect(await stage.locator(".sf-sheet").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
        expect(await stage.locator(".sf-product").evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
        await context.close();
    });

    test("puts the heading before the card, and the card before the rows, on narrow screens", async ({ page }) => {
        await openReady(page);
        test.skip((page.viewportSize()?.width ?? 0) >= 1024, "two columns from 1024 up");
        const top = (selector: string) => page.locator(selector).evaluate((el) => el.getBoundingClientRect().top);
        const heading = await top(`${DM} h2`);
        const card = await top(DM_STAGE);
        const rows = await top(`${DM} [data-dm-rows]`);
        expect(heading).toBeLessThan(card);
        expect(card).toBeLessThan(rows);
    });
});

test.describe("chapter shell", () => {
    test("renders the four chapters in order with their anchors", async ({ page }) => {
        await openReady(page);
        const ids = await page
            .locator("main > section[aria-labelledby^='ch-']")
            .evaluateAll((sections) => sections.map((s) => s.getAttribute("aria-labelledby")));
        expect(ids).toEqual(["ch-build-title", "ch-sell-title", "ch-ship-title", "ch-know-title"]);
        await expect(page.locator("#features")).toHaveAttribute("aria-labelledby", "ch-build-title");
        await expect(page.locator("#payment-shipping")).toHaveAttribute("aria-labelledby", "ch-sell-title");
    });

    test("heading before the shot at every width; the feature list folds behind its summary on a phone only", async ({
        page,
    }) => {
        await openReady(page);
        const chapter = page.locator("#features");
        await chapter.scrollIntoViewIfNeeded();
        const heading = await chapter.locator("h2").evaluate((el) => el.getBoundingClientRect().bottom);
        const shot = await chapter.locator(".mk-shot-stage").evaluate((el) => el.getBoundingClientRect().top);
        expect(heading).toBeLessThan(shot);
        await expect(chapter.locator("details > summary")).toBeVisible({ visible: isPhone(page) });
        await expect(chapter.locator("details li").first()).toBeVisible({ visible: !isPhone(page) });
    });

    test("from 768 up each chapter's features reach assistive technology as a plain six-item list", async ({ page }) => {
        test.skip(isPhone(page), "folded behind its summary on a phone by design");
        await openReady(page);
        for (const chapter of await page.locator("main > section[aria-labelledby^='ch-']").all()) {
            await chapter.scrollIntoViewIfNeeded();
            await expect(chapter.getByRole("list")).toHaveCount(1);
            await expect(chapter.getByRole("list").getByRole("listitem")).toHaveCount(6);
            await expect(chapter.getByRole("button", { expanded: false })).toHaveCount(0);
        }
    });

    test("every section below the hero defers its rendering", async ({ page }) => {
        await openReady(page);
        const eager = await page
            .locator("main > section:not(.mk-hero)")
            .evaluateAll((sections) =>
                sections
                    .filter((s) => getComputedStyle(s).contentVisibility !== "auto")
                    .map((s) => s.getAttribute("aria-labelledby")),
            );
        expect(eager).toEqual([]);
    });
});

/**
 * P4b–P4c probes (PLAN §4 P4 ACCEPTANCE): the four chapter shots (Composer, orders, shipping, map). Each plays
 * once, within five seconds of being in view, holds its last state, shows that state at once under
 * reduced motion, and stays within 150 elements (shot and floating card together).
 */
const SHOTS = [
    { chapter: "#features", last: "published", maxMs: 5000 },
    { chapter: "#payment-shipping", last: "pick", maxMs: 5000 },
    { chapter: "section[aria-labelledby='ch-ship-title']", last: "delivered", maxMs: 5000 },
    { chapter: "section[aria-labelledby='ch-know-title']", last: "tip", maxMs: 5000 },
] as const;

test.describe("chapter shots", () => {
    for (const shot of SHOTS) {
        test(`${shot.chapter} plays once in view and holds within five seconds`, async ({ page }, info) => {
            test.skip(info.project.name.includes("reduced"), "covered by the reduced-motion test");
            await openReady(page);
            const stage = page.locator(`${shot.chapter} [data-script]`);
            await expect(stage).not.toHaveAttribute("data-seen", /./);
            await centre(page, stage);
            const started = Date.now();
            await expect(stage).toHaveAttribute("data-step", shot.last, { timeout: 7000 });
            expect(Date.now() - started).toBeLessThan(shot.maxMs);
            const seen = await stage.getAttribute("data-seen");
            await page.evaluate(() => window.scrollTo(0, 0));
            await stage.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
            await page.waitForTimeout(600);
            expect(await stage.getAttribute("data-seen")).toBe(seen);
        });

        test(`${shot.chapter} stays within 150 elements`, async ({ page }) => {
            await openReady(page);
            const count = await page.locator(`${shot.chapter} .mk-shot-stage`).evaluate((el) => el.querySelectorAll("*").length);
            expect(count).toBeLessThanOrEqual(150);
        });
    }

    test("show their held states at once under reduced motion, with no script", async ({ browser }) => {
        const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        await openReady(page);
        for (const shot of SHOTS) {
            const stage = page.locator(`${shot.chapter} [data-script]`);
            await stage.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
            await page.waitForTimeout(400);
            await expect(stage).not.toHaveAttribute("data-seen", /./);
        }
        const composer = page.locator("#features");
        expect(await composer.locator(".cmp-toast").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
        const order = await composer.locator(".cmp-best").evaluate((el) => getComputedStyle(el).order);
        expect(Number(order)).toBeLessThan(
            Number(await composer.locator(".cmp-deals").evaluate((el) => getComputedStyle(el).order)),
        );
        const orders = page.locator("#payment-shipping");
        expect(await orders.locator(".mk-shot-float").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
        await expect(orders.locator(".ord-submit-ready")).toContainText("۳۸٬۹۰۰٬۰۰۰");
        const shipping = page.locator("section[aria-labelledby='ch-ship-title']");
        expect(await shipping.locator(".ship-msg[data-incoming]").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
        expect(await shipping.locator(".slot-day[data-slot='picked']").evaluate((el) => getComputedStyle(el).boxShadow)).toMatch(
            /2px/,
        );
        const map = page.locator("section[aria-labelledby='ch-know-title']");
        await expect(map.locator(".map-canvas path")).toHaveCount(31);
        expect(await map.locator(".map-tip").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
        await context.close();
    });

    test("the Composer's reorder glides with WAAPI, not a library", async ({ page }, info) => {
        test.skip(info.project.name.includes("reduced"), "no motion under reduced motion");
        await openReady(page);
        await page.evaluate(() => {
            const calls: string[] = [];
            (window as unknown as { flipCalls: string[] }).flipCalls = calls;
            const animate = Element.prototype.animate;
            Element.prototype.animate = function (keyframes, options) {
                if (this.hasAttribute("data-flip")) calls.push(JSON.stringify(keyframes));
                return animate.call(this, keyframes, options);
            };
        });
        const stage = page.locator("#features [data-script]");
        await stage.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await expect(stage).toHaveAttribute("data-seen", /move/, { timeout: 7000 });
        await expect
            .poll(() => page.evaluate(() => (window as unknown as { flipCalls: string[] }).flipCalls.length))
            .toBeGreaterThan(0);
    });
});

/**
 * P4c probes (PLAN §4 P4 ACCEPTANCE): chapter 4's map geometry is a same-origin file fetched only
 * near the viewport; and the craft band's three scripts each play once within three seconds.
 */
const MAP = "section[aria-labelledby='ch-know-title']";
const CRAFT = "section[aria-labelledby='craft-title']";

test.describe("chapter 4 map", () => {
    test("fetches its province geometry from the page's origin only once it nears the viewport", async ({ page, baseURL }) => {
        const requests: string[] = [];
        page.on("request", (request) => {
            if (request.url().includes("iran-provinces")) requests.push(request.url());
        });
        await openReady(page);
        await page.waitForTimeout(300);
        expect(requests).toEqual([]);
        await centre(page, page.locator(MAP));
        await expect(page.locator(`${MAP} .map-canvas path`)).toHaveCount(31);
        expect(requests).toHaveLength(1);
        expect(new URL(requests[0]!).origin).toBe(new URL(baseURL!).origin);
    });
});

test.describe("craft band", () => {
    test("each card plays once in view and holds within three seconds", async ({ page }, info) => {
        test.skip(info.project.name.includes("reduced"), "covered by the reduced-motion test");
        await openReady(page);
        const last = ["saved", "resolved", "delivered"];
        const stages = page.locator(`${CRAFT} [data-script]`);
        await expect(stages).toHaveCount(3);
        for (const [index, step] of last.entries()) {
            const stage = stages.nth(index);
            await centre(page, stage);
            await expect(stage).toHaveAttribute("data-seen", /./, { timeout: 3000 });
            const started = Date.now();
            await expect(stage).toHaveAttribute("data-step", step, { timeout: 5000 });
            expect(Date.now() - started).toBeLessThan(3000);
        }
    });

    test("shows the saved switch, the resolved range and the delivered SMS at once under reduced motion", async ({ browser }) => {
        const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        await openReady(page);
        const band = page.locator(CRAFT);
        await band.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await page.waitForTimeout(400);
        await expect(band.locator("[data-script][data-seen]")).toHaveCount(0);
        expect(await band.locator(".craft-chip").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
        expect(await band.locator(".craft-sms").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
        expect(await band.locator(".craft-save").evaluate((el) => getComputedStyle(el, "::after").opacity)).toBe("1");
        await context.close();
    });
});

/**
 * The DOM budget (lead ruling, P5; `AGENTS.md` "Budgets"): counted on the server HTML of `/`, what a
 * crawler and the first paint get, at most 2,000 elements, with the hero frame inside its 700. The
 * map's 31 paths and the islands' client-only nodes come later and are not part of the count.
 */
test.describe("page budget", () => {
    test("serves / in at most 2,000 elements, the hero frame in at most 700", async ({ page, request }) => {
        const html = await (await request.get("/")).text();
        await page.setContent("<!doctype html><title>count</title>");
        const counts = await page.evaluate((source) => {
            const doc = new DOMParser().parseFromString(source, "text/html");
            return {
                all: doc.querySelectorAll("*").length,
                hero: doc.querySelectorAll(".mk-hero-frame *").length,
            };
        }, html);
        expect(counts.all).toBeLessThanOrEqual(2000);
        expect(counts.hero).toBeLessThanOrEqual(700);
    });
});
