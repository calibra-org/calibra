import { expect, type Request, test } from "@playwright/test";

import { isPhone, openReady } from "./ready";

/**
 * The page chrome's ACCEPTANCE probes (PLAN §4 P1): header geometry, the CTA label, both families
 * resolving, no letter-spacing anywhere, nothing but same-origin requests with the three critical
 * fonts inside budget, and the keyboard order. They hold for every later phase, so they stay.
 */

test.describe("shell", () => {
    test("the header is 64px (56 under 768) and its CTA label is never cut", async ({ page }) => {
        await openReady(page);
        const header = page.locator("body > header");
        const box = await header.boundingBox();
        expect(box?.height).toBe(isPhone(page) ? 56 : 64);

        const cta = header.locator("a[data-ref='header']");
        await expect(cta).toBeVisible();
        const fits = await cta.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().left >= 0);
        expect(fits).toBe(true);
    });

    test("headings draw in Estedad, body copy in Vazirmatn", async ({ page }) => {
        await openReady(page);
        const families = await page.evaluate(() => ({
            h1: getComputedStyle(document.querySelector("h1")!).fontFamily,
            body: getComputedStyle(document.body).fontFamily,
            lede: getComputedStyle(document.querySelector("main p")!).fontFamily,
        }));
        expect(families.h1.split(",")[0]).toMatch(/Estedad/);
        expect(families.body.split(",")[0]).toMatch(/Vazirmatn/);
        expect(families.lede.split(",")[0]).toMatch(/Vazirmatn/);
        const loaded = await page.evaluate(() =>
            [...document.fonts].filter((face) => face.status === "loaded").map((face) => face.family.replaceAll('"', "")),
        );
        expect(loaded).toEqual(expect.arrayContaining(["Estedad", "Vazirmatn"]));
    });

    test("no element carries letter-spacing (Persian never takes tracking)", async ({ page }) => {
        await openReady(page);
        const tracked = await page.evaluate(() =>
            [...document.querySelectorAll("*")]
                .filter((el) => !["normal", "0px"].includes(getComputedStyle(el).letterSpacing))
                .map((el) => `${el.tagName.toLowerCase()}.${el.className}: ${getComputedStyle(el).letterSpacing}`),
        );
        expect(tracked).toEqual([]);
    });

    test("every request stays on the site's origin and the critical fonts are 3 files ≤ 84 KB", async ({ page, baseURL }) => {
        const requests: Request[] = [];
        page.on("request", (request) => requests.push(request));
        await openReady(page);
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForLoadState("networkidle");

        const origin = new URL(baseURL!).origin;
        const foreign = requests.map((r) => r.url()).filter((url) => /^https?:/.test(url) && new URL(url).origin !== origin);
        expect(foreign).toEqual([]);

        const fonts = requests.filter((r) => r.resourceType() === "font" || r.url().endsWith(".woff2"));
        const sizes = await Promise.all(fonts.map(async (r) => (await (await r.response())?.body())?.length ?? 0));
        expect(fonts).toHaveLength(3);
        expect(sizes.reduce((sum, size) => sum + size, 0)).toBeLessThanOrEqual(84 * 1024);
    });

    test("Tab walks skip link → logo → nav → sign in → CTA → menu, with a visible ring", async ({ page }) => {
        await openReady(page);
        const focused = async () =>
            page.evaluate(() => {
                const el = document.activeElement as HTMLElement;
                return {
                    text: el.textContent?.trim() ?? "",
                    href: el.getAttribute("href"),
                    ref: el.dataset.ref ?? null,
                    popover: el.hasAttribute("popovertarget"),
                    outline: getComputedStyle(el).outlineStyle,
                };
            });

        await page.keyboard.press("Tab");
        expect((await focused()).href).toBe("#main");
        await expect(page.locator("a[href='#main']")).toBeInViewport();

        await page.keyboard.press("Tab");
        expect((await focused()).href).toBe("/");

        if (!isPhone(page)) {
            for (const href of ["/#features", "/#payment-shipping", "/#faq"]) {
                await page.keyboard.press("Tab");
                expect((await focused()).href).toBe(href);
            }
            await page.keyboard.press("Tab");
            expect((await focused()).text).toBe("ورود");
        }

        await page.keyboard.press("Tab");
        const cta = await focused();
        expect(cta.ref).toBe("header");
        expect(cta.outline).toBe("solid");

        if (isPhone(page)) {
            await page.keyboard.press("Tab");
            expect((await focused()).popover).toBe(true);
        }
    });

    test("the phone menu opens as a sheet, closes on Esc and hands focus back", async ({ page }) => {
        test.skip(!isPhone(page), "the sheet exists under 768 only");
        await openReady(page);
        const trigger = page.locator("button[popovertarget]");
        await trigger.click();
        const sheet = page.locator("#mk-menu");
        await expect(sheet).toBeVisible();
        await expect(sheet.locator("a")).toHaveCount(4);
        await expect(sheet.locator("a").last()).toHaveText("ورود");
        await sheet.locator("a").first().focus();
        await page.keyboard.press("Escape");
        await expect(sheet).toBeHidden();
        await expect(trigger).toBeFocused();

        await trigger.click();
        await sheet.locator("a[href='/#faq']").click();
        await expect(sheet).toBeHidden();
    });

    test("the document is Persian, right-to-left and light only", async ({ page }) => {
        await openReady(page);
        await expect(page.locator("html")).toHaveAttribute("lang", "fa");
        await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
        await expect(page.locator("meta[name='color-scheme']")).toHaveAttribute("content", "only light");
        /** The RTL token block must beat `:root`'s, or every signed translate and end-mask points the wrong way. */
        const direction = await page.evaluate(() => {
            const style = getComputedStyle(document.documentElement);
            return { dir: style.getPropertyValue("--mk-dir").trim(), fade: style.getPropertyValue("--mk-fade-end") };
        });
        expect(direction.dir).toBe("-1");
        expect(direction.fade).toContain("to left");
        await expect(page.locator("main#main")).toHaveCount(1);
        await expect(page.locator("h1")).toHaveCount(1);
        /** One main nav in the accessibility tree: the bar's from 768 up, the sheet's (once open) below. */
        const mainNav = page.getByRole("navigation", { name: "اصلی" });
        if (isPhone(page)) {
            await expect(mainNav).toHaveCount(0);
            await page.locator("button[popovertarget]").click();
        }
        await expect(mainNav).toHaveCount(1);
    });
});
